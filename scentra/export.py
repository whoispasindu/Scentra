import gzip
import json
import shutil
import zipfile
from collections.abc import Callable
from pathlib import Path

import numpy as np

from scentra import config, policies
from scentra.kpi import RunResult, walking_hours_saved
from scentra.layout import DEFAULT_WAREHOUSE, Warehouse, occupancy
from scentra.routing import route_path
from scentra.runner import RunSpec
from scentra.twin import DayRecord, Twin
from scentra.workload import PickDay, Workload

BIN_EDGES = (2, 10, 37, 98, 200)
WHATIF_BUDGETS = (2, 5, 10, 20, 40, 80)
WHATIF_RHOS = (0.01, 0.02, 0.05, 0.1)
WHATIF_THETAS = (0.25, 0.5, 1.0)
ROUTE_LINES = (12, 20)
ENGINE_MODULES = (
    "__init__",
    "config",
    "layout",
    "floorplan",
    "locations",
    "routing",
    "pheromone",
    "planner",
    "constraints",
    "policies",
    "kpi",
    "workload",
    "twin",
    "stress",
    "orders",
    "custom",
    "runner",
    "tuning",
    "scenarios",
    "gapcheck",
    "profile",
    "browser",
)
SCENARIO_DATA = ("workload.npz", "workload_validation.npz")


def trail_bins(slot_of: np.ndarray, trail: np.ndarray, n_slots: int) -> str:
    """One character per slot: '0'-'5' for the occupant's trail bin, '-' for an empty slot."""
    occupant = occupancy(slot_of, n_slots)
    bins = np.searchsorted(BIN_EDGES, trail[np.maximum(occupant, 0)], side="right")
    chars = np.where(occupant >= 0, bins.astype(str), "-")
    return "".join(chars.tolist())


def pick_points(slots: np.ndarray, warehouse: Warehouse) -> list[list[float]]:
    g = warehouse.geometry
    offset = np.where(g.side[slots] == 1, 0.62, -0.62) if warehouse.sides == 2 else 0.0
    xs = g.aisle[slots] * warehouse.aisle_pitch + offset
    return [[round(float(x), 2), round(float(y), 2)] for x, y in zip(xs, g.y[slots], strict=True)]


def route_view(slots: np.ndarray, metres: float, warehouse: Warehouse) -> dict:
    return {
        "metres": round(metres, 1),
        "aisles": int(len(np.unique(warehouse.geometry.aisle[slots]))),
        "path": [[round(x, 2), round(y, 2)] for x, y in route_path(slots, warehouse)],
        "picks": pick_points(slots, warehouse),
    }


def representative_order(static_metres: np.ndarray, trail_metres: np.ndarray, sizes: np.ndarray):
    """Index of a 12-20 line order whose saving is closest to the day's average saving."""
    day_saving = 1 - trail_metres.sum() / static_metres.sum()
    saving = 1 - trail_metres / static_metres
    eligible = np.nonzero((sizes >= ROUTE_LINES[0]) & (sizes <= ROUTE_LINES[1]))[0]
    pool = eligible if len(eligible) else np.arange(len(sizes))
    return int(pool[np.argmin(np.abs(saving[pool] - day_saving))]), float(day_saving)


def day_orders(
    day: PickDay,
    static_layout: np.ndarray,
    trail_layout: np.ndarray,
    static_metres: np.ndarray,
    trail_metres: np.ndarray,
) -> list[dict]:
    """Every order of the day: item numbers, slots in both layouts and metres walked."""
    orders = []
    for index in range(day.n_orders):
        lines = day.order_skus(index)
        orders.append(
            {
                "id": str(day.order_ids[index]),
                "static_m": round(float(static_metres[index]), 1),
                "trail_m": round(float(trail_metres[index]), 1),
                "items": lines.tolist(),
                "static": static_layout[lines].tolist(),
                "trail": trail_layout[lines].tolist(),
            }
        )
    return orders


def write_items(workload: Workload, out: Path) -> Path:
    """Code and name of every item, indexed by the item numbers in the order lists."""
    target = out / "orders" / "items.json"
    items = [[str(c), str(n)] for c, n in zip(workload.sku_codes, workload.sku_names, strict=True)]
    target.write_text(json.dumps(items, separators=(",", ":")))
    return target


