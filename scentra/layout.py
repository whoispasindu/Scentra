from dataclasses import dataclass
from functools import cached_property

import numpy as np

DISPATCH_POSITIONS = ("left", "centre", "right")
SIDE_LETTERS = "LR"


@dataclass(frozen=True)
class SlotGeometry:
    """Per-slot coordinates and dispatch cost, indexed by slot number."""

    aisle: np.ndarray
    bay: np.ndarray
    side: np.ndarray
    level: np.ndarray
    x: np.ndarray
    y: np.ndarray
    cost: np.ndarray
    order: np.ndarray
    rank: np.ndarray


@dataclass(frozen=True)
class Warehouse:
    """A rectangular pick area: parallel aisles, racks on one or both sides, one dispatch point.

    Slot s lives in aisle s // slots_per_aisle, bay (s // slots_per_bay) % bays,
    side (s % slots_per_bay) // levels and level s % levels.
    """

    aisles: int = 20
    bays: int = 30
    levels: int = 4
    sides: int = 2
    aisle_pitch: float = 4.0
    bay_width: float = 1.2
    cross_aisle: float = 2.0
    depot_offset: float = 3.0
    dispatch: str = "centre"

    def __post_init__(self) -> None:
        problems = []
        for name in ("aisles", "bays", "levels"):
            if int(getattr(self, name)) < 1:
                problems.append(f"{name} must be at least 1")
        if self.sides not in (1, 2):
            problems.append("sides must be 1 or 2")
        for name in ("aisle_pitch", "bay_width"):
            if float(getattr(self, name)) <= 0:
                problems.append(f"{name} must be positive")
        for name in ("cross_aisle", "depot_offset"):
            if float(getattr(self, name)) < 0:
                problems.append(f"{name} cannot be negative")
        if self.dispatch not in DISPATCH_POSITIONS:
            problems.append(f"dispatch must be one of {', '.join(DISPATCH_POSITIONS)}")
        if problems:
            raise ValueError("; ".join(problems))

    @property
    def slots_per_bay(self) -> int:
        return self.sides * self.levels

    @property
    def slots_per_aisle(self) -> int:
        return self.bays * self.slots_per_bay

    @property
    def n_slots(self) -> int:
        return self.aisles * self.slots_per_aisle

    @property
    def aisle_length(self) -> float:
        return self.bays * self.bay_width

    @property
    def traverse_length(self) -> float:
        return self.aisle_length + self.cross_aisle

    @property
    def x_dispatch(self) -> float:
        last_aisle_x = (self.aisles - 1) * self.aisle_pitch
        return {"left": 0.0, "centre": last_aisle_x / 2, "right": last_aisle_x}[self.dispatch]

    @cached_property
    def geometry(self) -> SlotGeometry:
        slots = np.arange(self.n_slots)
        aisle = slots // self.slots_per_aisle
        bay = (slots // self.slots_per_bay) % self.bays
        within_bay = slots % self.slots_per_bay
        x = aisle * self.aisle_pitch
        y = (bay + 0.5) * self.bay_width
        cost = 2 * np.abs(x - self.x_dispatch) + y / 10.0
        order = np.argsort(cost, kind="stable")
        rank = np.empty_like(order)
        rank[order] = np.arange(len(order))
        return SlotGeometry(
            aisle=aisle,
            bay=bay,
            side=within_bay // self.levels,
            level=within_bay % self.levels,
            x=x,
            y=y,
            cost=cost,
            order=order,
            rank=rank,
        )

    def label(self, slot: int) -> str:
        """Human-readable location such as A08-B12-R2 (aisle, bay, side, level)."""
        g = self.geometry
        side = SIDE_LETTERS[g.side[slot]] if self.sides == 2 else "F"
        return f"A{g.aisle[slot] + 1:02d}-B{g.bay[slot] + 1:02d}-{side}{g.level[slot] + 1}"

    def slot_at(self, aisle: int, bay: int, side: int, level: int) -> int:
        """Slot number for zero-based aisle, bay, side and level."""
        return aisle * self.slots_per_aisle + bay * self.slots_per_bay + side * self.levels + level

    def to_dict(self) -> dict:
        return {
            "aisles": self.aisles,
            "bays": self.bays,
            "levels": self.levels,
            "sides": self.sides,
            "aisle_pitch": self.aisle_pitch,
            "bay_width": self.bay_width,
            "cross_aisle": self.cross_aisle,
            "depot_offset": self.depot_offset,
            "dispatch": self.dispatch,
        }


DEFAULT_WAREHOUSE = Warehouse()


def reserve_positions(n_slots: int, reserve_fraction: float) -> np.ndarray:
    """Positions in the slot order kept free, spread evenly across slot quality."""
    count = int(round(n_slots * reserve_fraction))
    if count <= 0:
        return np.empty(0, dtype=int)
    return np.linspace(0, n_slots - 1, count).round().astype(int)


def full_assign(
    ranked_skus: np.ndarray,
    n_skus: int,
    reserve_fraction: float,
    warehouse: Warehouse = DEFAULT_WAREHOUSE,
) -> np.ndarray:
    """Assign ranked SKUs to the best slots, leaving a spread-out reserve free."""
    slot_of = np.full(n_skus, -1)
    usable_mask = np.ones(warehouse.n_slots, dtype=bool)
    usable_mask[reserve_positions(warehouse.n_slots, reserve_fraction)] = False
    usable = warehouse.geometry.order[usable_mask]
    placed = min(len(ranked_skus), len(usable))
    slot_of[ranked_skus[:placed]] = usable[:placed]
    return slot_of


def occupancy(slot_of: np.ndarray, n_slots: int) -> np.ndarray:
    """Return the SKU in every slot, or -1 where the slot is empty."""
    occupant = np.full(n_slots, -1)
    placed = slot_of >= 0
    occupant[slot_of[placed]] = np.nonzero(placed)[0]
    return occupant
