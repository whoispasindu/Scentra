"""Warehouses of any shape, drawn on a grid of square cells.

Each cell is aisle floor, a rack bay holding `levels` slots, a wall or obstacle, or a dispatch
point. Pickers walk on floor and dispatch cells only, moving between edge-adjacent cells, and
reach a rack bay from the floor cell beside it that is nearest dispatch. Walking distances are
exact shortest paths on that grid. An order is picked with a nearest-next-pick tour that starts
at the dispatch point nearest its first pick and ends at the one nearest its last pick.
"""

from dataclasses import dataclass
from functools import cached_property

import numpy as np

from scentra.layout import SlotGeometry, Warehouse

FLOOR = "."
RACK = "#"
WALL = "X"
DOCK = "D"
CELL_CODES = FLOOR + RACK + WALL + DOCK
KIND = "floor-plan"
MAX_SIDE = 160
MAX_LEVELS = 10
MAX_ACCESS_CELLS = 4000
LEVEL_TIE_BREAK = 0.01
STEPS = ((-1, 0), (1, 0), (0, -1), (0, 1))
BFS_BATCH_CELLS = 2_000_000


@dataclass(frozen=True)
class Network:
    """Walking network: the access cell of every rack bay and the distances between them."""

    access: np.ndarray
    access_cells: np.ndarray
    to_dock: np.ndarray
    between_steps: np.ndarray


def _breadth_first(
    start_rows: np.ndarray, start_cells: np.ndarray, n_rows: int, neighbours: np.ndarray
) -> np.ndarray:
    """Steps from the start cells of each row to every walkable cell; -1 where unreachable."""
    n_cells = len(neighbours)
    steps = np.full((n_rows, n_cells), -1, dtype=np.int32)
    steps[start_rows, start_cells] = 0
    rows, cells = start_rows, start_cells
    step = 0
    while rows.size:
        step += 1
        rows = np.repeat(rows, 4)
        cells = neighbours[cells].ravel()
        inside = cells < n_cells
        rows, cells = rows[inside], cells[inside]
        fresh = steps[rows, cells] < 0
        rows, cells = rows[fresh], cells[fresh]
        marks = -2 - np.arange(rows.size, dtype=np.int32)
        steps[rows, cells] = marks
        first = steps[rows, cells] == marks
        rows, cells = rows[first], cells[first]
        steps[rows, cells] = step
    return steps


def _components(cells: np.ndarray) -> np.ndarray:
    """Label edge-connected groups of the given (row, col) cells, in order of first cell."""
    index = {(int(r), int(c)): i for i, (r, c) in enumerate(cells)}
    label = np.full(len(cells), -1)
    current = 0
    for start in range(len(cells)):
        if label[start] >= 0:
            continue
        label[start] = current
        stack = [start]
        while stack:
            r, c = cells[stack.pop()]
            for dr, dc in STEPS:
                other = index.get((int(r) + dr, int(c) + dc))
                if other is not None and label[other] < 0:
                    label[other] = current
                    stack.append(other)
        current += 1
    return label


