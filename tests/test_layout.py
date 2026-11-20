import numpy as np
import pytest

from scentra import config
from scentra.layout import (
    SLOT_AISLE,
    SLOT_BAY,
    SLOT_COST,
    SLOT_LEVEL,
    SLOT_ORDER,
    SLOT_SIDE,
    SLOT_Y,
    full_assign,
    occupancy,
    reserve_positions,
)


def test_slot_count_and_decomposition():
    assert config.N_SLOTS == 4800
    assert np.bincount(SLOT_AISLE).tolist() == [240] * 20
    assert SLOT_AISLE[239] == 0 and SLOT_AISLE[240] == 1
    assert SLOT_BAY[8] == 1 and SLOT_BAY[239] == 29
    assert SLOT_SIDE[3] == 0 and SLOT_SIDE[4] == 1
    assert SLOT_LEVEL[5] == 1


def test_geometry_constants():
    assert config.TRAVERSE_LENGTH == pytest.approx(38.0)
    assert config.X_DEPOT == pytest.approx(38.0)
    assert SLOT_Y[0] == pytest.approx(0.6)


def test_cost_formula_and_best_slot():
    assert SLOT_COST[0] == pytest.approx(2 * 38.0 + 0.06)
    best = SLOT_ORDER[0]
    assert SLOT_AISLE[best] == 9
    assert SLOT_COST[best] == pytest.approx(4.06)
    assert sorted(SLOT_ORDER.tolist()) == list(range(config.N_SLOTS))
    assert np.all(np.diff(SLOT_COST[SLOT_ORDER]) >= 0)


def test_reserve_positions_spread_across_quality():
    positions = reserve_positions(0.1)
    assert len(positions) == 480
    assert positions[0] == 0 and positions[-1] == config.N_SLOTS - 1
    assert len(np.unique(positions)) == len(positions)
    assert reserve_positions(0.0).size == 0


def test_full_assign_ranks_into_usable_slots():
    ranked = np.arange(10)
    slot_of = full_assign(ranked, n_skus=20, reserve_fraction=0.5)
    assert (slot_of[10:] == -1).all()
    assert len(set(slot_of[:10].tolist())) == 10
    assert (SLOT_COST[slot_of[:9]] <= SLOT_COST[slot_of[1:10]]).all()
    reserved = set(SLOT_ORDER[reserve_positions(0.5)].tolist())
    assert not reserved & set(slot_of[:10].tolist())


def test_full_assign_truncates_when_slots_run_out():
    slot_of = full_assign(np.arange(4800), n_skus=4800, reserve_fraction=0.25)
    assert (slot_of >= 0).sum() == 3600


def test_occupancy_inverts_assignment():
    slot_of = np.array([5, -1, 2])
    occupant = occupancy(slot_of)
    assert occupant[5] == 0 and occupant[2] == 2
    assert (occupant >= 0).sum() == 2
