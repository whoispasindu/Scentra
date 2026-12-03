"""Where products sit today, read from the site's locations file, and which must never move."""

import csv
import io
import re
from dataclasses import dataclass, field

import numpy as np

FIXED_WORDS = {"yes", "y", "true", "1", "x", "fixed", "locked", "lock", "keep", "pinned", "stay"}
MAX_PROBLEMS = 50
LOCATION_HEADER = re.compile(r"location|^loc\b|slot|bin|rack|place|position|address")
CODE_HEADER = re.compile(r"code|sku|item|article|product id|part|^id$")
NAME_HEADER = re.compile(r"name|description|title|product")
NAME_WORDS = re.compile(r"name|description|title")
FIXED_HEADER = re.compile(r"fix|lock|pin|keep|stay|must")


def normal_code(value: str) -> str:
    return value.strip().upper()


@dataclass(frozen=True)
class StartSpec:
    """Product code to slot for every listed product, and the codes that must never move."""

    slots: tuple[tuple[str, int], ...]
    fixed: frozenset[str] = frozenset()
    source: str = "locations file"

    def build(self, sku_codes: np.ndarray, n_slots: int) -> "StartLayout":
        index = {normal_code(str(code)): i for i, code in enumerate(sku_codes)}
        slot_of = np.full(len(sku_codes), -1)
        fixed = np.zeros(len(sku_codes), dtype=bool)
        held = np.zeros(n_slots, dtype=bool)
        taken = np.zeros(n_slots, dtype=bool)
        for code, slot in self.slots:
            if not 0 <= slot < n_slots:
                raise ValueError(f"slot {slot} for {code} is outside the warehouse")
            if taken[slot]:
                raise ValueError(f"two products are listed in slot {slot}")
            taken[slot] = True
            sku = index.get(normal_code(code))
            if sku is None:
                held[slot] = True
                continue
            if slot_of[sku] >= 0:
                raise ValueError(f"product {code} is listed twice")
            slot_of[sku] = slot
            fixed[sku] = normal_code(code) in self.fixed
        if len(sku_codes) + int(held.sum()) > n_slots:
            raise ValueError(
                f"{len(sku_codes):,} products plus {int(held.sum()):,} slots held by listed "
                f"products that never appear in the orders need more than {n_slots:,} slots"
            )
        return StartLayout(slot_of, fixed, held)


@dataclass
class StartLayout:
    """A StartSpec matched to one workload's product numbers."""

    slot_of: np.ndarray
    fixed: np.ndarray
    held: np.ndarray

    @property
    def pinned(self) -> np.ndarray:
        """Slot of each fixed product, -1 for every other product."""
        return np.where(self.fixed, self.slot_of, -1)

    @property
    def locked(self) -> np.ndarray:
        """Slots no policy may give to another product: fixed products' slots and held slots."""
        mask = self.held.copy()
        mask[self.slot_of[self.fixed]] = True
        return mask

    def summary(self, history_skus: np.ndarray) -> dict:
        in_history = np.zeros(len(self.slot_of), dtype=bool)
        in_history[history_skus] = True
        return {
            "listed_in_orders": int((self.slot_of >= 0).sum()),
            "fixed": int(self.fixed.sum()),
            "not_in_orders": int(self.held.sum()),
            "unlisted": int((in_history & (self.slot_of < 0)).sum()),
        }


@dataclass
class LocationsFile:
    """A parsed locations file: the start layout plus what was skipped and why."""

    spec: StartSpec
    lines: int
    problems: list[str] = field(default_factory=list)
    problem_count: int = 0
    columns: dict[str, str | None] = field(default_factory=dict)

    def to_dict(self) -> dict:
        return {
            "lines": self.lines,
            "placed": len(self.spec.slots),
            "fixed": len(self.spec.fixed),
            "problems": self.problems,
            "problem_count": self.problem_count,
            "columns": self.columns,
        }


def _delimiter(first_line: str) -> str:
    return max([",", ";", "\t", "|"], key=first_line.count)


def _find(headers: list[str], key: str, pattern: re.Pattern, taken: set[int]) -> int | None:
    for i, header in enumerate(headers):
        if i in taken or not pattern.search(header):
            continue
        if key == "code" and NAME_WORDS.search(header):
            continue
        return i
    return None


def _columns(first: list[str]) -> tuple[dict[str, int | None], bool]:
    headers = [h.strip().lower() for h in first]
    taken: set[int] = set()
    found: dict[str, int | None] = {}
    for key, pattern in (
        ("location", LOCATION_HEADER),
        ("fixed", FIXED_HEADER),
        ("code", CODE_HEADER),
        ("name", NAME_HEADER),
    ):
        found[key] = _find(headers, key, pattern, taken)
        if found[key] is not None:
            taken.add(found[key])
    if found["location"] is not None and found["code"] is not None:
        return found, True
    width = len(first)
    if width >= 3:
        return {"code": 0, "name": 1, "location": 2, "fixed": 3 if width > 3 else None}, False
    return {"code": 0, "name": None, "location": 1, "fixed": None}, False


def read_locations(text: str, labels: list[str]) -> LocationsFile:
    """Parse a locations file against the warehouse's slot names (matched ignoring case)."""
    text = text.lstrip("﻿")
    rows = [
        r
        for r in csv.reader(io.StringIO(text), delimiter=_delimiter(text.split("\n", 1)[0]))
        if any(c.strip() for c in r)
    ]
    if not rows:
        raise ValueError("the locations file is empty")
    at, has_header = _columns(rows[0])
    body = rows[1:] if has_header else rows
    first_line = 2 if has_header else 1
    slot_by_name = {name.strip().upper(): slot for slot, name in enumerate(labels)}
    slots: list[tuple[str, int]] = []
    fixed: set[str] = set()
    slot_line: dict[int, int] = {}
    code_line: dict[str, int] = {}
    problems: list[str] = []

    def cell(row: list[str], key: str) -> str:
        i = at.get(key)
        return row[i].strip() if i is not None and i < len(row) else ""

    for number, row in enumerate(body, start=first_line):
        code = normal_code(cell(row, "code"))
        place = cell(row, "location")
        problem = None
        slot = slot_by_name.get(place.upper())
        if not code:
            problem = "no product code"
        elif not place:
            problem = f"no location for {code}"
        elif slot is None:
            problem = f"'{place}' is not a slot name in this warehouse"
        elif slot in slot_line:
            problem = f"{place} already holds the product on line {slot_line[slot]}"
        elif code in code_line:
            problem = f"{code} is already placed on line {code_line[code]}"
        if problem:
            problems.append(f"Line {number}: {problem}.")
            continue
        slot_line[slot] = number
        code_line[code] = number
        slots.append((code, slot))
        if cell(row, "fixed").lower() in FIXED_WORDS:
            fixed.add(code)
    headers = rows[0] if has_header else []
    return LocationsFile(
        spec=StartSpec(tuple(slots), frozenset(fixed)),
        lines=len(body),
        problems=problems[:MAX_PROBLEMS],
        problem_count=len(problems),
        columns={
            key: (headers[i] if has_header and i is not None else None) for key, i in at.items()
        },
    )
