"""A saved warehouse: its real daily sales, the moves it confirmed, and tonight's plan from them.

A profile stores only inputs (sales lines per upload, a locations file, and a log of what was
actually moved), so the layout, the trails and every night's plan are rebuilt the same way
each time. A suggested move changes the layout only once it is confirmed as done.
"""

import csv
import io
from dataclasses import dataclass, field

import numpy as np

from scentra import config
from scentra.constraints import assign
from scentra.floorplan import Layout
from scentra.layout import occupancy
from scentra.locations import normal_code, read_locations
from scentra.pheromone import update_trail
from scentra.planner import Move, heal
from scentra.policies import rank_by_count
from scentra.routing import route_distances

SALES_COLUMNS = ("order", "sku", "date", "name")
DAY_EVENTS = ("manual", "resync")
NIGHT_EVENTS = ("done", "skipped")
EVENT_KINDS = DAY_EVENTS + NIGHT_EVENTS
LAYOUT_COLUMNS = ("code", "name", "location", "fixed")
UNPLACED_SHOWN = 200


def write_sales(orders, skus, dates, names=None) -> str:
    """Sales lines as the profile stores them: order, product code, ISO date, and the product
    name on the first line of each product only."""
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\n")
    writer.writerow(SALES_COLUMNS)
    named: set[str] = set()
    blank = [""] * len(orders)
    for order, sku, day, name in zip(
        orders, skus, dates, names if names is not None else blank, strict=True
    ):
        writer.writerow([order, sku, day, "" if sku in named else name])
        if name:
            named.add(sku)
    return buffer.getvalue()


@dataclass
class Sales:
    """Every saved sales line, with products numbered in code order."""

    codes: np.ndarray
    names: np.ndarray
    dates: np.ndarray
    line_sku: np.ndarray
    line_day: np.ndarray
    line_order: np.ndarray
    line_upload: np.ndarray

    @property
    def n_days(self) -> int:
        return len(self.dates)


def read_sales(uploads: list[tuple[str, list[str] | None]], extra_codes: set[str]) -> Sales:
    """Read stored uploads, keeping from each only the days it is listed for."""
    orders: list[str] = []
    skus: list[str] = []
    days: list[str] = []
    upload_of: list[int] = []
    names: dict[str, str] = {}
    for upload, (text, keep) in enumerate(uploads):
        wanted = set(keep) if keep is not None else None
        reader = csv.reader(io.StringIO(text))
        next(reader, None)
        for row in reader:
            if len(row) < 3 or (wanted is not None and row[2] not in wanted):
                continue
            code = normal_code(row[1])
            orders.append(f"{row[2]}|{row[0]}")
            skus.append(code)
            days.append(row[2])
            upload_of.append(upload)
            if len(row) > 3 and row[3] and code not in names:
                names[code] = row[3]
    codes = np.array(sorted(set(skus) | extra_codes), dtype=str)
    dates, line_day = np.unique(np.array(days, dtype=str), return_inverse=True)
    _, line_order = np.unique(np.array(orders, dtype=str), return_inverse=True)
    sku_index = np.searchsorted(codes, np.array(skus, dtype=str)) if skus else np.zeros(0, int)
    return Sales(
        codes=codes,
        names=np.array([names.get(c, "") for c in codes], dtype=str),
        dates=dates.astype(str),
        line_sku=sku_index.astype(np.int64),
        line_day=line_day.astype(np.int64),
        line_order=line_order.astype(np.int64),
        line_upload=np.array(upload_of, dtype=np.int64),
    )


@dataclass
class ProfileSpec:
    """Everything a profile stores, ready to replay."""

    warehouse: Layout
    params: config.PlannerParams
    uploads: list[tuple[str, list[str] | None]]
    locations: str | None = None
    events: list[dict] = field(default_factory=list)
    minutes_per_move: float = config.MINUTES_PER_MOVE


@dataclass
class Night:
    night: str
    moves: list[Move]
    done: int = 0
    skipped: int = 0
    extra: int = 0


