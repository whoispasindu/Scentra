import json

import numpy as np
import pytest

from scentra import browser, config, policies
from scentra.custom import run_custom
from scentra.layout import Warehouse, occupancy
from scentra.locations import StartSpec, read_locations
from scentra.planner import heal
from scentra.twin import Twin
from scentra.workload import build_workload

WAREHOUSE = Warehouse(aisles=8, bays=10, levels=3, sides=2, dispatch="left")
LABELS = [WAREHOUSE.label(s) for s in range(WAREHOUSE.n_slots)]
FIXED = {f"P{i:04d}" for i in range(140, 150)}


def site_file(n_products: int = 300, seed: int = 4) -> str:
    """Every product in a random slot, as a site would list it, with a few fixed ones."""
    slots = np.random.default_rng(seed).permutation(WAREHOUSE.n_slots)[:n_products]
    lines = ["Item Code;Item Name;Bin Location;Keep fixed"]
    for i, slot in enumerate(slots):
        code = f"P{i:04d}"
        lines.append(f"{code};Product {i};{LABELS[slot]};{'yes' if code in FIXED else ''}")
    return "﻿" + "\n".join(lines) + "\n"


@pytest.fixture(scope="module")
def start() -> StartSpec:
    return read_locations(site_file(), LABELS).spec


def test_reads_named_columns_in_any_order_and_any_delimiter():
    found = read_locations(site_file(), LABELS)
    assert found.lines == 300 and found.problem_count == 0
    assert found.columns == {
        "location": "Bin Location",
        "fixed": "Keep fixed",
        "code": "Item Code",
        "name": "Item Name",
    }
    assert found.spec.fixed == frozenset(FIXED)
    swapped = "Name,Location,SKU\nMug,a01-b01-l1,x1\n"
    assert read_locations(swapped, LABELS).spec.slots == (("X1", 0),)


def test_explains_every_skipped_line():
    text = "code,location\nA,A01-B01-L1\nB,Z99\nC,A01-B01-L1\nA,A01-B01-L2\n,A01-B01-L3\nD,\n"
    found = read_locations(text, LABELS)
    assert found.spec.slots == (("A", 0),)
    assert found.problem_count == 5
    assert "'Z99' is not a slot name" in found.problems[0]
    assert "already holds the product on line 2" in found.problems[1]
    assert "already placed on line 2" in found.problems[2]
    assert "no product code" in found.problems[3] and "no location" in found.problems[4]


def test_reads_files_without_a_header():
    found = read_locations("P1,Mug,A01-B01-L2,fixed\nP2,Cup,A01-B01-L3\n", LABELS)
    assert found.spec.slots == (("P1", 1), ("P2", 2)) and found.spec.fixed == {"P1"}


def test_unknown_products_hold_their_slots(small_lines):
    workload = build_workload(small_lines, "2024-03-01")
    spec = StartSpec((("P0001", 5), ("NOT-SOLD", 7)), frozenset({"P0001"}))
    layout = spec.build(workload.sku_codes, WAREHOUSE.n_slots)
    sku = list(workload.sku_codes).index("P0001")
    assert layout.slot_of[sku] == 5 and layout.fixed[sku]
    assert layout.held[7] and layout.locked[[5, 7]].all() and layout.locked.sum() == 2
    with pytest.raises(ValueError, match="two products"):
        StartSpec((("P0001", 5), ("P0002", 5))).build(workload.sku_codes, WAREHOUSE.n_slots)


def test_heal_never_moves_a_locked_product_or_fills_a_locked_slot():
    slot_of = np.array([40, 41, 400])
    trail = np.array([500.0, 1.0, 400.0])
    locked = np.zeros(WAREHOUSE.n_slots, dtype=bool)
    best = int(WAREHOUSE.geometry.order[0])
    locked[[40, best]] = True
    moves = heal(slot_of, trail, 10, 0.5, WAREHOUSE, None, True, locked)
    assert slot_of[0] == 40
    assert all(m.sku != 0 and best not in (m.to_slot, m.from_slot) for m in moves)
    assert moves and moves[0].sku == 2