class DayExporter:
    """Collects the static run, then writes one JSON file per day while Scentra replays."""

    def __init__(
        self, workload: Workload, warehouse: Warehouse, out: Path, minutes_per_move: float
    ) -> None:
        self.workload = workload
        self.warehouse = warehouse
        self.out = out
        self.minutes_per_move = minutes_per_move
        self.static_layouts: list[np.ndarray] = []
        self.static_metres: list[np.ndarray] = []
        self.month_totals: dict[str, list[float]] = {}
        self.static_total = 0.0
        self.trail_total = 0.0
        self.index = 0

    def collect_static(self, twin: Twin, record: DayRecord) -> None:
        self.static_layouts.append(record.slot_of_at_pick.astype(np.int32))
        self.static_metres.append(record.order_metres)

    def describe_moves(self, record: DayRecord, trail: np.ndarray) -> list[dict]:
        w, label = self.workload, self.warehouse.label
        rows = []
        for number, move in enumerate(record.moves, start=1):
            partner = move.partner
            rows.append(
                {
                    "n": number,
                    "sku": str(w.sku_codes[move.sku]),
                    "name": str(w.sku_names[move.sku]),
                    "trail": round(float(trail[move.sku]), 1),
                    "from": label(move.from_slot),
                    "to": label(move.to_slot),
                    "from_slot": move.from_slot,
                    "to_slot": move.to_slot,
                    "partner_sku": str(w.sku_codes[partner]) if partner >= 0 else None,
                    "partner_name": str(w.sku_names[partner]) if partner >= 0 else None,
                    "partner_trail": round(float(trail[partner]), 1) if partner >= 0 else None,
                    "cost": move.cost,
                }
            )
        return rows

    def write_day(self, twin: Twin, record: DayRecord) -> None:
        i = self.index
        self.index += 1
        day = record.day
        static_layout = self.static_layouts[i]
        static_metres = self.static_metres[i]
        trail_metres = record.order_metres
        month = day.month_key
        totals = self.month_totals.setdefault(month, [0.0, 0.0, 0])
        totals[0] += float(static_metres.sum())
        totals[1] += float(trail_metres.sum())
        totals[2] += day.n_orders
        self.static_total += float(static_metres.sum())
        self.trail_total += float(trail_metres.sum())
        sizes = np.diff(np.append(day.order_starts, len(day.route_skus)))
        pick, day_saving = representative_order(static_metres, trail_metres, sizes)
        skus = day.order_skus(pick)
        saved_hours = (self.static_total - self.trail_total) / config.WALKING_SPEED_MPS / 3600
        n_slots = self.warehouse.n_slots
        payload = {
            "date": day.date,
            "orders": day.n_orders,
            "static_bins": trail_bins(static_layout, twin.trail, n_slots),
            "trail_bins": trail_bins(record.slot_of_at_pick, twin.trail, n_slots),
            "kpi": {
                "static_today": round(float(static_metres.mean()), 1),
                "trail_today": round(float(trail_metres.mean()), 1),
                "static_mtd": round(totals[0] / totals[2], 1),
                "trail_mtd": round(totals[1] / totals[2], 1),
                "moves_tonight": sum(m.cost for m in record.moves),
                "moves_ytd": int(twin.moves),
                "saved_hours_ytd": round(saved_hours, 1),
                "net_hours_ytd": round(saved_hours - twin.moves * self.minutes_per_move / 60, 1),
            },
            "moves": self.describe_moves(record, twin.trail),
            "route_order": {
                "id": str(day.order_ids[pick]),
                "lines": int(len(skus)),
                "day_saving_pct": round(100 * day_saving, 1),
                "static": route_view(
                    static_layout[skus], float(static_metres[pick]), self.warehouse
                ),
                "trail": route_view(
                    record.slot_of_at_pick[skus], float(trail_metres[pick]), self.warehouse
                ),
            },
        }
        listed = day_orders(day, static_layout, record.slot_of_at_pick, static_metres, trail_metres)
        (self.out / "days" / f"{day.date}.json").write_text(
            json.dumps(payload, separators=(",", ":"))
        )
        (self.out / "orders" / f"{day.date}.json").write_text(
            json.dumps({"date": day.date, "orders": listed}, separators=(",", ":"))
        )


def whatif_grid(
    workload: Workload,
    seeds: list[int],
    run: Callable[[Workload, list[RunSpec]], list[RunResult]],
) -> dict:
    """Mean walking hours saved and moves per (K, rho, theta) with the re-targeting planner."""
    specs = [RunSpec("static", policies.STATIC, s) for s in seeds]
    specs += [RunSpec("quarterly", policies.QUARTERLY, s) for s in seeds]
    grid = [(r, t, k) for r in WHATIF_RHOS for t in WHATIF_THETAS for k in WHATIF_BUDGETS]
    for rho, theta, budget in grid:
        params = config.PlannerParams(rho=rho, theta=theta, budget=budget, retarget=True)
        specs += [RunSpec("grid", policies.SCENTRA, s, params) for s in seeds]
    results = run(workload, specs)
    n = len(seeds)
    static = {r.seed: r for r in results[:n]}
    quarterly = results[n : 2 * n]

    def summary(chunk: list[RunResult]) -> dict:
        return {
            "walk_m": round(float(np.mean([r.metres_per_order for r in chunk])), 1),
            "moves": round(float(np.mean([r.moves for r in chunk]))),
            "saved_h": round(
                float(np.mean([walking_hours_saved(static[r.seed], r) for r in chunk])), 1
            ),
        }

    cells = []
    for index, (rho, theta, budget) in enumerate(grid):
        chunk = results[2 * n + index * n : 2 * n + (index + 1) * n]
        cells.append({"rho": rho, "theta": theta, "K": budget, **summary(chunk)})
    lines = len(workload.test_row_skus)
    return {
        "seeds": seeds,
        "retarget": True,
        "static_walk_m": round(float(np.mean([r.metres_per_order for r in static.values()])), 1),
        "quarterly": summary(quarterly),
        "lines_per_day": round(lines / len(workload.test_dates)),
        "grid": cells,
    }


