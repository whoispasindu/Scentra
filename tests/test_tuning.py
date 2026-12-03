import numpy as np
import pytest

from scentra.gapcheck import gap_check
from scentra.layout import Warehouse
from scentra.runner import run_specs
from scentra.tuning import Cell, choose, evaluate_grid, grid_specs
from scentra.workload import build_workload


def cell(budget: int, walk: float, saved: float, moves: float) -> Cell:
    return Cell(0.02, 0.5, budget, False, walk, moves, saved)


def test_choose_prefers_less_walking_within_two_percent():
    cells = [
        cell(5, 341.0, 369.2, 1340),
        cell(10, 318.7, 491.4, 2824),
        cell(20, 309.1, 544.5, 5111),
    ]
    assert choose(cells, 5).budget == 10
    assert choose(cells, 1).budget == 20


def test_choose_takes_the_best_net_when_nothing_ties():
    cells = [cell(2, 357.7, 277.5, 541), cell(10, 318.7, 491.4, 2824)]
    assert choose(cells, 10).budget == 2


def test_grid_has_96_settings_plus_static():
    specs = grid_specs([1])
    assert len(specs) == 97
    assert specs[0].policy == "static"


@pytest.mark.parametrize("seeds", [[1]])
def test_evaluate_grid_on_synthetic_orders(small_lines, seeds, monkeypatch):
    from scentra import tuning

    monkeypatch.setattr(tuning, "RHOS", (0.05,))
    monkeypatch.setattr(tuning, "THETAS", (0.5,))
    monkeypatch.setattr(tuning, "BUDGETS", (2, 6))
    workload = build_workload(small_lines, "2024-03-01")
    cells = evaluate_grid(workload, seeds, lambda w, specs: run_specs(specs, w))
    assert len(cells) == 4
    assert all(c.metres_per_order > 0 for c in cells)


def test_gap_check_approaches_the_exact_optimum(small_lines):
    workload = build_workload(small_lines, "2024-03-01")
    found = gap_check(workload, "2024-04-01", size=40, budget=6, warehouse=Warehouse())
    main = found["runs"]["theta=0.5"]["gap_pct_by_night"]
    assert main[0] >= main[-1] >= -1e-9
    assert np.isclose(found["runs"]["theta=0"]["final_gap_pct"], 0, atol=5)