@dataclass(frozen=True)
class FloorPlan:
    """A pick area of any shape and size, drawn as rows of cell codes:
    '.' aisle floor, '#' rack bay, 'X' wall or obstacle, 'D' dispatch.

    Slot s is level s % levels of rack bay s // levels; rack bays are numbered row by row.
    labels, when given, holds the site's own location code for every slot in that order.
    """

    rows: tuple[str, ...]
    cell_size: float = 1.0
    levels: int = 4
    name: str = "Floor plan"
    labels: tuple[str, ...] = ()

    def __post_init__(self) -> None:
        rows = tuple(str(row).rstrip("\n") for row in self.rows)
        object.__setattr__(self, "rows", rows)
        object.__setattr__(self, "labels", tuple(str(code).strip() for code in self.labels))
        problems = []
        if not rows or not any(rows):
            raise ValueError("the floor plan is empty")
        width = max(len(row) for row in rows)
        if any(len(row) != width for row in rows):
            problems.append("every row must have the same number of cells")
        unknown = sorted(set("".join(rows)) - set(CELL_CODES))
        if unknown:
            problems.append(
                f"unknown cell codes {''.join(unknown)!r}; use . floor, # rack, X wall, D dispatch"
            )
        if len(rows) > MAX_SIDE or width > MAX_SIDE:
            problems.append(f"the plan can be at most {MAX_SIDE} by {MAX_SIDE} cells")
        if not 1 <= int(self.levels) <= MAX_LEVELS:
            problems.append(f"levels must be between 1 and {MAX_LEVELS}")
        if not 0.2 <= float(self.cell_size) <= 10:
            problems.append("cell size must be between 0.2 and 10 metres")
        text = "".join(rows)
        if RACK not in text:
            problems.append("draw at least one rack cell")
        if DOCK not in text:
            problems.append("mark at least one dispatch cell")
        if self.labels:
            problems += self._label_problems(text.count(RACK) * int(self.levels))
        if problems:
            raise ValueError("; ".join(problems))

    def _label_problems(self, n_slots: int) -> list[str]:
        if len(self.labels) != n_slots:
            return [f"{len(self.labels):,} location codes for {n_slots:,} slots: give one per slot"]
        if not all(self.labels):
            return ["every slot needs a location code"]
        seen: set[str] = set()
        for code in self.labels:
            if code in seen:
                return [f"location code {code!r} is used twice"]
            seen.add(code)
        return []

    @property
    def height(self) -> int:
        return len(self.rows)

    @property
    def width(self) -> int:
        return len(self.rows[0])

    @cached_property
    def grid(self) -> np.ndarray:
        return np.array([list(row) for row in self.rows])

    @cached_property
    def rack_cells(self) -> np.ndarray:
        """(row, col) of every rack bay, row by row."""
        return np.argwhere(self.grid == RACK)

    @property
    def n_slots(self) -> int:
        return len(self.rack_cells) * self.levels

    @cached_property
    def network(self) -> Network:
        grid = self.grid
        walkable = (grid == FLOOR) | (grid == DOCK)
        ids = np.full(grid.shape, -1)
        ids[walkable] = np.arange(int(walkable.sum()))
        coords = np.argwhere(walkable)
        n_cells = len(coords)
        neighbours = np.full((n_cells, 4), n_cells)
        for k, (dr, dc) in enumerate(STEPS):
            r, c = coords[:, 0] + dr, coords[:, 1] + dc
            inside = (r >= 0) & (r < self.height) & (c >= 0) & (c < self.width)
            target = np.full(n_cells, -1)
            target[inside] = ids[r[inside], c[inside]]
            neighbours[:, k] = np.where(target >= 0, target, n_cells)
        docks = ids[grid == DOCK]
        dock_steps = _breadth_first(np.zeros(len(docks), dtype=int), docks, 1, neighbours)[0]

        racks = self.rack_cells
        best = np.full(len(racks), -1)
        best_steps = np.full(len(racks), np.iinfo(np.int32).max)
        for dr, dc in STEPS:
            r, c = racks[:, 0] + dr, racks[:, 1] + dc
            inside = (r >= 0) & (r < self.height) & (c >= 0) & (c < self.width)
            cell = np.full(len(racks), -1)
            cell[inside] = ids[r[inside], c[inside]]
            reach = np.where(cell >= 0, dock_steps[np.maximum(cell, 0)], -1)
            better = (reach >= 0) & (reach < best_steps)
            best[better] = cell[better]
            best_steps[better] = reach[better]
        stranded = np.nonzero(best < 0)[0]
        if len(stranded):
            r, c = racks[stranded[0]]
            raise ValueError(
                f"{len(stranded)} rack cells cannot be reached from dispatch "
                f"(first at row {r + 1}, column {c + 1}): leave an aisle beside every rack"
            )
        access_cells, access = np.unique(best, return_inverse=True)
        if len(access_cells) > MAX_ACCESS_CELLS:
            raise ValueError(
                f"{len(access_cells):,} aisle cells next to racks; the limit is "
                f"{MAX_ACCESS_CELLS:,}. Use larger cells or a smaller plan"
            )
        n_access = len(access_cells)
        between = np.zeros((n_access, n_access), dtype=np.uint16)
        batch = max(1, BFS_BATCH_CELLS // max(n_cells, 1))
        for first in range(0, n_access, batch):
            sources = access_cells[first : first + batch]
            rows = np.arange(len(sources))
            steps = _breadth_first(rows, sources, len(sources), neighbours)[:, access_cells]
            if (steps < 0).any():
                raise ValueError(
                    "some racks sit in an area cut off from the others: connect every aisle "
                    "so a picker can walk between all racks"
                )
            between[first : first + len(sources)] = steps
        return Network(
            access=access,
            access_cells=coords[access_cells],
            to_dock=dock_steps[access_cells] * float(self.cell_size),
            between_steps=between,
        )

    @cached_property
    def geometry(self) -> SlotGeometry:
        slots = np.arange(self.n_slots)
        bay = slots // self.levels
        level = slots % self.levels
        cells = self.rack_cells[bay]
        network = self.network
        cost = 2 * network.to_dock[network.access[bay]] + LEVEL_TIE_BREAK * level
        order = np.argsort(cost, kind="stable")
        rank = np.empty_like(order)
        rank[order] = np.arange(len(order))
        return SlotGeometry(
            aisle=_components(self.rack_cells)[bay],
            bay=bay,
            side=np.zeros(self.n_slots, dtype=int),
            level=level,
            x=(cells[:, 1] + 0.5) * self.cell_size,
            y=(cells[:, 0] + 0.5) * self.cell_size,
            cost=cost,
            order=order,
            rank=rank,
        )

    def label(self, slot: int) -> str:
        """The site's location code for the slot, or R07-C12-L2 (row, column and level, counted
        from 1) when the plan carries no codes."""
        if self.labels:
            return self.labels[slot]
        row, col = self.rack_cells[slot // self.levels]
        return f"R{row + 1:02d}-C{col + 1:02d}-L{slot % self.levels + 1}"

    def route_distances(self, slots: np.ndarray, order_starts: np.ndarray) -> np.ndarray:
        """Walking metres for many orders; order i picks slots[order_starts[i]:next start]."""
        n_orders = len(order_starts)
        if n_orders == 0:
            return np.zeros(0)
        network = self.network
        n_nodes = len(network.to_dock)
        lengths = np.diff(np.append(order_starts, len(slots))).astype(np.intp)
        order_of_pick = np.repeat(np.arange(n_orders), lengths)
        nodes = network.access[np.asarray(slots) // self.levels]
        keys = np.unique(order_of_pick.astype(np.int64) * n_nodes + nodes)
        key_order, key_node = keys // n_nodes, keys % n_nodes
        counts = np.bincount(key_order, minlength=n_orders)
        starts = np.concatenate(([0], np.cumsum(counts)[:-1]))
        metres = np.zeros(n_orders)
        low, high = 0, 1
        while low < counts.max():
            members = np.nonzero((counts > low) & (counts <= high))[0]
            if len(members):
                metres[members] = self._tours(
                    key_node, starts[members], counts[members], high, network
                )
            low, high = high, high * 2
        return metres

    def _tours(
        self,
        key_node: np.ndarray,
        starts: np.ndarray,
        counts: np.ndarray,
        width: int,
        network: Network,
    ) -> np.ndarray:
        columns = np.arange(width)
        valid = columns[None, :] < counts[:, None]
        picks = key_node[np.where(valid, starts[:, None] + columns[None, :], 0)]
        rows = np.arange(len(starts))
        opening = np.where(valid, network.to_dock[picks], np.inf)
        first = np.argmin(opening, axis=1)
        metres = opening[rows, first].copy()
        current = picks[rows, first]
        visited = ~valid
        visited[rows, first] = True
        for _ in range(width - 1):
            step = network.between_steps[current[:, None], picks] * float(self.cell_size)
            step[visited] = np.inf
            following = np.argmin(step, axis=1)
            gain = step[rows, following]
            live = np.isfinite(gain)
            if not live.any():
                break
            metres += np.where(live, gain, 0.0)
            current = np.where(live, picks[rows, following], current)
            visited[rows[live], following[live]] = True
        return metres + network.to_dock[current]

    def route_distance(self, slots: np.ndarray) -> float:
        """Walking metres for one order picking the given slots."""
        return float(self.route_distances(np.asarray(slots), np.array([0]))[0])

    def summary(self) -> dict:
        """Counts and distances that describe the plan."""
        network = self.network
        return {
            "rows": self.height,
            "columns": self.width,
            "rack_cells": int(len(self.rack_cells)),
            "slots": self.n_slots,
            "dispatch_cells": int((self.grid == DOCK).sum()),
            "nearest_rack_m": float(network.to_dock.min()),
            "farthest_rack_m": float(network.to_dock.max()),
        }

    def to_dict(self) -> dict:
        data = {
            "kind": KIND,
            "version": 1,
            "name": self.name,
            "cell_size": self.cell_size,
            "levels": self.levels,
            "rows": list(self.rows),
        }
        if self.labels:
            data["labels"] = list(self.labels)
        return data

    @classmethod
    def from_dict(cls, data: dict) -> "FloorPlan":
        return cls(
            rows=tuple(data["rows"]),
            cell_size=float(data.get("cell_size", 1.0)),
            levels=int(data.get("levels", 4)),
            name=str(data.get("name", "Floor plan")),
            labels=tuple(data.get("labels") or ()),
        )


Layout = Warehouse | FloorPlan


def layout_from_dict(data: dict) -> Layout:
    """A drawn floor plan when the settings carry one, otherwise the rectangular warehouse."""
    if data.get("kind") == KIND or "rows" in data:
        return FloorPlan.from_dict(data)
    return Warehouse(**{k: v for k, v in data.items() if k != "kind"})
