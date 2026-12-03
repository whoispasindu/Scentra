import csv
import io
from collections.abc import Callable
from dataclasses import dataclass, field

import numpy as np
import pandas as pd

from scentra import config, policies
from scentra.constraints import Blockage, ConstraintSpec, SlotBlockage
from scentra.floorplan import FloorPlan, Layout
from scentra.kpi import RunResult, net_labour_hours, walking_hours_saved
from scentra.orders import CheckReport
from scentra.stress import add_extra_orders
from scentra.twin import DayRecord, ScanLoss, Twin
from scentra.workload import Workload, build_workload

COMPARED_POLICIES = (policies.STATIC, policies.QUARTERLY, policies.SCENTRA)
MOVE_LIST_COLUMNS = (
    "order",
    "sku",
    "product",
    "trail",
    "from_location",
    "to_location",
    "partner_sku",
    "partner_product",
    "partner_trail",
    "moves",
)


@dataclass
class CustomRun:
    """Static, quarterly and Scentra compared on one uploaded order history."""

    warehouse: Layout
    params: config.PlannerParams
    split_date: str
    seed: int
    minutes_per_move: float
    results: dict[str, RunResult]
    tonight: list[dict]
    tonight_date: str | None
    warnings: list[str] = field(default_factory=list)

    def summary(self) -> list[dict]:
        static = self.results[policies.STATIC]
        rows = []
        for policy, result in self.results.items():
            rows.append(
                {
                    "policy": policy,
                    "metres_per_order": result.metres_per_order,
                    "walking_saved_pct": 100 * (1 - result.total_metres / static.total_metres),
                    "moves": result.moves,
                    "walking_hours_saved": walking_hours_saved(static, result),
                    "net_labour_hours": net_labour_hours(static, result, self.minutes_per_move),
                }
            )
        return rows

    def to_dict(self) -> dict:
        return {
            "warehouse": self.warehouse.to_dict(),
            "params": {
                "rho": self.params.rho,
                "theta": self.params.theta,
                "budget": self.params.budget,
            },
            "split_date": self.split_date,
            "seed": self.seed,
            "minutes_per_move": self.minutes_per_move,
            "walking_speed_mps": config.WALKING_SPEED_MPS,
            "summary": self.summary(),
            "monthly_metres_per_order": {
                policy: result.monthly_metres_per_order for policy, result in self.results.items()
            },
            "tonight_date": self.tonight_date,
            "tonight": self.tonight,
            "warnings": self.warnings,
            "simulated": True,
        }

    def move_list_csv(self) -> str:
        """Tonight's moves as a location-update file."""
        buffer = io.StringIO()
        writer = csv.DictWriter(buffer, fieldnames=MOVE_LIST_COLUMNS, lineterminator="\n")
        writer.writeheader()
        writer.writerows(self.tonight)
        return buffer.getvalue()


