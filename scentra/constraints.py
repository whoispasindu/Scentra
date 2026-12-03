from dataclasses import dataclass, field

import numpy as np

from scentra.layout import Warehouse, full_assign, reserve_positions

N_CLASSES = 4


@dataclass(frozen=True)
class Blockage:
    """Slots in one aisle, bays first_bay..last_bay (zero-based, inclusive), closed from the
    first picking day on or after start for a number of picking days."""

    aisle: int
    first_bay: int
    last_bay: int
    start: str
    picking_days: int

    def slots(self, warehouse: Warehouse) -> np.ndarray:
        g = warehouse.geometry
        return np.nonzero(
            (g.aisle == self.aisle) & (g.bay >= self.first_bay) & (g.bay <= self.last_bay)
        )[0]


@dataclass(frozen=True)
class SlotBlockage:
    """Named slots closed from the first picking day on or after start for a number of picking
    days; used where a warehouse has no aisle and bay numbering, such as a drawn floor plan."""

    slot_ids: tuple[int, ...]
    start: str
    picking_days: int

    def slots(self, warehouse: object) -> np.ndarray:
        return np.array(self.slot_ids, dtype=int)


@dataclass(frozen=True)
class ConstraintSpec:
    """Picklable recipe for constraints: synthetic product tags plus slot rules and blockages.

    Product tags are drawn from their own seeded generator so they never shift the twin's RNG.
    """

    tag_seed: int = 2026
    cold_share: float = 0.05
    heavy_share: float = 0.10
    cold_aisles: tuple[int, ...] = (0, 1)
    heavy_levels: tuple[int, ...] = (0, 1)
    blockages: tuple[Blockage | SlotBlockage, ...] = field(default_factory=tuple)

    def build(self, warehouse: Warehouse, n_skus: int) -> "Constraints":
        rng = np.random.default_rng(self.tag_seed)
        order = rng.permutation(n_skus)
        n_cold = int(round(self.cold_share * n_skus))
        n_heavy = int(round(self.heavy_share * n_skus))
        cold = np.zeros(n_skus, dtype=bool)
        heavy = np.zeros(n_skus, dtype=bool)
        cold[order[:n_cold]] = True
        heavy[order[n_cold : n_cold + n_heavy]] = True
        return Constraints(
            warehouse, cold, heavy, self.cold_aisles, self.heavy_levels, self.blockages
        )


class Constraints:
    """Where each product may sit. Cold-chain products live only in the cold aisles; other
    products may share those aisles except for one reserved slot per cold-chain product. Heavy
    products sit only on the low levels. Blocked slots take nothing."""

    def __init__(
        self,
        warehouse: Warehouse,
        cold: np.ndarray,
        heavy: np.ndarray,
        cold_aisles: tuple[int, ...] = (0, 1),
        heavy_levels: tuple[int, ...] = (0, 1),
        blockages: tuple[Blockage, ...] = (),
    ) -> None:
        g = warehouse.geometry
        in_cold_zone = np.isin(g.aisle, cold_aisles)
        low = np.isin(g.level, heavy_levels)
        self.warehouse = warehouse
        self.cold = cold
        self.heavy = heavy
        self.sku_class = cold.astype(int) * 2 + heavy.astype(int)
        cold_zone_by_cost = g.order[in_cold_zone[g.order]]
        cold_reserved = np.zeros(warehouse.n_slots, dtype=bool)
        cold_reserved[cold_zone_by_cost[: int(cold.sum())]] = True
        ambient = ~cold_reserved
        self.class_masks = np.stack([ambient, ambient & low, in_cold_zone, in_cold_zone & low])
        self.blockages = blockages
        self.blocked = np.zeros(warehouse.n_slots, dtype=bool)

    def allowed(self, product_class: int) -> np.ndarray:
        """Slots a product of this class may move into right now."""
        return self.class_masks[product_class] & ~self.blocked

    def sku_may_use(self, sku: int, slot: int) -> bool:
        return bool(self.class_masks[self.sku_class[sku], slot] and not self.blocked[slot])

    def violations(self, slot_of: np.ndarray) -> int:
        """Placed products sitting in a slot their class does not allow."""
        placed = np.nonzero(slot_of >= 0)[0]
        ok = self.class_masks[self.sku_class[placed], slot_of[placed]]
        return int((~ok).sum())

    def blocked_occupied(self, slot_of: np.ndarray) -> int:
        placed = slot_of[slot_of >= 0]
        return int(self.blocked[placed].sum())

    def update_blocks(self, day_index: int, first_days: dict[Blockage, int]) -> list[Blockage]:
        """Open or close blockages for this picking day; returns those starting today."""
        started = []
        self.blocked[:] = False
        for blockage in self.blockages:
            first = first_days[blockage]
            if first <= day_index < first + blockage.picking_days:
                self.blocked[blockage.slots(self.warehouse)] = True
                if day_index == first:
                    started.append(blockage)
        return started