def test_every_policy_starts_from_the_site_and_keeps_fixed_products(small_lines, start):
    workload = build_workload(small_lines, "2024-03-01")
    params = config.PlannerParams(rho=0.05, theta=1.0, budget=10, retarget=True)
    layout = start.build(workload.sku_codes, WAREHOUSE.n_slots)
    fixed = np.nonzero(layout.fixed)[0]
    assert len(fixed) == len(FIXED)
    for policy in (policies.CURRENT, policies.STATIC, policies.QUARTERLY, policies.SCENTRA):
        twin = Twin(workload, policy, 1, params, warehouse=WAREHOUSE, start=start)
        seen = []
        twin.run(lambda t, record, seen=seen: seen.append(record.slot_of_at_pick.copy()))
        for slot_of in seen:
            assert (slot_of[fixed] == layout.slot_of[fixed]).all(), policy
            occupant = occupancy(slot_of, WAREHOUSE.n_slots)
            assert (occupant[layout.slot_of[fixed]] == fixed).all()
        if policy == policies.CURRENT:
            listed = layout.slot_of >= 0
            assert (seen[-1][listed] == layout.slot_of[listed]).all() and twin.moves == 0
        if policy == policies.STATIC:
            assert twin.start_moves > 0 and twin.moves == twin.start_moves
        if policy == policies.SCENTRA:
            assert twin.start_moves == 0 and twin.moves > 0


def test_run_custom_compares_against_the_current_layout(small_lines, start):
    params = config.PlannerParams(rho=0.05, theta=1.0, budget=10, retarget=True)
    run = run_custom(small_lines, WAREHOUSE, params, start=start)
    summary = run.summary()
    assert [r["policy"] for r in summary] == ["current", "static", "quarterly", "scentra"]
    assert run.baseline == "current" and summary[0]["walking_saved_pct"] == 0
    assert summary[0]["moves"] == 0 and summary[1]["start_moves"] == summary[1]["moves"] > 0
    assert summary[3]["walking_saved_pct"] > 0
    fixed_codes = {code for code in FIXED}
    assert not any(m["sku"] in fixed_codes or m["partner_sku"] in fixed_codes for m in run.tonight)
    assert run.start["fixed"] == len(FIXED)
    assert any("starts from your locations file" in w for w in run.warnings)
    payload = run.to_dict()
    assert payload["baseline"] == "current" and payload["start"]["listed_in_orders"] > 0


def test_browser_checks_and_uses_a_locations_file(tmp_path, small_lines):
    table = small_lines.rename(columns={"Invoice": "Order", "StockCode": "SKU"})
    table["Date"] = table["InvoiceDate"].dt.strftime("%Y-%m-%d")
    path = tmp_path / "orders.csv"
    table[["Order", "SKU", "Date"]].to_csv(path, index=False)
    mapping = json.dumps({"order_id": "Order", "sku": "SKU", "date": "Date"})
    browser.check(str(path), "orders.csv", mapping, False)
    warehouse = {"aisles": 8, "bays": 10, "levels": 3, "sides": 2, "dispatch": "left"}
    report = json.loads(browser.check_locations(site_file(), json.dumps(warehouse)))
    assert report["placed"] == 300 and report["fixed"] == len(FIXED)
    assert report["in_orders"] == 300 and report["slots"] == WAREHOUSE.n_slots
    settings = {
        "warehouse": warehouse,
        "params": {"rho": 0.05, "theta": 1.0, "budget": 6, "retarget": True},
        "locations": site_file(),
    }
    result = json.loads(
        browser.run(str(path), "orders.csv", mapping, False, json.dumps(settings), lambda *a: None)
    )
    assert result["baseline"] == "current"
    assert [r["policy"] for r in result["summary"]][0] == "current"
