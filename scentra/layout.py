import numpy as np

from scentra import config


def build_slot_geometry() -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Return aisle index, x, y and dispatch cost for every slot."""
    slots = np.arange(config.N_SLOTS)
    aisle = slots // config.SLOTS_PER_AISLE
    bay = (slots // config.SLOTS_PER_BAY) % config.BAYS
    x = aisle * config.AISLE_PITCH
    y = (bay + 0.5) * config.BAY_WIDTH
    cost = 2 * np.abs(x - config.X_DEPOT) + y / 10.0
    return aisle, x, y, cost


SLOT_AISLE, SLOT_X, SLOT_Y, SLOT_COST = build_slot_geometry()
SLOT_BAY = (np.arange(config.N_SLOTS) // config.SLOTS_PER_BAY) % config.BAYS
SLOT_SIDE = (np.arange(config.N_SLOTS) % config.SLOTS_PER_BAY) // 4
SLOT_LEVEL = np.arange(config.N_SLOTS) % 4
SLOT_ORDER = np.argsort(SLOT_COST, kind="stable")


def reserve_positions(reserve_fraction: float) -> np.ndarray:
    """Positions in SLOT_ORDER kept free, spread evenly across slot quality."""
    count = int(round(config.N_SLOTS * reserve_fraction))
    if count <= 0:
        return np.empty(0, dtype=int)
    return np.linspace(0, config.N_SLOTS - 1, count).round().astype(int)


def full_assign(ranked_skus: np.ndarray, n_skus: int, reserve_fraction: float) -> np.ndarray:
    """Assign ranked SKUs to the best slots, leaving a spread-out reserve free."""
    slot_of = np.full(n_skus, -1)
    usable_mask = np.ones(config.N_SLOTS, dtype=bool)
    usable_mask[reserve_positions(reserve_fraction)] = False
    usable = SLOT_ORDER[usable_mask]
    placed = min(len(ranked_skus), len(usable))
    slot_of[ranked_skus[:placed]] = usable[:placed]
    return slot_of


def occupancy(slot_of: np.ndarray) -> np.ndarray:
    """Return the SKU in every slot, or -1 where the slot is empty."""
    occupant = np.full(config.N_SLOTS, -1)
    placed = slot_of >= 0
    occupant[slot_of[placed]] = np.nonzero(placed)[0]
    return occupant
