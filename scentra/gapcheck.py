from dataclasses import dataclass

import numpy as np
from scipy.optimize import linear_sum_assignment

from scentra import policies
from scentra.layout import DEFAULT_WAREHOUSE, SlotGeometry, Warehouse, occupancy
from scentra.planner import heal
from scentra.twin import DayRecord, Twin
from scentra.workload import Workload


@dataclass(frozen=True)
class SubWarehouse:
    """A handful of real slots treated as a warehouse of their own, for the planner."""

    geometry: SlotGeometry
    n_slots: int


def sub_warehouse(warehouse: Warehouse, slots: np.ndarray) -> SubWarehouse:
    g = warehouse.geometry
    cost = g.cost[slots]
    order = np.argsort(cost, kind="stable")
    rank = np.empty_like(order)
    rank[order] = np.arange(len(order))
    geometry = SlotGeometry(
        aisle=g.aisle[slots],
        bay=g.bay[slots],
        side=g.side[slots],
        level=g.level[slots],
        x=g.x[slots],
        y=g.y[slots],
        cost=cost,
        order=order,
        rank=rank,
    )
    return SubWarehouse(geometry=geometry, n_slots=len(slots))


def snapshot(workload: Workload, date: str, seed: int = 1) -> tuple[np.ndarray, np.ndarray]:
    """Scentra's slot assignment and trail after the night of the first picking day >= date."""
    target = int(np.searchsorted(workload.test_dates, date))
    captured: dict[str, np.ndarray] = {}

    def keep(twin: Twin, record: DayRecord) -> None:
        if record.day.date == workload.test_dates[target]:
            captured["slot_of"] = twin.slot_of.copy()
            captured["trail"] = twin.trail.copy()

    Twin(workload, policies.SCENTRA, seed).run(keep)
    return captured["slot_of"], captured["trail"]


def objective(trail: np.ndarray, slot_of: np.ndarray, cost: np.ndarray) -> float:
    """Sum of trail x dispatch cost over the sub-problem's products."""
    return float((trail * cost[slot_of]).sum())


def gap_check(
    workload: Workload,
    date: str = "2011-06-01",
    size: int = 200,
    budget: int = 10,
    thetas: tuple[float, ...] = (0.5, 0.0),
    nights: int = 60,
    seed: int = 0,
    warehouse: Warehouse = DEFAULT_WAREHOUSE,
) -> dict:
    """Compare nightly planning with the exact optimum (Hungarian algorithm) on a sub-problem
    of `size` real products and their `size` slots, with trails frozen at `date`."""
    slot_of, trail = snapshot(workload, date)
    placed = np.nonzero(slot_of >= 0)[0]
    rng = np.random.default_rng(seed)
    skus = np.sort(rng.choice(placed, size=size, replace=False))
    slots = slot_of[skus]
    local_trail = trail[skus]
    sub = sub_warehouse(warehouse, slots)
    cost = sub.geometry.cost
    start_layout = np.arange(size)
    rows, cols = linear_sum_assignment(np.outer(local_trail, cost))
    optimum = float((local_trail[rows] * cost[cols]).sum())
    start = objective(local_trail, start_layout, cost)
    runs = {}
    for theta in thetas:
        layout = start_layout.copy()
        history = [start]
        moves_used = 0
        for _ in range(nights):
            moves = heal(layout, local_trail, budget, theta, sub)
            moves_used += sum(m.cost for m in moves)
            history.append(objective(local_trail, layout, cost))
            if not moves:
                break
        assert len(np.unique(layout)) == size and (occupancy(layout, size) >= 0).all()
        runs[f"theta={theta:g}"] = {
            "gap_pct_by_night": [100 * (h / optimum - 1) for h in history],
            "nights_until_no_moves": len(history) - 1,
            "moves_used": moves_used,
            "final_gap_pct": 100 * (history[-1] / optimum - 1),
        }
    return {
        "date": date,
        "products": size,
        "budget_per_night": budget,
        "start_gap_pct": 100 * (start / optimum - 1),
        "optimum": optimum,
        "products_out_of_optimal_slot_at_start": int(
            (cols[np.argsort(rows)] != start_layout).sum()
        ),
        "runs": runs,
        "note": "Trails are frozen, so this isolates the planner. With one cost per slot the "
        "exact optimum puts the hottest product in the cheapest slot.",
    }
