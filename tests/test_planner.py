import numpy as np
import pytest

from scentra import config
from scentra.layout import DEFAULT_WAREHOUSE, occupancy
from scentra.planner import heal

SLOT_COST = DEFAULT_WAREHOUSE.geometry.cost
SLOT_ORDER = DEFAULT_WAREHOUSE.geometry.order

N_SKUS = 4000
THETA = 0.5


@pytest.fixture
def warehouse() -> tuple[np.ndarray, np.ndarray]:
    rng = np.random.default_rng(3)
    slot_of = np.full(N_SKUS, -1)
    slot_of[:] = rng.permutation(DEFAULT_WAREHOUSE.n_slots)[:N_SKUS]
    trail = rng.pareto(1.2, N_SKUS) * 5
    return slot_of, trail


def assert_one_sku_per_slot(slot_of: np.ndarray) -> None:
    placed = slot_of[slot_of >= 0]
    assert len(np.unique(placed)) == len(placed)


@pytest.mark.parametrize("budget", [2, 5, 10, 40])
def test_heal_respects_budget_and_invariants(warehouse, budget):
    slot_of, trail = warehouse
    before = slot_of.copy()
    moves = heal(slot_of, trail, budget, THETA)

    assert moves
    assert sum(move.cost for move in moves) <= budget
    assert_one_sku_per_slot(slot_of)
    assert (slot_of >= 0).sum() == (before >= 0).sum()

    movers = [move.sku for move in moves]
    partners = [move.partner for move in moves if move.partner >= 0]
    touched = movers + partners
    assert len(touched) == len(set(touched))

    for move in moves:
        assert before[move.sku] == move.from_slot
        assert slot_of[move.sku] == move.to_slot
        if move.partner >= 0:
            assert slot_of[move.partner] == move.from_slot
            assert trail[move.sku] > (1 + THETA) * trail[move.partner]
        assert SLOT_COST[move.from_slot] - SLOT_COST[move.to_slot] > config.MIN_GAIN_DISTANCE


def test_budget_of_one_only_allows_moves_into_empty_slots(warehouse):
    slot_of, trail = warehouse
    moves = heal(slot_of, trail, 1, THETA)
    assert all(move.partner == -1 and move.cost == 1 for move in moves)
    assert_one_sku_per_slot(slot_of)


def test_unmoved_skus_keep_their_slots(warehouse):
    slot_of, trail = warehouse
    before = slot_of.copy()
    moves = heal(slot_of, trail, 10, THETA)
    touched = {m.sku for m in moves} | {m.partner for m in moves if m.partner >= 0}
    untouched = np.array([i for i in range(N_SKUS) if i not in touched])
    assert (slot_of[untouched] == before[untouched]).all()


def test_zero_budget_makes_no_moves(warehouse):
    slot_of, trail = warehouse
    before = slot_of.copy()
    assert heal(slot_of, trail, 0, THETA) == []
    assert (slot_of == before).all()


def test_move_into_empty_slot_costs_one():
    slot_of = np.array([SLOT_ORDER[-1]])
    trail = np.array([100.0])
    moves = heal(slot_of, trail, 5, THETA)
    assert len(moves) == 1
    assert moves[0].cost == 1 and moves[0].partner == -1
    assert slot_of[0] == SLOT_ORDER[0]


def test_swap_blocked_when_trails_are_within_threshold():
    slot_of = np.random.default_rng(0).permutation(DEFAULT_WAREHOUSE.n_slots)
    trail = np.full(DEFAULT_WAREHOUSE.n_slots, 9.5)
    trail[slot_of == SLOT_ORDER[0]] = 8.0
    trail[slot_of == SLOT_ORDER[-1]] = 10.0
    before = slot_of.copy()
    assert heal(slot_of, trail, 10, THETA) == []
    assert (slot_of == before).all()


def test_swap_happens_when_incoming_trail_beats_threshold():
    worst, best = SLOT_ORDER[-1], SLOT_ORDER[0]
    slot_of = np.array([worst, best])
    trail = np.array([100.0, 2.0])
    moves = heal(slot_of, trail, 10, THETA)
    assert len(moves) == 1 and moves[0].cost == 2
    assert slot_of.tolist() == [best, worst]
    assert occupancy(slot_of, DEFAULT_WAREHOUSE.n_slots)[best] == 0


def test_cold_skus_are_never_candidates():
    slot_of = np.array([SLOT_ORDER[-1]])
    assert heal(slot_of, np.array([config.TRAIL_FLOOR]), 10, THETA) == []
