import json

import numpy as np
import pytest

from scentra import browser, config
from scentra.layout import Warehouse
from scentra.pheromone import build_trail
from scentra.profile import ProfileSpec, read_sales, replay, write_sales

WAREHOUSE = Warehouse(aisles=8, bays=10, levels=3, sides=2, dispatch="left")
LABELS = [WAREHOUSE.label(s) for s in range(WAREHOUSE.n_slots)]
PARAMS = config.PlannerParams(rho=0.05, theta=1.0, budget=10, retarget=True)
FIXED = ("P0150", "P0151")


def sales_text(lines) -> str:
    return write_sales(
        lines["Invoice"].tolist(),
        lines["StockCode"].tolist(),
        lines["day"].dt.strftime("%Y-%m-%d").tolist(),
        [f"Product {code[1:]}" for code in lines["StockCode"]],
    )


def locations_text(skip: set[str] = frozenset()) -> str:
    slots = np.random.default_rng(3).permutation(WAREHOUSE.n_slots)[:300]
    rows = ["code,location,fixed"]
    for i, slot in enumerate(slots):
        code = f"P{i:04d}"
        if code not in skip:
            rows.append(f"{code},{LABELS[slot]},{'yes' if code in FIXED else ''}")
    return "\n".join(rows) + "\n"


@pytest.fixture(scope="module")
def uploads(small_lines):
    days = small_lines["day"].dt.strftime("%Y-%m-%d")
    first, second = small_lines[days < "2024-03-01"], small_lines[days >= "2024-03-01"]
    return [(sales_text(first), None), (sales_text(second), None)]


def spec(uploads, events=(), locations=None, **changes) -> ProfileSpec:
    return ProfileSpec(
        warehouse=WAREHOUSE,
        params=changes.get("params", PARAMS),
        uploads=uploads,
        locations=locations_text() if locations is None else locations or None,
        events=list(events),
    )


def test_sales_round_trip_and_only_the_listed_days_count(small_lines, uploads):
    sales = read_sales(uploads, set())
    assert len(sales.line_sku) == len(small_lines) and sales.n_days == 120
    assert sales.names[list(sales.codes).index("P0007")] == "Product 0007"
    first_days = read_sales(uploads[:1], set()).dates.tolist()
    keep = [(uploads[0][0], first_days[:5]), (uploads[1][0], [])]
    assert read_sales(keep, set()).dates.tolist() == first_days[:5]


def test_trails_follow_every_saved_day(small_lines, uploads):
    state = replay(spec(uploads))
    sales = state.sales
    daily = [
        np.bincount(sales.line_sku[sales.line_day == d], minlength=len(sales.codes))
        for d in range(sales.n_days)
    ]
    assert np.allclose(state.trail, build_trail(daily, PARAMS.rho, len(sales.codes)))
    assert state.tonight is not None and state.tonight.night == sales.dates[-1]
    assert 0 < len(state.tonight.moves) <= PARAMS.budget


def test_a_suggested_move_changes_the_layout_only_once_it_is_done(uploads):
    before = replay(spec(uploads))
    rows = before.move_rows()
    night = before.tonight.night
    assert all(r["status"] == "open" for r in rows)
    done, skipped = rows[0], rows[1]
    events = [
        {"kind": "done", "night": night, "sku": done["sku"], "to": done["to_location"]},
        {"kind": "skipped", "night": night, "sku": skipped["sku"], "to": skipped["to_location"]},
    ]
    after = replay(spec(uploads, events))
    index = list(after.sales.codes)
    assert after.label(after.slot_of[index.index(done["sku"])]) == done["to_location"]
    assert after.label(after.slot_of[index.index(skipped["sku"])]) == skipped["from_location"]
    if done["partner_sku"]:
        partner = after.slot_of[index.index(done["partner_sku"])]
        assert after.label(partner) == done["from_location"]
    statuses = {r["sku"]: r["status"] for r in after.move_rows()}
    assert statuses[done["sku"]] == "done" and statuses[skipped["sku"]] == "skipped"
    assert after.to_dict()["nights"][-1] == {
        "night": night,
        "suggested": len(rows),
        "done": 1,
        "skipped": 1,
        "extra": 0,
    }
    assert after.done_moves == done["moves"]
    untouched = [r for r in rows[2:] if not {r["sku"], r["partner_sku"]} & {done["sku"]}]
    for row in untouched:
        assert after.label(after.slot_of[index.index(row["sku"])]) == row["from_location"]