@dataclass
class ProfileState:
    sales: Sales
    warehouse: Layout
    slot_of: np.ndarray
    fixed: np.ndarray
    trail: np.ndarray
    picks: np.ndarray
    nights: list[Night]
    tonight: Night | None
    statuses: dict[str, str]
    walk_actual: list[float]
    walk_unchanged: list[float]
    day_orders: list[int]
    assumed_start: bool
    warnings: list[str]
    minutes_per_move: float
    done_moves: int
    manual_moves: int

    def label(self, slot: int) -> str:
        return self.warehouse.label(int(slot)) if slot >= 0 else ""

    def move_rows(self) -> list[dict]:
        if self.tonight is None:
            return []
        codes, names = self.sales.codes, self.sales.names
        rows = []
        for number, move in enumerate(self.tonight.moves, start=1):
            partner = move.partner
            rows.append(
                {
                    "order": number,
                    "sku": str(codes[move.sku]),
                    "product": str(names[move.sku]),
                    "trail": round(float(self.trail[move.sku]), 1),
                    "from_location": self.label(move.from_slot),
                    "to_location": self.label(move.to_slot),
                    "partner_sku": str(codes[partner]) if partner >= 0 else "",
                    "partner_product": str(names[partner]) if partner >= 0 else "",
                    "moves": move.cost,
                    "status": self.statuses.get(str(codes[move.sku]), "open"),
                }
            )
        return rows

    def missing(self) -> np.ndarray:
        missing = np.nonzero((self.slot_of < 0) & (self.picks > 0))[0]
        return missing[np.argsort(-self.trail[missing], kind="stable")]

    def unplaced(self, limit: int | None = None) -> list[dict]:
        missing = self.missing()[:limit]
        suggestions = suggest_slots(self.slot_of, self.trail, missing, self.warehouse, self.fixed)
        return [
            {
                "sku": str(self.sales.codes[sku]),
                "product": str(self.sales.names[sku]),
                "picks": int(self.picks[sku]),
                "trail": round(float(self.trail[sku]), 1),
                "suggested": self.label(suggestions.get(int(sku), -1)),
            }
            for sku in missing
        ]

    def layout_csv(self) -> str:
        buffer = io.StringIO()
        writer = csv.writer(buffer, lineterminator="\n")
        writer.writerow(LAYOUT_COLUMNS)
        for slot, sku in enumerate(occupancy(self.slot_of, self.warehouse.n_slots)):
            if sku >= 0:
                writer.writerow(
                    [
                        self.sales.codes[sku],
                        self.sales.names[sku],
                        self.label(slot),
                        "yes" if self.fixed[sku] else "",
                    ]
                )
        return buffer.getvalue()

    def to_dict(self) -> dict:
        actual = float(np.sum(self.walk_actual))
        unchanged = float(np.sum(self.walk_unchanged))
        orders = int(np.sum(self.day_orders))
        walk_hours = (unchanged - actual) / config.WALKING_SPEED_MPS / 3600
        move_hours = self.done_moves * self.minutes_per_move / 60
        tonight = self.tonight
        return {
            "days": self.sales.n_days,
            "first_day": str(self.sales.dates[0]) if self.sales.n_days else None,
            "last_day": str(self.sales.dates[-1]) if self.sales.n_days else None,
            "lines": int(len(self.sales.line_sku)),
            "orders": orders,
            "products": int((self.picks > 0).sum()),
            "placed": int((self.slot_of >= 0).sum()),
            "fixed": int(self.fixed.sum()),
            "slots": int(self.warehouse.n_slots),
            "assumed_start": self.assumed_start,
            "tonight": None
            if tonight is None
            else {"night": tonight.night, "moves": self.move_rows()},
            "nights": [
                {
                    "night": n.night,
                    "suggested": len(n.moves),
                    "done": n.done,
                    "skipped": n.skipped,
                    "extra": n.extra,
                }
                for n in self.nights
            ],
            "unplaced": self.unplaced(UNPLACED_SHOWN),
            "unplaced_count": int(len(self.missing())),
            "walk": [
                {
                    "date": str(d),
                    "orders": int(o),
                    "actual": round(a / o, 1) if o else None,
                    "unchanged": round(u / o, 1) if o else None,
                }
                for d, o, a, u in zip(
                    self.sales.dates,
                    self.day_orders,
                    self.walk_actual,
                    self.walk_unchanged,
                    strict=True,
                )
            ],
            "totals": {
                "done_moves": self.done_moves,
                "manual_moves": self.manual_moves,
                "walk_actual": round(actual / orders, 1) if orders else None,
                "walk_unchanged": round(unchanged / orders, 1) if orders else None,
                "saved_pct": round(100 * (1 - actual / unchanged), 2) if unchanged else 0.0,
                "walk_hours_saved": round(walk_hours, 1),
                "move_hours": round(move_hours, 1),
                "net_hours": round(walk_hours - move_hours, 1),
            },
            "warnings": self.warnings,
        }


