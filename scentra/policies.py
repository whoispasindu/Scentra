import numpy as np
import pandas as pd

from scentra import config
from scentra.layout import full_assign

RANDOM = "random"
STATIC = "static"
QUARTERLY = "quarterly"
ORACLE_MONTH = "oracle_month"
SCENTRA = "scentra"
POLICIES = (RANDOM, STATIC, QUARTERLY, ORACLE_MONTH, SCENTRA)


def rank_by_count(skus: np.ndarray, counts: np.ndarray) -> np.ndarray:
    """Order SKUs by descending count, keeping the given order among ties."""
    return skus[np.argsort(-counts[skus], kind="stable")]


def initial_layout(
    policy: str,
    n_skus: int,
    year1_first_seen: np.ndarray,
    year1_counts: np.ndarray,
    reserve_fraction: float,
    rng: np.random.Generator,
) -> np.ndarray:
    """Slot assignment on 1 Dec 2010 for the given policy."""
    if policy == RANDOM:
        permutation = rng.permutation(config.N_SLOTS)
        slot_of = np.full(n_skus, -1)
        slot_of[year1_first_seen] = permutation[: len(year1_first_seen)]
        return slot_of
    ranked = rank_by_count(year1_first_seen, year1_counts)
    return full_assign(ranked, n_skus, reserve_fraction)


def reslot_due(policy: str, day: pd.Timestamp, last_key: tuple[int, int] | None) -> bool:
    """Whether a full re-slot is scheduled for this picking day."""
    key = (day.year, day.month)
    if last_key == key:
        return False
    if policy == QUARTERLY:
        return day.month in config.QUARTERLY_MONTHS and day > config.QUARTERLY_AFTER
    return policy == ORACLE_MONTH
