import re
from dataclasses import dataclass, field
from datetime import date, timedelta
from functools import cached_property
from pathlib import Path
from typing import TYPE_CHECKING

import numpy as np

from scentra import config

if TYPE_CHECKING:
    import pandas as pd


@dataclass(frozen=True)
class PickDay:
    """One picking day of the test period, with orders sorted by order id."""

    date: str
    row_skus: np.ndarray
    route_skus: np.ndarray
    order_starts: np.ndarray
    order_ids: np.ndarray
    counts: np.ndarray

    @property
    def month_key(self) -> str:
        return self.date[:7]

    @property
    def n_orders(self) -> int:
        return len(self.order_starts)

    def order_skus(self, index: int) -> np.ndarray:
        end = self.order_starts[index + 1] if index + 1 < self.n_orders else len(self.route_skus)
        return self.route_skus[self.order_starts[index] : end]


@dataclass(frozen=True, eq=False)
class Workload:
    """Order history in flat numpy arrays: a history period that sets the starting layout and
    trails, and a test period that is replayed day by day."""

    sku_codes: np.ndarray
    sku_names: np.ndarray
    history_dates: np.ndarray
    history_skus: np.ndarray
    history_day_starts: np.ndarray
    test_dates: np.ndarray
    test_row_skus: np.ndarray
    test_route_skus: np.ndarray
    test_day_starts: np.ndarray
    test_order_starts: np.ndarray
    test_day_order_starts: np.ndarray
    test_order_ids: np.ndarray
    first_seen: np.ndarray
    quarterly_after: str
    meta: dict = field(default_factory=dict)

    @property
    def n_skus(self) -> int:
        return len(self.sku_codes)

    @cached_property
    def history_counts(self) -> np.ndarray:
        return np.bincount(self.history_skus, minlength=self.n_skus).astype(float)

    @cached_property
    def history_daily_counts(self) -> list[np.ndarray]:
        bounds = self.history_day_starts
        return [
            np.bincount(self.history_skus[bounds[i] : bounds[i + 1]], minlength=self.n_skus)
            for i in range(len(bounds) - 1)
        ]

    @cached_property
    def days(self) -> list[PickDay]:
        result = []
        for i, day in enumerate(self.test_dates.tolist()):
            start, end = self.test_day_starts[i], self.test_day_starts[i + 1]
            order_lo, order_hi = self.test_day_order_starts[i], self.test_day_order_starts[i + 1]
            row_skus = self.test_row_skus[start:end]
            result.append(
                PickDay(
                    date=day,
                    row_skus=row_skus,
                    route_skus=self.test_route_skus[start:end],
                    order_starts=self.test_order_starts[order_lo:order_hi] - start,
                    order_ids=self.test_order_ids[order_lo:order_hi],
                    counts=np.bincount(row_skus, minlength=self.n_skus),
                )
            )
        return result

    @cached_property
    def month_counts(self) -> dict[str, np.ndarray]:
        totals: dict[str, np.ndarray] = {}
        for day in self.days:
            month = day.month_key
            totals[month] = totals.get(month, 0) + day.counts
        return totals

    def reserve_fraction(self, n_slots: int) -> float:
        """Share of slots left free at the start: 1 - |history SKUs| / slots, at least 0."""
        return max(0.0, 1 - len(self.first_seen) / n_slots)

    def save(self, path: Path) -> None:
        """Write the workload as a compressed .npz readable with numpy alone."""
        arrays = {
            name: getattr(self, name)
            for name in (
                "sku_codes",
                "sku_names",
                "history_dates",
                "history_skus",
                "history_day_starts",
                "test_dates",
                "test_row_skus",
                "test_route_skus",
                "test_day_starts",
                "test_order_starts",
                "test_day_order_starts",
                "test_order_ids",
                "first_seen",
            )
        }
        arrays["quarterly_after"] = np.array(self.quarterly_after)
        arrays["meta_keys"] = np.array(list(self.meta.keys()), dtype=str)
        arrays["meta_values"] = np.array([str(v) for v in self.meta.values()], dtype=str)
        path.parent.mkdir(parents=True, exist_ok=True)
        np.savez_compressed(path, **arrays)

    @classmethod
    def load(cls, path: Path) -> "Workload":
        """Read a workload written by save()."""
        with np.load(path, allow_pickle=False) as bundle:
            values = {name: bundle[name] for name in bundle.files}
        meta = dict(
            zip(values.pop("meta_keys").tolist(), values.pop("meta_values").tolist(), strict=True)
        )
        quarterly_after = str(values.pop("quarterly_after"))
        return cls(**values, quarterly_after=quarterly_after, meta=meta)


