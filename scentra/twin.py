from collections.abc import Callable
from dataclasses import dataclass

import numpy as np

from scentra import config, pheromone, policies
from scentra.constraints import Blockage, Constraints, ConstraintSpec, assign, assign_around
from scentra.kpi import RunResult
from scentra.layout import DEFAULT_WAREHOUSE, Warehouse, occupancy
from scentra.locations import StartSpec
from scentra.planner import Move, heal
from scentra.routing import route_distances
from scentra.workload import PickDay, Workload

EVACUATION_DEMAND_DAYS = 30
BUMP_DEMAND_RATIO = 0.25


@dataclass(frozen=True)
class ScanLoss:
    """Pick lines missing from the pheromone input (never from routing).

    With aisles=None a share `rate` of all lines is lost; otherwise only lines for products
    located in those aisles are lost, at that rate.
    """

    rate: float = 0.0
    aisles: tuple[int, ...] | None = None


NO_SCAN_LOSS = ScanLoss()


@dataclass(frozen=True)
class DayRecord:
    """What happened on one picking day, handed to an observer after the night's moves."""

    day: PickDay
    order_metres: np.ndarray
    slot_of_at_pick: np.ndarray
    placements: list[tuple[int, int]]
    reslot_moves: int
    emergency_moves: int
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
        scan_loss: ScanLoss = NO_SCAN_LOSS,
        warehouse: Warehouse = DEFAULT_WAREHOUSE,
        constraints: ConstraintSpec | None = None,
        start: StartSpec | None = None,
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
        self.scan_loss = scan_loss
        self.warehouse = warehouse
        self.constraints: Constraints | None = (
            constraints.build(warehouse, workload.n_skus) if constraints else None
        )
        self.block_first_days: dict[Blockage, int] = {}
        if self.constraints is not None:
            self.block_first_days = {
                b: int(np.searchsorted(workload.test_dates, b.start))
                for b in self.constraints.blockages
            }
        self.rng = np.random.default_rng(seed)
        self.reserve_fraction = workload.reserve_fraction(warehouse.n_slots)
        self.trail = np.zeros(workload.n_skus)
        self.moves = 0
        self.emergency_moves = 0
        self.violations = 0
        self.blocked_picks = 0
        self.recent_counts: list[np.ndarray] = []
        self.last_reslot_month: str | None = None
        self.start = start.build(workload.sku_codes, warehouse.n_slots) if start else None
        self.locked = self.start.locked if self.start else None
        self.start_moves = 0
        if self.start is None:
            self.slot_of = policies.initial_layout(
                policy,
                workload.n_skus,
                workload.first_seen,
                workload.history_counts,
                self.reserve_fraction,
                self.rng,
                warehouse,
                self.constraints,
            )
        else:
            self.slot_of = self.start.slot_of.copy()
            self.place_new_skus(workload.first_seen)
            if policy in policies.RESLOT_AT_START:
                self.start_moves = self.reslot(workload.history_counts.astype(float))
        if policy == policies.SCENTRA:
            self.trail = pheromone.build_trail(
                workload.history_daily_counts, params.rho, workload.n_skus
            )

    def place_new_skus(self, skus: np.ndarray) -> list[tuple[int, int]]:
        occupant = occupancy(self.slot_of, self.warehouse.n_slots)
        placements = []
        for sku in np.unique(skus):
            if self.slot_of[sku] >= 0:
                continue
            free_mask = occupant < 0
            if self.start is not None:
                free_mask &= ~self.start.held
            if self.constraints is not None:
                free_mask &= self.constraints.allowed(self.constraints.sku_class[sku])
            free = np.nonzero(free_mask)[0]
            if len(free) == 0:
                raise ValueError("no free slot left for a new product: enlarge the warehouse")
            slot = int(self.rng.choice(free))
            self.slot_of[sku] = slot
            occupant[slot] = sku
            placements.append((int(sku), slot))
            if self.policy == policies.SCENTRA and self.params.scout > 0:
                self.trail[sku] += self.params.scout
        return placements

    def reslot(self, counts: np.ndarray) -> int:
        previous = self.slot_of.copy()
        placed = np.nonzero(self.slot_of >= 0)[0]
        ranked = policies.rank_by_count(placed, counts)
        if self.start is not None and self.locked is not None:
            self.slot_of = assign_around(
                ranked,
                self.workload.n_skus,
                self.warehouse,
                self.constraints,
                self.start.pinned,
                self.locked,
            )
        else:
            self.slot_of = assign(
                ranked,
                self.workload.n_skus,
                self.reserve_fraction,
                self.warehouse,
                self.constraints,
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

    def evacuate_blocked(self) -> int:
        """Empty the blocked slots, busiest product first. Each takes the nearest slot it may use
        that is free or holds a much slower product (under a quarter of its recent demand); the
        slower product is bumped to the best free slot."""
        assert self.constraints is not None
        rules = self.constraints
        geometry = self.warehouse.geometry
        locked = self.locked if self.locked is not None else np.zeros(self.warehouse.n_slots, bool)
        stranded = np.nonzero(
            (self.slot_of >= 0)
            & rules.blocked[np.maximum(self.slot_of, 0)]
            & ~locked[np.maximum(self.slot_of, 0)]
        )[0]
        if len(stranded) == 0:
            return 0
        recent = self.recent_counts[-EVACUATION_DEMAND_DAYS:]
        demand = np.sum(recent, axis=0) if recent else np.zeros(self.workload.n_skus)
        occupant = occupancy(self.slot_of, self.warehouse.n_slots)
        settled: set[int] = set()
        moved = 0

        def best_free(sku: int) -> int | None:
            open_slots = (occupant < 0) & rules.allowed(rules.sku_class[sku]) & ~locked
            ordered = geometry.order[open_slots[geometry.order]]
            return int(ordered[0]) if len(ordered) else None

        for sku in stranded[np.argsort(-demand[stranded], kind="stable")]:
            sku = int(sku)
            allowed = rules.allowed(rules.sku_class[sku])
            target = None
            for slot in geometry.order:
                slot = int(slot)
                if not allowed[slot] or slot in settled or locked[slot]:
                    continue
                resident = int(occupant[slot])
                if resident < 0:
                    target = slot
                    break
                slower = demand[resident] < BUMP_DEMAND_RATIO * demand[sku]
                if slower and best_free(resident) is not None:
                    bumped_to = best_free(resident)
                    occupant[slot] = -1
                    self.slot_of[resident] = bumped_to
                    occupant[bumped_to] = resident
                    moved += 1
                    target = slot
                    break
            if target is None:
                raise ValueError("not enough open slots to empty the blocked area")
            occupant[self.slot_of[sku]] = -1
            self.slot_of[sku] = target
            occupant[target] = sku
            settled.add(target)
            moved += 1
        self.moves += moved
        self.emergency_moves += moved
        return moved

    def observed_lines(self, day: PickDay) -> np.ndarray:
        observed = day.row_skus
        loss = self.scan_loss
        if loss.rate <= 0:
            return observed
        draws = self.rng.random(len(observed))
        if loss.aisles is None:
            return observed[draws >= loss.rate]
        in_zone = np.isin(self.warehouse.geometry.aisle[self.slot_of[observed]], loss.aisles)
        return observed[~(in_zone & (draws < loss.rate))]

    def observe_and_heal(self, day: PickDay) -> list[Move]:
        counts = np.bincount(self.observed_lines(day), minlength=self.workload.n_skus)
        self.trail = pheromone.update_trail(self.trail, self.params.rho, counts)
        moves = heal(
            self.slot_of,
            self.trail,
            self.params.budget,
            self.params.theta,
            self.warehouse,
            self.constraints,
            self.params.retarget,
            self.locked,
        )
        self.moves += sum(move.cost for move in moves)
        return moves

    def route_day(self, day: PickDay) -> np.ndarray:
        return route_distances(self.slot_of[day.route_skus], day.order_starts, self.warehouse)

    def check_constraints(self, day: PickDay) -> None:
        if self.constraints is None:
            return
        self.violations += self.constraints.violations(self.slot_of)
        self.blocked_picks += int(self.constraints.blocked[self.slot_of[day.row_skus]].sum())

    def run(self, observer: DayObserver | None = None) -> RunResult:
        """Replay every test day; observer, if given, receives a DayRecord after each night."""
        total_metres, orders, lines = 0.0, 0, 0
        monthly_metres: dict[str, float] = {}
        monthly_orders: dict[str, int] = {}
        daily_metres: list[float] = []
        daily_orders: list[int] = []
        for index, day in enumerate(self.workload.days):
            emergency = 0
            if self.constraints is not None and self.constraints.blockages:
                if self.constraints.update_blocks(index, self.block_first_days):
                    emergency = self.evacuate_blocked()
            reslot_moves = self.scheduled_reslot(day)
            placements = self.place_new_skus(day.row_skus)
            self.check_constraints(day)
            order_metres = self.route_day(day)
            slot_of_at_pick = self.slot_of.copy() if observer else self.slot_of
            metres = float(order_metres.sum())
            daily_metres.append(metres)
            daily_orders.append(day.n_orders)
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
                    DayRecord(
                        day,
                        order_metres,
                        slot_of_at_pick,
                        placements,
                        reslot_moves,
                        emergency,
                        moves,
                    ),
                )
        return RunResult(
            policy=self.policy,
            seed=self.seed,
            rho=self.params.rho,
            theta=self.params.theta,
            budget=self.params.budget,
            scan_drop=self.scan_loss.rate,
            total_metres=total_metres,
            orders=orders,
            lines=lines,
            moves=self.moves,
            days=len(self.workload.days),
            violations=self.violations,
            emergency_moves=self.emergency_moves,
            blocked_picks=self.blocked_picks,
            monthly_metres=monthly_metres,
            monthly_orders=monthly_orders,
            daily_metres=daily_metres,
            daily_orders=daily_orders,
        )


def simulate(
    workload: Workload,
    policy: str,
    seed: int,
    params: config.PlannerParams = config.DEFAULT_PARAMS,
    scan_loss: ScanLoss = NO_SCAN_LOSS,
    warehouse: Warehouse = DEFAULT_WAREHOUSE,
    observer: DayObserver | None = None,
    constraints: ConstraintSpec | None = None,
    start: StartSpec | None = None,
) -> RunResult:
    """Replay the test period under one policy and return its KPIs."""
    return Twin(workload, policy, seed, params, scan_loss, warehouse, constraints, start).run(
        observer
    )
