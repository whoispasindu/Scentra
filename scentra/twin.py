from dataclasses import dataclass

import numpy as np
import pandas as pd

from scentra import config, pheromone, policies
from scentra.kpi import RunResult
from scentra.layout import full_assign, occupancy
from scentra.planner import Move, heal
from scentra.routing import route_distance


@dataclass(frozen=True)
class PickDay:
    """One picking day of the test year, with orders ordered by invoice number."""

    date: pd.Timestamp
    row_skus: np.ndarray
    route_skus: np.ndarray
    order_starts: np.ndarray
    order_ids: np.ndarray
    counts: np.ndarray

    @property
    def month_key(self) -> str:
        return f"{self.date.year}-{self.date.month:02d}"

    @property
    def n_orders(self) -> int:
        return len(self.order_starts)

    def order_slices(self) -> list[tuple[int, int]]:
        ends = np.append(self.order_starts[1:], len(self.route_skus))
        return list(zip(self.order_starts.tolist(), ends.tolist(), strict=True))


@dataclass(frozen=True)
class Workload:
    """Order history prepared for replay: year 1 for the initial layout, year 2 for the test."""

    n_skus: int
    sku_codes: np.ndarray
    year1_first_seen: np.ndarray
    year1_counts: np.ndarray
    year1_daily_counts: list[np.ndarray]
    days: list[PickDay]
    month_counts: dict[tuple[int, int], np.ndarray]

    @property
    def reserve_fraction(self) -> float:
        return 1 - len(self.year1_first_seen) / config.N_SLOTS


def build_workload(lines: pd.DataFrame, year1_end: pd.Timestamp = config.YEAR1_END) -> Workload:
    """Index SKUs, split the history at year1_end and group test-year lines into orders."""
    categories = pd.Index(sorted(lines["StockCode"].unique()))
    frame = pd.DataFrame(
        {
            "sku": categories.get_indexer(lines["StockCode"]),
            "invoice": lines["Invoice"].to_numpy(dtype=object),
            "day": lines["day"].to_numpy(),
        }
    )
    n_skus = len(categories)
    year1 = frame[frame["day"] < year1_end]
    year2 = frame[frame["day"] >= year1_end]
    year1_daily = [
        np.bincount(group["sku"].to_numpy(), minlength=n_skus)
        for _, group in year1.groupby("day", sort=True)
    ]
    days = [build_pick_day(day, group, n_skus) for day, group in year2.groupby("day", sort=True)]
    month_counts = {
        (key.year, key.month): np.bincount(group["sku"].to_numpy(), minlength=n_skus)
        for key, group in year2.groupby(year2["day"].dt.to_period("M"))
    }
    return Workload(
        n_skus=n_skus,
        sku_codes=categories.to_numpy(dtype=object),
        year1_first_seen=pd.unique(year1["sku"].to_numpy()),
        year1_counts=np.bincount(year1["sku"].to_numpy(), minlength=n_skus).astype(float),
        year1_daily_counts=year1_daily,
        days=days,
        month_counts=month_counts,
    )


def build_pick_day(day: pd.Timestamp, group: pd.DataFrame, n_skus: int) -> PickDay:
    invoices = group["invoice"].to_numpy()
    row_skus = group["sku"].to_numpy()
    order = np.argsort(invoices, kind="stable")
    sorted_invoices = invoices[order]
    boundaries = np.flatnonzero(sorted_invoices[1:] != sorted_invoices[:-1]) + 1
    starts = np.concatenate(([0], boundaries))
    return PickDay(
        date=pd.Timestamp(day),
        row_skus=row_skus,
        route_skus=row_skus[order],
        order_starts=starts,
        order_ids=sorted_invoices[starts],
        counts=np.bincount(row_skus, minlength=n_skus),
    )