def test_confirmed_moves_carry_into_the_following_days(uploads, small_lines):
    early = [(uploads[0][0], None)]
    plan = replay(spec(early))
    night = plan.tonight.night
    events = [
        {"kind": "done", "night": night, "sku": r["sku"], "to": r["to_location"]}
        for r in plan.move_rows()
    ]
    later = replay(spec(uploads, events)).to_dict()
    assert later["totals"]["done_moves"] == sum(r["moves"] for r in plan.move_rows())
    walk = {row["date"]: row for row in later["walk"]}
    assert walk[night]["actual"] == walk[night]["unchanged"]
    assert any(row["actual"] != row["unchanged"] for row in later["walk"] if row["date"] > night)


def test_fixed_products_are_never_suggested(uploads):
    state = replay(spec(uploads))
    codes = {r["sku"] for r in state.move_rows()} | {r["partner_sku"] for r in state.move_rows()}
    assert not codes & set(FIXED)
    assert state.to_dict()["fixed"] == len(FIXED)
    for night in state.nights:
        assert not {int(m.sku) for m in night.moves} & {
            list(state.sales.codes).index(code) for code in FIXED
        }


def test_manual_moves_and_new_products(uploads):
    missing = {"P0010", "P0011"}
    state = replay(spec(uploads, locations=locations_text(missing)))
    unplaced = {row["sku"]: row for row in state.unplaced()}
    assert set(unplaced) == missing
    assert all(row["suggested"] for row in unplaced.values())
    first, second = sorted(missing)
    events = [
        {
            "kind": "manual",
            "night": state.tonight.night,
            "sku": first,
            "to": unplaced[first]["suggested"],
        },
        {"kind": "manual", "night": "2024-01-02", "sku": second, "to": LABELS[0]},
    ]
    displaced = state.sales.codes[np.nonzero(state.slot_of == 0)[0][0]]
    placed = replay(spec(uploads, events, locations=locations_text(missing)))
    index = list(placed.sales.codes)
    assert placed.label(placed.slot_of[index.index(first)]) == unplaced[first]["suggested"]
    assert placed.slot_of[index.index(second)] == 0 and placed.manual_moves == 2
    assert [row["sku"] for row in placed.unplaced()] == [displaced]


def test_a_fresh_locations_file_resets_the_layout(uploads):
    night = replay(spec(uploads)).tonight.night
    text = "code,location\nP0001,A01-B01-L1\n"
    state = replay(spec(uploads, [{"kind": "resync", "night": "2024-01-01", "text": text}]))
    index = list(state.sales.codes)
    assert state.slot_of[index.index("P0001")] == 0
    assert state.fixed.sum() == 0
    assert len(state.unplaced()) > 0 and state.tonight.night == night


def test_without_locations_an_abc_start_is_assumed_and_labelled(uploads):
    state = replay(spec(uploads, locations=""))
    assert state.assumed_start and "No locations file" in state.warnings[0]
    resync = {"kind": "resync", "night": "2024-03-01", "text": locations_text()}
    synced = replay(spec(uploads, [resync], locations=""))
    assert "Until the locations file of 2024-03-01" in synced.warnings[0]
    first_day = state.sales.line_sku[state.sales.line_day == 0]
    assert (state.slot_of[np.unique(first_day)] >= 0).all()


def test_replay_is_the_same_every_time_and_reports_bad_changes(uploads):
    events = [{"kind": "manual", "night": "2024-02-01", "sku": "NOPE", "to": "Z99"}]
    one = replay(spec(uploads, events)).to_dict()
    two = replay(spec(uploads, events)).to_dict()
    assert one == two
    assert any("unknown product 'NOPE'" in w for w in one["warnings"])


def test_browser_saves_an_upload_and_replays_the_profile(tmp_path, small_lines):
    table = small_lines.rename(columns={"Invoice": "Order", "StockCode": "SKU"})
    table["Date"] = table["InvoiceDate"].dt.strftime("%Y-%m-%d")
    path = tmp_path / "orders.csv"
    table[["Order", "SKU", "Date"]].to_csv(path, index=False)
    mapping = json.dumps({"order_id": "Order", "sku": "SKU", "date": "Date"})
    saved = json.loads(browser.profile_sales(str(path), "orders.csv", mapping, False))
    assert len(saved["days"]) == 120 and saved["csv"].startswith("order,sku,date,name\n")
    settings = {
        "warehouse": {"aisles": 8, "bays": 10, "levels": 3, "sides": 2, "dispatch": "left"},
        "params": {"rho": 0.05, "theta": 1.0, "budget": 10, "retarget": True},
        "uploads": [{"text": saved["csv"], "days": saved["days"]}],
        "locations": locations_text(),
        "events": [],
    }
    state = json.loads(browser.profile_state(json.dumps(settings)))
    assert state["days"] == 120 and state["tonight"]["moves"]
    assert state["layout_csv"].startswith("code,name,location,fixed\n")
    assert state["totals"]["done_moves"] == 0 and state["totals"]["saved_pct"] == 0