def default_split(lines: pd.DataFrame) -> str:
    """Median picking day: the first half trains the layout and trails, the rest is replayed."""
    days = np.sort(pd.to_datetime(lines["day"]).dt.strftime("%Y-%m-%d").unique())
    if len(days) < 2:
        raise ValueError("need at least two picking days to learn and then test")
    return str(days[len(days) // 2])


def describe_moves(
    workload: Workload, warehouse: Layout, record: DayRecord, trail: np.ndarray
) -> list[dict]:
    rows = []
    for number, move in enumerate(record.moves, start=1):
        partner = move.partner
        rows.append(
            {
                "order": number,
                "sku": str(workload.sku_codes[move.sku]),
                "product": str(workload.sku_names[move.sku]),
                "trail": round(float(trail[move.sku]), 1),
                "from_location": warehouse.label(move.from_slot),
                "to_location": warehouse.label(move.to_slot),
                "partner_sku": str(workload.sku_codes[partner]) if partner >= 0 else "",
                "partner_product": str(workload.sku_names[partner]) if partner >= 0 else "",
                "partner_trail": round(float(trail[partner]), 1) if partner >= 0 else "",
                "moves": move.cost,
            }
        )
    return rows


@dataclass(frozen=True)
class StressOptions:
    """Optional synthetic stresses for a custom run; every one is labelled in the output."""

    extra_orders: float = 0.0
    scan_loss: float = 0.0
    block_days: int = 0

    def notes(self) -> list[str]:
        notes = []
        if self.extra_orders:
            notes.append(f"+{self.extra_orders:.0%} orders re-sampled from your real orders")
        if self.scan_loss:
            notes.append(f"{self.scan_loss:.0%} of scan records dropped from the trail input")
        if self.block_days:
            notes.append(
                f"the 10 bays nearest dispatch closed for {self.block_days} "
                "picking days from the middle of the test period"
            )
        return notes


Progress = Callable[[str, int, int], None]


def blockage_for(
    workload: Workload, warehouse: Layout, picking_days: int
) -> Blockage | SlotBlockage:
    start = str(workload.test_dates[len(workload.test_dates) // 2])
    if isinstance(warehouse, FloorPlan):
        geometry = warehouse.geometry
        nearest = list(dict.fromkeys(geometry.bay[geometry.order].tolist()))[:10]
        closed = np.nonzero(np.isin(geometry.bay, nearest))[0]
        return SlotBlockage(tuple(int(s) for s in closed), start, picking_days)
    best_aisle = int(warehouse.geometry.aisle[warehouse.geometry.order[0]])
    return Blockage(best_aisle, 0, min(9, warehouse.bays - 1), start, picking_days)


def run_custom(
    lines: pd.DataFrame,
    warehouse: Layout,
    params: config.PlannerParams = config.DEFAULT_PARAMS,
    split_date: str | None = None,
    seed: int = 1,
    minutes_per_move: float = config.MINUTES_PER_MOVE,
    report: CheckReport | None = None,
    stress: StressOptions = StressOptions(),
    progress: Progress | None = None,
) -> CustomRun:
    """Learn from lines before split_date, replay the rest under each compared policy."""
    split = split_date or default_split(lines)
    workload = build_workload(lines, split)
    if len(workload.history_skus) == 0:
        raise ValueError(f"no orders before the split date {split}")
    if len(workload.test_dates) == 0:
        raise ValueError(f"no orders on or after the split date {split}")
    if stress.extra_orders:
        workload = add_extra_orders(workload, stress.extra_orders, seed=0)
    constraint = (
        ConstraintSpec(
            cold_share=0.0,
            heavy_share=0.0,
            blockages=(blockage_for(workload, warehouse, stress.block_days),),
        )
        if stress.block_days
        else None
    )
    scan_loss = ScanLoss(rate=stress.scan_loss) if stress.scan_loss else ScanLoss()
    warnings = (list(report.warnings) if report else []) + stress.notes()
    results: dict[str, RunResult] = {}
    last: dict[str, object] = {}
    n_days = len(workload.test_dates)

    for policy in COMPARED_POLICIES:
        counter = {"day": 0}

        def observe(twin: Twin, record: DayRecord, policy: str = policy, counter=counter) -> None:
            counter["day"] += 1
            if policy == policies.SCENTRA:
                last["record"], last["trail"] = record, twin.trail.copy()
            if progress and (counter["day"] % 10 == 0 or counter["day"] == n_days):
                progress(policy, counter["day"], n_days)

        twin = Twin(
            workload,
            policy,
            seed,
            params,
            scan_loss if policy == policies.SCENTRA else ScanLoss(),
            warehouse,
            constraint,
        )
        results[policy] = twin.run(observe)
    record = last.get("record")
    tonight = (
        describe_moves(workload, warehouse, record, last["trail"])
        if isinstance(record, DayRecord)
        else []
    )
    return CustomRun(
        warehouse=warehouse,
        params=params,
        split_date=split,
        seed=seed,
        minutes_per_move=minutes_per_move,
        results=results,
        tonight=tonight,
        tonight_date=record.day.date if isinstance(record, DayRecord) else None,
        warnings=warnings,
    )