class Twin:
    """Replays the test year under one slotting policy."""

    def __init__(
        self,
        workload: Workload,
        policy: str,
        seed: int,
        params: config.PlannerParams = config.DEFAULT_PARAMS,
        scan_drop: float = 0.0,
    ) -> None:
        self.workload = workload
        self.policy = policy
        self.seed = seed
        self.params = params
        self.scan_drop = scan_drop
        self.rng = np.random.default_rng(seed)
        self.slot_of = policies.initial_layout(
            policy,
            workload.n_skus,
            workload.year1_first_seen,
            workload.year1_counts,
            workload.reserve_fraction,
            self.rng,
        )
        self.trail = np.zeros(workload.n_skus)
        if policy == policies.SCENTRA:
            self.trail = pheromone.build_trail(
                workload.year1_daily_counts, params.rho, workload.n_skus
            )
        self.moves = 0
        self.recent_counts: list[np.ndarray] = []

    def place_new_skus(self, skus: np.ndarray) -> None:
        occupant = occupancy(self.slot_of)
        for sku in np.unique(skus):
            if self.slot_of[sku] >= 0:
                continue
            free = np.nonzero(occupant < 0)[0]
            slot = int(self.rng.choice(free))
            self.slot_of[sku] = slot
            occupant[slot] = sku

    def reslot(self, counts: np.ndarray) -> int:
        previous = self.slot_of.copy()
        placed = np.nonzero(self.slot_of >= 0)[0]
        ranked = policies.rank_by_count(placed, counts)
        self.slot_of = full_assign(ranked, self.workload.n_skus, self.workload.reserve_fraction)
        changed = int(((previous != self.slot_of) & (previous >= 0)).sum())
        self.moves += changed
        return changed

    def scheduled_reslot(self, day: PickDay, last_key: tuple[int, int] | None) -> bool:
        if not policies.reslot_due(self.policy, day.date, last_key):
            return False
        if self.policy == policies.QUARTERLY:
            window = self.recent_counts[-config.QUARTERLY_WINDOW_DAYS :]
            counts = (
                np.sum(window, axis=0).astype(float) if window else np.zeros(self.workload.n_skus)
            )
        else:
            counts = self.workload.month_counts[(day.date.year, day.date.month)].astype(float)
        self.reslot(counts)
        return True

    def observe_and_heal(self, day: PickDay) -> list[Move]:
        observed = day.row_skus
        if self.scan_drop > 0:
            observed = observed[self.rng.random(len(observed)) >= self.scan_drop]
        counts = np.bincount(observed, minlength=self.workload.n_skus)
        self.trail = pheromone.update_trail(self.trail, self.params.rho, counts)
        moves = heal(self.slot_of, self.trail, self.params.budget, self.params.theta)
        self.moves += sum(move.cost for move in moves)
        return moves

    def route_day(self, day: PickDay) -> float:
        total = 0.0
        for start, end in day.order_slices():
            total += route_distance(self.slot_of[day.route_skus[start:end]])
        return total

    def run(self) -> RunResult:
        total_metres, orders, lines = 0.0, 0, 0
        monthly_metres: dict[str, float] = {}
        monthly_orders: dict[str, int] = {}
        last_key: tuple[int, int] | None = None
        for day in self.workload.days:
            if self.scheduled_reslot(day, last_key):
                last_key = (day.date.year, day.date.month)
            self.place_new_skus(day.row_skus)
            metres = self.route_day(day)
            total_metres += metres
            orders += day.n_orders
            lines += len(day.row_skus)
            month = day.month_key
            monthly_metres[month] = monthly_metres.get(month, 0.0) + metres
            monthly_orders[month] = monthly_orders.get(month, 0) + day.n_orders
            self.recent_counts.append(day.counts)
            if self.policy == policies.SCENTRA:
                self.observe_and_heal(day)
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
) -> RunResult:
    """Replay the test year under one policy and return its KPIs."""
    return Twin(workload, policy, seed, params, scan_drop).run()
