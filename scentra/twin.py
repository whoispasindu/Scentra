from collections.abc import Callable
from dataclasses import dataclass

import numpy as np

from scentra import config, pheromone, policies
from scentra.kpi import RunResult
from scentra.layout import DEFAULT_WAREHOUSE, Warehouse, full_assign, occupancy
from scentra.planner import Move, heal
from scentra.routing import route_distances
from scentra.workload import PickDay, Workload


@dataclass(frozen=True)
class DayRecord:
    """What happened on one picking day, handed to an observer after the night's moves."""

    day: PickDay
    order_metres: np.ndarray
    slot_of_at_pick: np.ndarray
    placements: list[tuple[int, int]]
    reslot_moves: int
    moves: list[Move]

    @property
    def metres(self) -> float:
        return float(self.order_metres.sum())


DayObserver = Callable[["Twin", DayRecord], None]


class Twin:
    """Replays the test period under one slotting policy."""

    def __init__(
        self,
        workload: Workload,
        policy: str,
        seed: int,
        params: config.PlannerParams = config.DEFAULT_PARAMS,
        scan_drop: float = 0.0,
        warehouse: Warehouse = DEFAULT_WAREHOUSE,
    ) -> None:
        if workload.n_skus > warehouse.n_slots:
            raise ValueError(
                f"{workload.n_skus:,} products but only {warehouse.n_slots:,} slots: "
                "enlarge the warehouse or shorten the period"
            )
        self.workload = workload
        self.policy = policy
        self.seed = seed
        self.params = params
        self.scan_drop = scan_drop
        self.warehouse = warehouse
        self.rng = np.random.default_rng(seed)
        self.reserve_fraction = workload.reserve_fraction(warehouse.n_slots)
        self.slot_of = policies.initial_layout(
            policy,
            workload.n_skus,
            workload.first_seen,
            workload.history_counts,
            self.reserve_fraction,
            self.rng,
            warehouse,
        )
        self.trail = np.zeros(workload.n_skus)
        if policy == policies.SCENTRA:
            self.trail = pheromone.build_trail(
                workload.history_daily_counts, params.rho, workload.n_skus
            )
        self.moves = 0
        self.recent_counts: list[np.ndarray] = []
        self.last_reslot_month: str | None = None

    def place_new_skus(self, skus: np.ndarray) -> list[tuple[int, int]]:
        occupant = occupancy(self.slot_of, self.warehouse.n_slots)
        placements = []
        for sku in np.unique(skus):
            if self.slot_of[sku] >= 0:
                continue
            free = np.nonzero(occupant < 0)[0]
            slot = int(self.rng.choice(free))
            self.slot_of[sku] = slot
            occupant[slot] = sku
            placements.append((int(sku), slot))
        return placements

    def reslot(self, counts: np.ndarray) -> int:
        previous = self.slot_of.copy()
        placed = np.nonzero(self.slot_of >= 0)[0]
        ranked = policies.rank_by_count(placed, counts)
        self.slot_of = full_assign(
            ranked, self.workload.n_skus, self.reserve_fraction, self.warehouse
        )
        changed = int(((previous != self.slot_of) & (previous >= 0)).sum())
        self.moves += changed
        return changed

    def scheduled_reslot(self, day: PickDay) -> int:
        if not policies.reslot_due(
            self.policy, day.date, self.last_reslot_month, self.workload.quarterly_after
        ):
            return 0
        if self.policy == policies.QUARTERLY:
            window = self.recent_counts[-config.QUARTERLY_WINDOW_DAYS :]
            counts = (
                np.sum(window, axis=0).astype(float) if window else np.zeros(self.workload.n_skus)
            )
        else:
            counts = self.workload.month_counts[day.month_key].astype(float)
        self.last_reslot_month = day.month_key
        return self.reslot(counts)

    def observe_and_heal(self, day: PickDay) -> list[Move]:
        observed = day.row_skus
        if self.scan_drop > 0:
            observed = observed[self.rng.random(len(observed)) >= self.scan_drop]
        counts = np.bincount(observed, minlength=self.workload.n_skus)
        self.trail = pheromone.update_trail(self.trail, self.params.rho, counts)
        moves = heal(
            self.slot_of, self.trail, self.params.budget, self.params.theta, self.warehouse
        )
        self.moves += sum(move.cost for move in moves)
        return moves

    def route_day(self, day: PickDay) -> np.ndarray:
        return route_distances(self.slot_of[day.route_skus], day.order_starts, self.warehouse)

    def run(self, observer: DayObserver | None = None) -> RunResult:
        """Replay every test day; observer, if given, receives a DayRecord after each night."""
        total_metres, orders, lines = 0.0, 0, 0
        monthly_metres: dict[str, float] = {}
        monthly_orders: dict[str, int] = {}
        for day in self.workload.days:
            reslot_moves = self.scheduled_reslot(day)
            placements = self.place_new_skus(day.row_skus)
            order_metres = self.route_day(day)
            slot_of_at_pick = self.slot_of.copy() if observer else self.slot_of
            metres = float(order_metres.sum())
            total_metres += metres
            orders += day.n_orders
            lines += len(day.row_skus)
            month = day.month_key
            monthly_metres[month] = monthly_metres.get(month, 0.0) + metres
            monthly_orders[month] = monthly_orders.get(month, 0) + day.n_orders
            self.recent_counts.append(day.counts)
            moves = self.observe_and_heal(day) if self.policy == policies.SCENTRA else []
            if observer:
                observer(
                    self,
                    DayRecord(day, order_metres, slot_of_at_pick, placements, reslot_moves, moves),
                )
        return RunResult(
            policy=self.policy,
            seed=self.seed,
            rho=self.params.rho,
            theta=self.params.theta,
            budget=self.params.budget,
            scan_drop=self.scan_drop,
            total_metres=total_metres,
            orders=orders,
            lines=lines,
            moves=self.moves,
            days=len(self.workload.days),
            monthly_metres=monthly_metres,
            monthly_orders=monthly_orders,
        )


def simulate(
    workload: Workload,
    policy: str,
    seed: int,
    params: config.PlannerParams = config.DEFAULT_PARAMS,
    scan_drop: float = 0.0,
    warehouse: Warehouse = DEFAULT_WAREHOUSE,
    observer: DayObserver | None = None,
) -> RunResult:
    """Replay the test period under one policy and return its KPIs."""
    return Twin(workload, policy, seed, params, scan_drop, warehouse).run(observer)
