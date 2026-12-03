import numpy as np
import pytest

from scentra.layout import (
    DEFAULT_WAREHOUSE,
    Warehouse,
    full_assign,
    occupancy,
    reserve_positions,
)

GEOMETRY = DEFAULT_WAREHOUSE.geometry


def test_default_warehouse_matches_reference_constants():
    w = DEFAULT_WAREHOUSE
    assert w.n_slots == 4800
    assert w.slots_per_bay == 8 and w.slots_per_aisle == 240
    assert w.traverse_length == pytest.approx(38.0)
    assert w.x_dispatch == pytest.approx(38.0)
    assert GEOMETRY.y[0] == pytest.approx(0.6)


def test_slot_decomposition():
    assert np.bincount(GEOMETRY.aisle).tolist() == [240] * 20
    assert GEOMETRY.aisle[239] == 0 and GEOMETRY.aisle[240] == 1
    assert GEOMETRY.bay[8] == 1 and GEOMETRY.bay[239] == 29
    assert GEOMETRY.side[3] == 0 and GEOMETRY.side[4] == 1
    assert GEOMETRY.level[5] == 1
    assert DEFAULT_WAREHOUSE.slot_at(aisle=2, bay=3, side=1, level=2) == 2 * 240 + 3 * 8 + 4 + 2


def test_cost_formula_and_best_slot():
    assert GEOMETRY.cost[0] == pytest.approx(2 * 38.0 + 0.06)
    best = GEOMETRY.order[0]
    assert GEOMETRY.aisle[best] == 9
    assert GEOMETRY.cost[best] == pytest.approx(4.06)
    assert sorted(GEOMETRY.order.tolist()) == list(range(4800))
    assert np.all(np.diff(GEOMETRY.cost[GEOMETRY.order]) >= 0)


@pytest.mark.parametrize(
    ("dispatch", "best_aisle", "x_dispatch"), [("left", 0, 0.0), ("right", 4, 16.0)]
)
def test_dispatch_position_moves_the_best_slots(dispatch, best_aisle, x_dispatch):
    w = Warehouse(aisles=5, bays=10, levels=2, sides=2, dispatch=dispatch)
    assert w.x_dispatch == x_dispatch
    assert w.geometry.aisle[w.geometry.order[0]] == best_aisle


def test_single_sided_layout():
    w = Warehouse(aisles=3, bays=4, levels=3, sides=1)
    assert w.n_slots == 36
    assert set(w.geometry.side.tolist()) == {0}
    assert w.label(0) == "A01-B01-F1"


def test_labels_name_aisle_bay_side_level():
    w = DEFAULT_WAREHOUSE
    assert w.label(0) == "A01-B01-L1"
    assert w.label(w.slot_at(7, 11, 1, 1)) == "A08-B12-R2"


@pytest.mark.parametrize(
    "kwargs",
    [{"aisles": 0}, {"sides": 3}, {"bay_width": 0}, {"dispatch": "back"}, {"cross_aisle": -1}],
)
def test_invalid_warehouses_are_rejected(kwargs):
    with pytest.raises(ValueError):
        Warehouse(**kwargs)


def test_reserve_positions_spread_across_quality():
    positions = reserve_positions(4800, 0.1)
    assert len(positions) == 480
    assert positions[0] == 0 and positions[-1] == 4799
    assert len(np.unique(positions)) == len(positions)
    assert reserve_positions(4800, 0.0).size == 0


def test_full_assign_ranks_into_usable_slots():
    slot_of = full_assign(np.arange(10), n_skus=20, reserve_fraction=0.5)
    assert (slot_of[10:] == -1).all()
    assert len(set(slot_of[:10].tolist())) == 10
    assert (GEOMETRY.cost[slot_of[:9]] <= GEOMETRY.cost[slot_of[1:10]]).all()
    reserved = set(GEOMETRY.order[reserve_positions(4800, 0.5)].tolist())
    assert not reserved & set(slot_of[:10].tolist())


def test_full_assign_truncates_when_slots_run_out():
    slot_of = full_assign(np.arange(4800), n_skus=4800, reserve_fraction=0.25)
    assert (slot_of >= 0).sum() == 3600


def test_full_assign_on_a_custom_warehouse():
    w = Warehouse(aisles=4, bays=5, levels=2, sides=2)
    slot_of = full_assign(np.arange(10), n_skus=10, reserve_fraction=0.0, warehouse=w)
    assert slot_of.tolist() == w.geometry.order[:10].tolist()


def test_occupancy_inverts_assignment():
    occupant = occupancy(np.array([5, -1, 2]), 4800)
    assert occupant[5] == 0 and occupant[2] == 2
    assert (occupant >= 0).sum() == 2
