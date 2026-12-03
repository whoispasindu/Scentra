import subprocess
import sys

import numpy as np

from scentra import policies
from scentra.twin import simulate
from scentra.workload import Workload, build_workload


def test_split_and_orders(small_lines):
    workload = build_workload(small_lines, "2024-03-01")
    history = small_lines[small_lines["day"] < "2024-03-01"]
    test = small_lines[small_lines["day"] >= "2024-03-01"]
    assert len(workload.history_skus) == len(history)
    assert len(workload.test_row_skus) == len(test)
    assert len(workload.test_order_ids) == test["Invoice"].nunique()
    assert workload.test_dates[0] == "2024-03-01"
    assert workload.quarterly_after == "2024-03-15"
    assert sum(day.n_orders for day in workload.days) == test["Invoice"].nunique()
    day = workload.days[0]
    first_order = day.order_skus(0)
    expected = test[(test["day"] == "2024-03-01") & (test["Invoice"] == day.order_ids[0])]
    assert sorted(workload.sku_codes[first_order]) == sorted(expected["StockCode"])


def test_first_seen_keeps_order_of_first_appearance(small_lines):
    workload = build_workload(small_lines, "2024-03-01")
    history = small_lines[small_lines["day"] < "2024-03-01"]
    codes = workload.sku_codes[workload.first_seen]
    assert codes.tolist() == list(dict.fromkeys(history["StockCode"]))


def test_save_and_load_round_trip(tmp_path, small_lines):
    workload = build_workload(small_lines, "2024-03-01")
    path = tmp_path / "workload.npz"
    workload.save(path)
    loaded = Workload.load(path)
    assert loaded.quarterly_after == workload.quarterly_after
    assert np.array_equal(loaded.test_route_skus, workload.test_route_skus)
    for policy in (policies.STATIC, policies.SCENTRA):
        a = simulate(workload, policy, seed=2)
        b = simulate(loaded, policy, seed=2)
        assert a.total_metres == b.total_metres and a.moves == b.moves


def test_engine_imports_without_pandas():
    code = (
        "import sys; sys.modules['pandas'] = None\n"
        "import scentra.twin, scentra.planner, scentra.routing, scentra.workload, scentra.runner\n"
        "print('ok')"
    )
    completed = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True)
    assert completed.returncode == 0, completed.stderr
    assert completed.stdout.strip() == "ok"
