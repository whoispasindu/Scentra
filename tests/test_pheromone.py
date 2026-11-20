import numpy as np
import pytest

from scentra import pheromone


def test_evaporation_half_life_matches_formula():
    rho = 0.02
    half_life = pheromone.half_life_days(rho)
    assert half_life == pytest.approx(34.31, abs=0.01)

    trail = np.array([1.0])
    for _ in range(34):
        trail = pheromone.update_trail(trail, rho, np.zeros(1))
    assert trail[0] > 0.5
    trail = pheromone.update_trail(trail, rho, np.zeros(1))
    assert trail[0] < 0.5


def test_deposit_is_added_after_evaporation():
    trail = pheromone.update_trail(np.array([10.0, 0.0]), 0.1, np.array([2, 5]))
    assert trail.tolist() == pytest.approx([11.0, 5.0])


def test_build_trail_folds_days_in_order():
    days = [np.array([1, 0]), np.array([0, 2])]
    trail = pheromone.build_trail(days, rho=0.5, n_skus=2)
    assert trail.tolist() == pytest.approx([0.5, 2.0])


def test_steady_deposit_converges_to_deposit_over_rho():
    trail = np.zeros(1)
    for _ in range(2000):
        trail = pheromone.update_trail(trail, 0.02, np.array([1]))
    assert trail[0] == pytest.approx(1 / 0.02, rel=1e-6)