def write_engine_bundle(out: Path) -> Path:
    """Zip the engine modules and the scenario plan for Pyodide; the web app unpacks it."""
    target = out.parent / "py" / "scentra.zip"
    target.parent.mkdir(parents=True, exist_ok=True)
    source = Path(__file__).resolve().parent
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as bundle:
        for name in ENGINE_MODULES:
            bundle.write(source / f"{name}.py", f"scentra/{name}.py")
        bundle.write(config.ROOT / "experiments" / "scenarios.yaml", "experiments/scenarios.yaml")
    return target


def write_scenario_data(workload: Workload, validation: Workload, out: Path) -> list[Path]:
    """The replay and year-1 validation workloads, so the Tests tab can re-run scenarios."""
    targets = [out / name for name in SCENARIO_DATA]
    workload.save(targets[0])
    validation.save(targets[1])
    return targets


def write_sample(raw_rows, out: Path, start: str = "2010-09-01", end: str = "2011-09-01") -> Path:
    """Twelve months of raw UCI rows with everyday column names, gzipped, for the Run tab."""
    rows = raw_rows[(raw_rows["InvoiceDate"] >= start) & (raw_rows["InvoiceDate"] < end)]
    sample = rows.rename(
        columns={
            "Invoice": "Order No",
            "StockCode": "Item Code",
            "Description": "Item Name",
            "Quantity": "Qty",
            "InvoiceDate": "Order Date",
        }
    )[["Order No", "Item Code", "Item Name", "Qty", "Order Date"]]
    sample = sample.copy()
    sample["Order Date"] = sample["Order Date"].dt.strftime("%Y-%m-%d %H:%M")
    target = out / "sample_orders.csv.gz"
    with gzip.open(target, "wt", encoding="utf-8", newline="") as handle:
        sample.to_csv(handle, index=False)
    return target


def export_viewer(
    workload: Workload,
    out: Path,
    params: config.PlannerParams,
    seeds: list[int],
    run: Callable[[Workload, list[RunSpec]], list[RunResult]],
    minutes_per_move: float = config.MINUTES_PER_MOVE,
    warehouse: Warehouse = DEFAULT_WAREHOUSE,
    progress: Callable[[str], None] = lambda message: None,
) -> dict:
    """Write index.json, one file per picking day and one list of that day's orders."""
    for folder in (out / "days", out / "orders"):
        if folder.exists():
            shutil.rmtree(folder)
        folder.mkdir(parents=True)
    write_items(workload, out)
    exporter = DayExporter(workload, warehouse, out, minutes_per_move)
    progress("replaying static layout")
    static = Twin(workload, policies.STATIC, seeds[0], warehouse=warehouse).run(
        exporter.collect_static
    )
    progress("replaying Scentra and writing day files")
    trail = Twin(workload, policies.SCENTRA, seeds[0], params, warehouse=warehouse).run(
        exporter.write_day
    )
    quarterly = Twin(workload, policies.QUARTERLY, seeds[0], warehouse=warehouse).run()
    progress("what-if grid")
    grid = whatif_grid(workload, seeds, run)
    months = sorted(exporter.month_totals)
    index = {
        "generated_by": "python -m scentra export-viewer",
        "source": "UCI Online Retail II (CC BY 4.0), test period replayed day by day",
        "simulated": True,
        "warehouse": warehouse.to_dict(),
        "bin_edges": list(BIN_EDGES),
        "seed": seeds[0],
        "params": {
            "rho": params.rho,
            "theta": params.theta,
            "budget": params.budget,
            "retarget": params.retarget,
            "tuned_on": "year 1 only (history Dec 2009 - May 2010, validation Jun - Nov 2010)",
        },
        "minutes_per_move": minutes_per_move,
        "walking_speed_mps": config.WALKING_SPEED_MPS,
        "dates": [str(d) for d in workload.test_dates],
        "monthly": [
            {
                "month": m,
                "static": round(static.monthly_metres_per_order[m], 1),
                "scentra": round(trail.monthly_metres_per_order[m], 1),
                "quarterly": round(quarterly.monthly_metres_per_order[m], 1),
            }
            for m in months
        ],
        "totals": {
            name: {
                "metres_per_order": round(result.metres_per_order, 1),
                "moves": result.moves,
                "orders": result.orders,
            }
            for name, result in (("static", static), ("quarterly", quarterly), ("scentra", trail))
        },
        "whatif": grid,
    }
    (out / "index.json").write_text(json.dumps(index, separators=(",", ":")))
    return index