def suggest_slots(
    slot_of: np.ndarray, trail: np.ndarray, skus: np.ndarray, warehouse: Layout, fixed: np.ndarray
) -> dict[int, int]:
    """A free slot for each unplaced product, as good as its trail ranks among placed ones."""
    occupant = occupancy(slot_of, warehouse.n_slots)
    free = warehouse.geometry.order[occupant[warehouse.geometry.order] < 0]
    quality = warehouse.geometry.rank[free].astype(float)
    placed_trails = np.sort(trail[(slot_of >= 0) & ~fixed])[::-1]
    result: dict[int, int] = {}
    for sku in skus:
        if not np.isfinite(quality).any():
            break
        rank = int(np.searchsorted(-placed_trails, -trail[sku]))
        pick = int(np.argmin(np.abs(quality - rank)))
        result[int(sku)] = int(free[pick])
        quality[pick] = np.inf
    return result


def place(slot_of: np.ndarray, occupant: np.ndarray, sku: int, target: int) -> None:
    """Put sku in target; whoever was there takes sku's old slot (or is unplaced)."""
    current = int(slot_of[sku])
    resident = int(occupant[target])
    if resident == sku:
        return
    slot_of[sku] = target
    occupant[target] = sku
    if resident >= 0:
        slot_of[resident] = current
        if current >= 0:
            occupant[current] = resident
    elif current >= 0:
        occupant[current] = -1


def _event_codes(events: list[dict]) -> set[str]:
    return {normal_code(str(e["sku"])) for e in events if e.get("sku")}


def _start(
    spec: ProfileSpec, sales: Sales, labels: list[str], warnings: list[str]
) -> tuple[np.ndarray, np.ndarray, bool]:
    n_slots = spec.warehouse.n_slots
    if spec.locations:
        found = read_locations(spec.locations, labels)
        if found.problem_count:
            warnings.append(f"{found.problem_count:,} lines of the locations file were skipped.")
        layout = found.spec.build(sales.codes, n_slots)
        return layout.slot_of, layout.fixed, False
    first = sales.line_sku[sales.line_upload == 0]
    seen = np.unique(first)
    counts = np.bincount(first, minlength=len(sales.codes)).astype(float)
    reserve = max(0.0, 1 - len(seen) / n_slots)
    slot_of = assign(rank_by_count(seen, counts), len(sales.codes), reserve, spec.warehouse, None)
    warnings.append(
        "No locations file: the products of the first upload are assumed to sit in an ABC "
        "layout (busiest nearest dispatch). Add your real locations for real results."
    )
    return slot_of, np.zeros(len(sales.codes), dtype=bool), True


