import json
import zipfile

import numpy as np

from scentra import config, export
from scentra.layout import Warehouse
from scentra.runner import run_specs
from scentra.workload import build_workload


def test_trail_bins_use_the_published_edges():
    slot_of = np.array([0, 1, 2, 3, 4, 5])
    trail = np.array([0.0, 2.0, 10.0, 37.0, 150.0, 500.0])
    bins = export.trail_bins(slot_of, trail, 8)
    assert bins == "012345--"


def test_representative_order_prefers_twelve_to_twenty_lines():
    static = np.array([100.0, 200.0, 300.0, 400.0])
    trail = np.array([50.0, 150.0, 270.0, 300.0])
    sizes = np.array([3, 15, 14, 30])
    index, saving = export.representative_order(static, trail, sizes)
    assert index in (1, 2)
    assert np.isclose(saving, 1 - 770 / 1000)


def test_export_writes_index_and_one_file_per_day(tmp_path, small_lines, monkeypatch):
    monkeypatch.setattr(export, "WHATIF_RHOS", (0.05,))
    monkeypatch.setattr(export, "WHATIF_THETAS", (1.0,))
    monkeypatch.setattr(export, "WHATIF_BUDGETS", (2, 10))
    workload = build_workload(small_lines, "2024-03-01")
    warehouse = Warehouse(aisles=8, bays=10, levels=4, sides=2)
    index = export.export_viewer(
        workload,
        tmp_path,
        config.PlannerParams(rho=0.05, theta=1.0, budget=10, retarget=True),
        [1],
        lambda w, specs: run_specs([s for s in specs], w),
        warehouse=warehouse,
    )
    files = sorted((tmp_path / "days").glob("*.json"))
    assert len(files) == len(workload.test_dates) == len(index["dates"])
    day = json.loads(files[-1].read_text())
    assert len(day["static_bins"]) == len(day["trail_bins"]) == warehouse.n_slots
    assert sum(m["cost"] for m in day["moves"]) <= 10
    route = day["route_order"]
    assert route["static"]["metres"] > 0 and route["trail"]["path"][0] == route["trail"]["path"][-1]
    listed = json.loads((tmp_path / "orders" / files[-1].name).read_text())
    assert listed["date"] == day["date"] and "day_orders" not in day
    assert len(listed["orders"]) == day["orders"]
    first = listed["orders"][0]
    assert len(first["items"]) == len(first["static"]) == len(first["trail"]) > 0
    assert max(o["static_m"] for o in listed["orders"]) > 0
    assert {o["id"] for o in listed["orders"]} >= {route["id"]}
    items = json.loads((tmp_path / "orders" / "items.json").read_text())
    assert len(items) == workload.n_skus and max(first["items"]) < len(items)
    assert len(index["whatif"]["grid"]) == 2
    assert index["simulated"] is True


def test_engine_bundle_holds_the_browser_modules(tmp_path):
    bundle = export.write_engine_bundle(tmp_path / "data")
    names = zipfile.ZipFile(bundle).namelist()
    assert "scentra/browser.py" in names and "scentra/twin.py" in names
    assert "scentra/scenarios.py" in names and "experiments/scenarios.yaml" in names
    assert "scentra/cli.py" not in names and "scentra/data.py" not in names