def constrained_assign(
    ranked_skus: np.ndarray,
    n_skus: int,
    usable_order: np.ndarray,
    constraints: Constraints,
) -> np.ndarray:
    """Give each ranked SKU the best usable slot its class allows."""
    slot_of = np.full(n_skus, -1)
    taken = np.zeros(constraints.warehouse.n_slots, dtype=bool)
    lists = [usable_order[constraints.allowed(c)[usable_order]] for c in range(N_CLASSES)]
    pointers = [0] * N_CLASSES
    for sku in ranked_skus:
        c = constraints.sku_class[sku]
        candidates, p = lists[c], pointers[c]
        while p < len(candidates) and taken[candidates[p]]:
            p += 1
        if p < len(candidates):
            slot_of[sku] = candidates[p]
            taken[candidates[p]] = True
            p += 1
        pointers[c] = p
    return slot_of


def assign(
    ranked_skus: np.ndarray,
    n_skus: int,
    reserve_fraction: float,
    warehouse: Warehouse,
    constraints: "Constraints | None",
) -> np.ndarray:
    """full_assign, respecting constraints when given."""
    if constraints is None:
        return full_assign(ranked_skus, n_skus, reserve_fraction, warehouse)
    usable_mask = np.ones(warehouse.n_slots, dtype=bool)
    usable_mask[reserve_positions(warehouse.n_slots, reserve_fraction)] = False
    usable_order = warehouse.geometry.order[usable_mask]
    return constrained_assign(ranked_skus, n_skus, usable_order, constraints)


def constrained_random_layout(
    first_seen: np.ndarray, n_skus: int, permutation: np.ndarray, constraints: Constraints
) -> np.ndarray:
    """Random layout: each SKU takes the next slot in a random permutation its class allows."""
    return constrained_assign(first_seen, n_skus, permutation, constraints)


def assign_around(
    ranked_skus: np.ndarray,
    n_skus: int,
    warehouse: Warehouse,
    constraints: "Constraints | None",
    pinned: np.ndarray,
    locked: np.ndarray,
) -> np.ndarray:
    """Re-slot every movable product best-first around fixed products and locked slots, keeping
    the spare slots spread across slot quality. pinned holds each fixed product's slot, else -1."""
    movable = ranked_skus[pinned[ranked_skus] < 0]
    order = warehouse.geometry.order
    open_order = order[~locked[order]]
    spare = max(0, len(open_order) - len(movable))
    keep = np.ones(len(open_order), dtype=bool)
    if len(open_order):
        keep[reserve_positions(len(open_order), spare / len(open_order))] = False
    usable = open_order[keep]
    if constraints is None:
        slot_of = np.full(n_skus, -1)
        placed = min(len(movable), len(usable))
        slot_of[movable[:placed]] = usable[:placed]
    else:
        slot_of = constrained_assign(movable, n_skus, usable, constraints)
    fixed = pinned >= 0
    slot_of[fixed] = pinned[fixed]
    return slot_of