def replay(spec: ProfileSpec) -> ProfileState:
    """Rebuild the layout, trails and plans from a profile's saved inputs, day by day."""
    warehouse = spec.warehouse
    labels = [warehouse.label(s) for s in range(warehouse.n_slots)]
    slot_by_label = {name.strip().upper(): slot for slot, name in enumerate(labels)}
    location_codes: set[str] = set()
    for text in [spec.locations] + [
        e.get("text") for e in spec.events if e.get("kind") == "resync"
    ]:
        if text:
            location_codes |= {c for c, _ in read_locations(text, labels).spec.slots}
    sales = read_sales(spec.uploads, location_codes | _event_codes(spec.events))
    n_skus = len(sales.codes)
    if n_skus > warehouse.n_slots:
        raise ValueError(
            f"{n_skus:,} products but only {warehouse.n_slots:,} slots: enlarge the warehouse"
        )
    warnings: list[str] = []
    slot_of, fixed, assumed = _start(spec, sales, labels, warnings)
    unchanged = slot_of.copy()
    events = sorted(
        (
            {**e, "night": str(e.get("night", ""))}
            for e in spec.events
            if e.get("kind") in EVENT_KINDS
        ),
        key=lambda e: (e["night"], str(e.get("at", ""))),
    )
    resyncs = [e["night"] for e in events if e["kind"] == "resync"]
    if assumed and resyncs:
        warnings[0] = (
            f"Until the locations file of {resyncs[0]}, the products of the first upload are "
            "assumed to sit in an ABC layout (busiest nearest dispatch); walking before then is "
            "modelled on that assumption."
        )
    sku_index = {str(code): i for i, code in enumerate(sales.codes)}

    def resolve(event: dict) -> tuple[int, int] | None:
        sku = sku_index.get(normal_code(str(event.get("sku", ""))))
        target = slot_by_label.get(str(event.get("to", "")).strip().upper())
        if sku is None or target is None:
            warnings.append(
                f"Skipped a {event['kind']} change on {event.get('night')}: unknown product "
                f"{event.get('sku')!r} or location {event.get('to')!r}."
            )
            return None
        return sku, target

    trail = np.zeros(n_skus)
    picks = np.bincount(sales.line_sku, minlength=n_skus)
    nights: list[Night] = []
    statuses: dict[str, str] = {}
    walk_actual: list[float] = []
    walk_unchanged: list[float] = []
    day_orders: list[int] = []
    tally = {"done": 0, "manual": 0}
    order_of_lines = np.lexsort((sales.line_order, sales.line_day))
    day_bounds = np.searchsorted(sales.line_day[order_of_lines], np.arange(sales.n_days + 1))

    def apply(event: dict, night: Night | None = None) -> None:
        nonlocal slot_of, fixed, unchanged
        if event["kind"] == "resync":
            layout = read_locations(event.get("text", ""), labels).spec.build(
                sales.codes, warehouse.n_slots
            )
            slot_of, fixed = layout.slot_of, layout.fixed
            unchanged = slot_of.copy()
            return
        found = resolve(event)
        if found is None:
            return
        sku, target = found
        if night is not None:
            statuses[str(sales.codes[sku])] = event["kind"]
            if sku not in {m.sku for m in night.moves}:
                night.extra += 1
            if event["kind"] == "skipped":
                night.skipped += 1
            else:
                night.done += 1
        if event["kind"] == "skipped":
            return
        occupant = occupancy(slot_of, warehouse.n_slots)
        if event["kind"] == "done":
            tally["done"] += 1 if occupant[target] < 0 else 2
            place(slot_of, occupant, sku, target)
            return
        tally["manual"] += 1
        place(slot_of, occupant, sku, target)
        place(unchanged, occupancy(unchanged, warehouse.n_slots), sku, target)

    def walk(layout: np.ndarray, rows: np.ndarray) -> tuple[float, int]:
        slots = layout[sales.line_sku[rows]]
        keep = slots >= 0
        orders = sales.line_order[rows][keep]
        if not len(orders):
            return 0.0, 0
        starts = np.flatnonzero(np.r_[True, orders[1:] != orders[:-1]])
        return float(route_distances(slots[keep], starts, warehouse).sum()), len(starts)

    cursor = 0
    tonight: Night | None = None
    for day_index, date in enumerate(sales.dates.tolist()):
        while cursor < len(events) and events[cursor]["night"] < date:
            apply(events[cursor])
            cursor += 1
        rows = order_of_lines[day_bounds[day_index] : day_bounds[day_index + 1]]
        metres, orders = walk(slot_of, rows)
        walk_actual.append(metres)
        walk_unchanged.append(walk(unchanged, rows)[0])
        day_orders.append(orders)
        trail = update_trail(
            trail, spec.params.rho, np.bincount(sales.line_sku[rows], minlength=n_skus)
        )
        today = []
        while cursor < len(events) and events[cursor]["night"] == date:
            today.append(events[cursor])
            cursor += 1
        for event in today:
            if event["kind"] in DAY_EVENTS:
                apply(event)
        plan = heal(
            slot_of.copy(),
            trail,
            spec.params.budget,
            spec.params.theta,
            warehouse,
            None,
            spec.params.retarget,
            _locked(slot_of, fixed, warehouse.n_slots),
        )
        tonight = Night(date, plan)
        statuses = {}
        for event in today:
            if event["kind"] in NIGHT_EVENTS:
                apply(event, tonight)
        nights.append(tonight)
    for event in events[cursor:]:
        apply(event)

    return ProfileState(
        sales=sales,
        warehouse=warehouse,
        slot_of=slot_of,
        fixed=fixed,
        trail=trail,
        picks=picks,
        nights=nights,
        tonight=tonight,
        statuses=statuses,
        walk_actual=walk_actual,
        walk_unchanged=walk_unchanged,
        day_orders=day_orders,
        assumed_start=assumed,
        warnings=warnings,
        minutes_per_move=spec.minutes_per_move,
        done_moves=tally["done"],
        manual_moves=tally["manual"],
    )


def _locked(slot_of: np.ndarray, fixed: np.ndarray, n_slots: int) -> np.ndarray:
    mask = np.zeros(n_slots, dtype=bool)
    placed = fixed & (slot_of >= 0)
    mask[slot_of[placed]] = True
    return mask
