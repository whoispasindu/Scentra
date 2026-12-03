import numpy as np

from scentra import config
from scentra.constraints import Constraints, assign, constrained_random_layout
from scentra.layout import DEFAULT_WAREHOUSE, Warehouse

RANDOM = "random"
STATIC = "static"
QUARTERLY = "quarterly"
ORACLE_MONTH = "oracle_month"
SCENTRA = "scentra"
CURRENT = "current"
POLICIES = (RANDOM, STATIC, QUARTERLY, ORACLE_MONTH, SCENTRA)
RESLOT_AT_START = (STATIC, QUARTERLY)


def rank_by_count(skus: np.ndarray, counts: np.ndarray) -> np.ndarray:
    """Order SKUs by descending count, keeping the given order among ties."""
    return skus[np.argsort(-counts[skus], kind="stable")]


def initial_layout(
    policy: str,
    n_skus: int,
    first_seen: np.ndarray,
    history_counts: np.ndarray,
    reserve_fraction: float,
    rng: np.random.Generator,
    warehouse: Warehouse = DEFAULT_WAREHOUSE,
    constraints: Constraints | None = None,
) -> np.ndarray:
    """Slot assignment at the start of the test period for the given policy."""
    if policy == RANDOM:
        permutation = rng.permutation(warehouse.n_slots)
        if constraints is not None:
            return constrained_random_layout(first_seen, n_skus, permutation, constraints)
        slot_of = np.full(n_skus, -1)
        placed = min(len(first_seen), warehouse.n_slots)
        slot_of[first_seen[:placed]] = permutation[:placed]
        return slot_of
    ranked = rank_by_count(first_seen, history_counts)
    return assign(ranked, n_skus, reserve_fraction, warehouse, constraints)


def reslot_due(
    policy: str, date: str, last_month: str | None, quarterly_after: str = "2010-12-15"
) -> bool:
    """Whether a full re-slot is scheduled for this picking day (dates as YYYY-MM-DD)."""
    if last_month == date[:7]:
        return False
    if policy == QUARTERLY:
        return int(date[5:7]) in config.QUARTERLY_MONTHS and date > quarterly_after
    return policy == ORACLE_MONTH
