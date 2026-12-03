import csv
import io

from scentra import config, policies
from scentra.custom import MOVE_LIST_COLUMNS, default_split, run_custom
from scentra.layout import Warehouse


def test_run_custom_compares_policies_and_writes_a_move_list(small_lines):
    warehouse = Warehouse(aisles=8, bays=10, levels=3, sides=2, dispatch="left")
    params = config.PlannerParams(budget=4)
    run = run_custom(small_lines, warehouse, params)
    assert run.split_date == default_split(small_lines)
    assert [row["policy"] for row in run.summary()] == list(
        (policies.STATIC, policies.QUARTERLY, policies.SCENTRA)
    )
    assert run.summary()[0]["walking_saved_pct"] == 0
    rows = list(csv.DictReader(io.StringIO(run.move_list_csv())))
    assert tuple(rows[0].keys()) == MOVE_LIST_COLUMNS
    assert sum(int(r["moves"]) for r in rows) <= 4
    assert all(r["from_location"].startswith("A") for r in rows)
    payload = run.to_dict()
    assert payload["simulated"] is True
    assert payload["warehouse"]["dispatch"] == "left"
