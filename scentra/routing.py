import numpy as np

from scentra import config
from scentra.layout import SLOT_AISLE, SLOT_Y


def route_distance(slots: np.ndarray) -> float:
    """S-shape walking distance in metres for one order picking the given slots."""
    aisles = SLOT_AISLE[slots]
    visited = np.unique(aisles)
    xs = visited * config.AISLE_PITCH
    x_min, x_max = xs.min(), xs.max()
    horizontal = (
        abs(config.X_DEPOT - x_min)
        + (x_max - x_min)
        + abs(x_max - config.X_DEPOT)
        + 2 * config.DEPOT_OFFSET
    )
    count = len(visited)
    if count % 2 == 0:
        vertical = count * config.TRAVERSE_LENGTH
    else:
        farthest = SLOT_Y[slots[aisles == visited.max()]].max() + config.CROSS / 2
        vertical = (count - 1) * config.TRAVERSE_LENGTH + 2 * farthest
    return float(horizontal + vertical)
