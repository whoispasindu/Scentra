from dataclasses import dataclass

import numpy as np

from scentra import config
from scentra.constraints import N_CLASSES, Constraints
from scentra.layout import DEFAULT_WAREHOUSE, Warehouse, occupancy


@dataclass(frozen=True)
class Move:
    """One of tonight's moves: sku takes to_slot; the partner, if any, takes from_slot."""

    sku: int
    from_slot: int
    to_slot: int
    partner: int
    cost: int


def slot_values(occupant: np.ndarray, trail: np.ndarray, locked: np.ndarray | None) -> np.ndarray:
    """Trail of each slot's occupant, 0 when empty, infinite when locked."""
    value = np.where(occupant >= 0, trail[np.maximum(occupant, 0)], 0.0)
    return value if locked is None else np.where(locked, np.inf, value)


def movable(slot_of: np.ndarray, trail: np.ndarray, locked: np.ndarray | None) -> np.ndarray:
    """Placed products with a trail above the floor that do not sit in a locked slot."""
    eligible = (slot_of >= 0) & (trail > config.TRAIL_FLOOR)
    if locked is not None:
        eligible &= ~locked[np.maximum(slot_of, 0)]
    return eligible


def propose_targets(
    slot_of: np.ndarray,
    trail: np.ndarray,
    occupant: np.ndarray,
    theta: float,
    warehouse: Warehouse = DEFAULT_WAREHOUSE,
    locked: np.ndarray | None = None,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Rank candidate moves by benefit; returns candidates, targets, slot values and order.
    Locked slots are never a target, and their products never move."""
    geometry = warehouse.geometry
    slot_value = slot_values(occupant, trail, locked)
    running_minimum = np.minimum.accumulate(slot_value[geometry.order])
    candidates = np.nonzero(movable(slot_of, trail, locked))[0]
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


def propose_constrained_targets(
    slot_of: np.ndarray,
    trail: np.ndarray,
    occupant: np.ndarray,
    theta: float,
    warehouse: Warehouse,
    constraints: Constraints,
    locked: np.ndarray | None = None,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """propose_targets where each SKU only targets slots its class may use."""
    geometry = warehouse.geometry
    slot_value = slot_values(occupant, trail, locked)
    ordered_value = slot_value[geometry.order]
    all_candidates, all_targets, all_gain = [], [], []
    eligible = movable(slot_of, trail, locked)
    for product_class in range(N_CLASSES):
        candidates = np.nonzero(eligible & (constraints.sku_class == product_class))[0]
        if len(candidates) == 0:
            continue
        allowed = constraints.allowed(product_class)[geometry.order]
        running_minimum = np.minimum.accumulate(np.where(allowed, ordered_value, np.inf))
        threshold = trail[candidates] / (1 + theta)
        position = np.searchsorted(-running_minimum, -threshold, side="right")
        reachable = position < warehouse.n_slots
        candidates, position = candidates[reachable], position[reachable]
        targets = geometry.order[position]
        gain = geometry.cost[slot_of[candidates]] - geometry.cost[targets]
        worthwhile = gain > config.MIN_GAIN_DISTANCE
        all_candidates.append(candidates[worthwhile])
        all_targets.append(targets[worthwhile])
        all_gain.append(gain[worthwhile])
    if not all_candidates:
        empty = np.zeros(0, dtype=int)
        return empty, empty, slot_value, empty
    candidates = np.concatenate(all_candidates)
    targets = np.concatenate(all_targets)
    benefit = (trail[candidates] - slot_value[targets]) * np.concatenate(all_gain)
    return candidates, targets, slot_value, np.argsort(-benefit, kind="stable")


def next_target(
    sku: int,
    after_slot: int,
    current: int,
    trail: np.ndarray,
    theta: float,
    occupant: np.ndarray,
    used_slots: set[int],
    used_skus: set[int],
    warehouse: Warehouse,
    constraints: Constraints | None,
    locked: np.ndarray | None = None,
) -> int | None:
    """The next slot after after_slot (in dispatch order) that sku may still take tonight."""
    geometry = warehouse.geometry
    cost_limit = geometry.cost[current] - config.MIN_GAIN_DISTANCE
    for slot in geometry.order[geometry.rank[after_slot] + 1 :]:
        slot = int(slot)
        if geometry.cost[slot] >= cost_limit:
            return None
        if slot in used_slots or (locked is not None and locked[slot]):
            continue
        if constraints is not None and not constraints.sku_may_use(sku, slot):
            continue
        resident = int(occupant[slot])
        if resident < 0:
            return slot
        if resident in used_skus or trail[sku] <= (1 + theta) * trail[resident]:
            continue
        if constraints is not None and not constraints.sku_may_use(resident, current):
            continue
        return slot
    return None


def heal(
    slot_of: np.ndarray,
    trail: np.ndarray,
    budget: int,
    theta: float,
    warehouse: Warehouse = DEFAULT_WAREHOUSE,
    constraints: Constraints | None = None,
    retarget: bool = False,
    locked: np.ndarray | None = None,
) -> list[Move]:
    """Run one nightly planning pass, mutating slot_of and returning the moves made.

    With retarget, a candidate whose target is already taken tonight tries the next eligible
    slot instead of being skipped (the reference planner skips it). Locked slots, and the fixed
    products in them, are never part of a move.
    """
    occupant = occupancy(slot_of, warehouse.n_slots)
    if constraints is None:
        candidates, targets, _, order = propose_targets(
            slot_of, trail, occupant, theta, warehouse, locked
        )
    else:
        candidates, targets, _, order = propose_constrained_targets(
            slot_of, trail, occupant, theta, warehouse, constraints, locked
        )
    used_slots: set[int] = set()
    used_skus: set[int] = set()
    moves: list[Move] = []
    spent = 0
    for index in order:
        if spent >= budget:
            break
        sku, target = int(candidates[index]), int(targets[index])
        current = int(slot_of[sku])
        if current in used_slots or sku in used_skus:
            continue
        resident = int(occupant[target])
        blocked_target = (
            target in used_slots
            or (locked is not None and locked[target])
            or (resident >= 0 and resident in used_skus)
            or (resident >= 0 and trail[sku] <= (1 + theta) * trail[resident])
            or (
                resident >= 0
                and constraints is not None
                and not constraints.sku_may_use(resident, current)
            )
        )
        if blocked_target:
            if not retarget:
                continue
            alternative = next_target(
                sku,
                target,
                current,
                trail,
                theta,
                occupant,
                used_slots,
                used_skus,
                warehouse,
                constraints,
                locked,
            )
            if alternative is None:
                continue
            target = alternative
            resident = int(occupant[target])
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
