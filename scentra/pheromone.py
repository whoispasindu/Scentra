from collections.abc import Iterable

import numpy as np


def update_trail(trail: np.ndarray, rho: float, day_counts: np.ndarray) -> np.ndarray:
    """Evaporate every trail by rho, then deposit one unit per pick line."""
    return (1 - rho) * trail + day_counts


def build_trail(daily_counts: Iterable[np.ndarray], rho: float, n_skus: int) -> np.ndarray:
    """Fold a history of daily pick counts into a trail vector."""
    trail = np.zeros(n_skus)
    for day_counts in daily_counts:
        trail = update_trail(trail, rho, day_counts)
    return trail


def half_life_days(rho: float) -> float:
    """Number of nights after which an undisturbed trail halves."""
    return float(np.log(0.5) / np.log(1 - rho))
