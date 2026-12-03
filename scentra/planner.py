from dataclasses import dataclass

import numpy as np

from scentra import config
from scentra.layout import DEFAULT_WAREHOUSE, Warehouse, occupancy


@dataclass(frozen=True)
class Move:
    """One of tonight's moves: sku takes to_slot; the partner, if any, takes from_slot."""

    sku: int
    from_slot: int
    to_slot: int
    partner: int
    cost: int


def propose_targets(
    slot_of: np.ndarray,
    trail: np.ndarray,
    occupant: np.ndarray,
    theta: float,
    warehouse: Warehouse = DEFAULT_WAREHOUSE,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Rank candidate moves by benefit; returns candidates, targets, slot values and order."""
    geometry = warehouse.geometry
    slot_value = np.where(occupant >= 0, trail[np.maximum(occupant, 0)], 0.0)
    running_minimum = np.minimum.accumulate(slot_value[geometry.order])
    candidates = np.nonzero((slot_of >= 0) & (trail > config.TRAIL_FLOOR))[0]
    threshold = trail[candidates] / (1 + theta)
    position = np.searchsorted(-running_minimum, -threshold, side="right")
    reachable = position < warehouse.n_slots
    candidates, position = candidates[reachable], position[reachable]
    targets = geometry.order[position]
    gain = geometry.cost[slot_of[candidates]] - geometry.cost[targets]
    worthwhile = gain > config.MIN_GAIN_DISTANCE
    candidates, targets, gain = candidates[worthwhile], targets[worthwhile], gain[worthwhile]
    benefit = (trail[candidates] - slot_value[targets]) * gain
    return candidates, targets, slot_value, np.argsort(-benefit)


def heal(
    slot_of: np.ndarray,
    trail: np.ndarray,
    budget: int,
    theta: float,
    warehouse: Warehouse = DEFAULT_WAREHOUSE,
) -> list[Move]:
    """Run one nightly planning pass, mutating slot_of and returning the moves made."""
    occupant = occupancy(slot_of, warehouse.n_slots)
    candidates, targets, _, order = propose_targets(slot_of, trail, occupant, theta, warehouse)
    used_slots: set[int] = set()
    used_skus: set[int] = set()
    moves: list[Move] = []
    spent = 0
    for index in order:
        if spent >= budget:
            break
        sku, target = int(candidates[index]), int(targets[index])
        current = int(slot_of[sku])
        if target in used_slots or current in used_slots or sku in used_skus:
            continue
        resident = int(occupant[target])
        if resident >= 0 and resident in used_skus:
            continue
        if resident >= 0 and trail[sku] <= (1 + theta) * trail[resident]:
            continue
        cost = 1 if resident < 0 else 2
        if spent + cost > budget:
            continue
        slot_of[sku] = target
        occupant[target] = sku
        if resident >= 0:
            slot_of[resident] = current
            occupant[current] = resident
            used_skus.add(resident)
        else:
            occupant[current] = -1
        used_slots.update((target, current))
        used_skus.add(sku)
        moves.append(Move(sku, current, target, resident, cost))
        spent += cost
    return moves
