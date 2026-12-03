import json

from scentra import browser
from scentra.workload import build_workload


def test_browser_entry_points_round_trip(tmp_path, small_lines):
    table = small_lines.rename(columns={"Invoice": "Order No", "StockCode": "Item Code"})
    table["Order Date"] = table["InvoiceDate"].dt.strftime("%d/%m/%Y %H:%M")
    path = tmp_path / "orders.csv"
    table[["Order No", "Item Code", "Order Date"]].to_csv(path, index=False)
    found = json.loads(browser.inspect_file(str(path), "orders.csv"))
    assert found["guess"]["order_id"] == "Order No" and found["guess"]["date"] == "Order Date"
    mapping = json.dumps({"order_id": "Order No", "sku": "Item Code", "date": "Order Date"})
    checked = json.loads(browser.check(str(path), "orders.csv", mapping, True))
    assert checked["report"]["rows_kept"] == len(table)
    calls = []
    settings = {
        "warehouse": {"aisles": 8, "bays": 10, "levels": 4, "sides": 2, "dispatch": "right"},
        "params": {"rho": 0.05, "theta": 1.0, "budget": 6, "retarget": True},
        "stress": {"extra_orders": 0.3, "scan_loss": 0.2, "block_days": 5},
    }
    result = json.loads(
        browser.run(
            str(path), "orders.csv", mapping, True, json.dumps(settings), lambda *a: calls.append(a)
        )
    )
    assert [row["policy"] for row in result["summary"]] == ["static", "quarterly", "scentra"]
    assert result["move_list_csv"].startswith("order,sku")
    assert any("orders re-sampled" in w for w in result["warnings"])
    assert calls and calls[-1][1] == calls[-1][2]


def test_inspect_survives_blank_cells(tmp_path):
    path = tmp_path / "blank.csv"
    path.write_text("Order,SKU,Date,Name\n1,A,2025-01-01,\n2,B,2025-01-02,Mug\n")
    found = json.loads(browser.inspect_file(str(path), "blank.csv"))
    assert found["preview"][0][3] == ""


def test_scenario_reruns_in_the_browser_entry_point(tmp_path, small_lines):
    path = tmp_path / "workload.npz"
    build_workload(small_lines, "2024-03-01").save(path)
    messages = []
    found = json.loads(browser.run_scenario(str(path), str(path), "N1", "[1]", messages.append))
    assert found["id"] == "N1" and found["seeds"] == [1]
    assert found["headline"].endswith("%") and isinstance(found["passed"], bool)
    assert len(messages) == 3
    again = json.loads(browser.run_scenario(str(path), str(path), "X2", "[1]", messages.append))
    assert (
        again["values"]["clean_metres_per_order"] == found["values"]["scentra"]["metres_per_order"]
    )
    assert len(messages) == 3 + 4