def tidy_name(name: str) -> str:
    """Title-case a product description without capitalising after apostrophes."""
    words = " ".join(name.split()).title()
    return re.sub(r"'([A-Z])", lambda m: "'" + m.group(1).lower(), words)


def first_appearance(skus: np.ndarray) -> np.ndarray:
    """Distinct values in order of first appearance."""
    _, first_index = np.unique(skus, return_index=True)
    return skus[np.sort(first_index)]


def days_after(iso_date: str, days: int) -> str:
    return (date.fromisoformat(iso_date) + timedelta(days=days)).isoformat()


def build_workload(
    lines: "pd.DataFrame", split_date: str = config.YEAR1_END, test_end: str | None = None
) -> Workload:
    """Index SKUs, split lines at split_date (history before, test on or after) and group
    test lines into orders. Needs columns Invoice, StockCode and day; Description is optional."""
    import pandas as pd

    codes = np.array(sorted(lines["StockCode"].astype(str).unique()), dtype=str)
    sku = np.searchsorted(codes, lines["StockCode"].astype(str).to_numpy(dtype=str))
    day = pd.to_datetime(lines["day"]).dt.strftime("%Y-%m-%d").to_numpy(dtype=str)
    invoice = lines["Invoice"].astype(str).to_numpy(dtype=str)
    names = np.full(len(codes), "", dtype=object)
    if "Description" in lines.columns:
        described = pd.DataFrame({"sku": sku, "name": lines["Description"]}).dropna()
        first_names = described.drop_duplicates("sku")
        names[first_names["sku"].to_numpy()] = [
            tidy_name(name) for name in first_names["name"].astype(str)
        ]

    in_history = day < split_date
    in_test = ~in_history if test_end is None else (~in_history) & (day < test_end)
    history_order = np.argsort(day[in_history], kind="stable")
    history_skus = sku[in_history][history_order]
    history_days = day[in_history][history_order]
    history_dates, history_first = np.unique(history_days, return_index=True)

    test_skus = sku[in_test]
    test_days = day[in_test]
    test_invoices = invoice[in_test]
    by_day = np.argsort(test_days, kind="stable")
    test_skus, test_days, test_invoices = (
        test_skus[by_day],
        test_days[by_day],
        test_invoices[by_day],
    )
    test_dates, day_first = np.unique(test_days, return_index=True)
    day_starts = np.append(day_first, len(test_skus))

    route_skus = np.empty_like(test_skus)
    order_starts: list[np.ndarray] = []
    order_ids: list[np.ndarray] = []
    day_order_starts = [0]
    for i in range(len(test_dates)):
        start, end = day_starts[i], day_starts[i + 1]
        day_invoices = test_invoices[start:end]
        by_invoice = np.argsort(day_invoices, kind="stable")
        sorted_invoices = day_invoices[by_invoice]
        route_skus[start:end] = test_skus[start:end][by_invoice]
        local_starts = np.flatnonzero(np.r_[True, sorted_invoices[1:] != sorted_invoices[:-1]])
        order_starts.append(local_starts + start)
        order_ids.append(sorted_invoices[local_starts])
        day_order_starts.append(day_order_starts[-1] + len(local_starts))

    split = test_dates[0] if len(test_dates) else split_date
    return Workload(
        sku_codes=codes,
        sku_names=names.astype(str),
        history_dates=history_dates.astype(str),
        history_skus=history_skus.astype(np.int32),
        history_day_starts=np.append(history_first, len(history_skus)).astype(np.int64),
        test_dates=test_dates.astype(str),
        test_row_skus=test_skus.astype(np.int32),
        test_route_skus=route_skus.astype(np.int32),
        test_day_starts=day_starts.astype(np.int64),
        test_order_starts=(np.concatenate(order_starts) if order_starts else np.zeros(0)).astype(
            np.int64
        ),
        test_day_order_starts=np.array(day_order_starts, dtype=np.int64),
        test_order_ids=(np.concatenate(order_ids) if order_ids else np.zeros(0)).astype(str),
        first_seen=first_appearance(sku[in_history]).astype(np.int32),
        quarterly_after=days_after(str(split), config.QUARTERLY_GRACE_DAYS),
        meta={"split_date": split_date},
    )
