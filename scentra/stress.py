from dataclasses import replace

import numpy as np

from scentra.workload import Workload


def period_orders(workload: Workload) -> tuple[list[list[np.ndarray]], list[list[str]]]:
    """The test period as, per day, a list of orders (SKU arrays) and their ids."""
    orders, ids = [], []
    for day in workload.days:
        bounds = np.append(day.order_starts, len(day.route_skus))
        orders.append([day.route_skus[a:b] for a, b in zip(bounds[:-1], bounds[1:], strict=True)])
        ids.append(day.order_ids.tolist())
    return orders, ids


def with_period_orders(
    workload: Workload, orders: list[list[np.ndarray]], ids: list[list[str]], note: str
) -> Workload:
    """A copy of workload whose test period holds the given orders, flagged as synthetic."""
    skus, order_starts, order_ids, day_starts, day_order_starts = [], [], [], [0], [0]
    position = 0
    for day_orders, day_ids in zip(orders, ids, strict=True):
        for order, order_id in zip(day_orders, day_ids, strict=True):
            order_starts.append(position)
            order_ids.append(order_id)
            skus.append(order)
            position += len(order)
        day_starts.append(position)
        day_order_starts.append(len(order_starts))
    flat = np.concatenate(skus).astype(np.int32)
    meta = dict(workload.meta)
    meta["synthetic"] = "; ".join(filter(None, [meta.get("synthetic", ""), note]))
    return replace(
        workload,
        test_row_skus=flat,
        test_route_skus=flat.copy(),
        test_day_starts=np.array(day_starts, dtype=np.int64),
        test_order_starts=np.array(order_starts, dtype=np.int64),
        test_day_order_starts=np.array(day_order_starts, dtype=np.int64),
        test_order_ids=np.array(order_ids, dtype=str),
        meta=meta,
    )


def add_extra_orders(workload: Workload, fraction: float, seed: int = 0) -> Workload:
    """Each day gets round(fraction x orders) extra orders, copies of that day's real orders
    drawn at random with a fixed seed."""
    rng = np.random.default_rng(seed)
    orders, ids = period_orders(workload)
    for day_orders, day_ids in zip(orders, ids, strict=True):
        extra = int(round(fraction * len(day_orders)))
        picks = rng.integers(0, len(day_orders), size=extra)
        for number, index in enumerate(picks):
            day_orders.append(day_orders[index])
            day_ids.append(f"SYN{number}-{day_ids[index]}")
    return with_period_orders(
        workload, orders, ids, f"+{fraction:.0%} orders re-sampled from real orders"
    )


def add_surge(
    workload: Workload, sku: int, start: str, picking_days: int, share: float, seed: int = 0
) -> Workload:
    """From the first picking day on or after start, add sku to a share of each day's orders."""
    rng = np.random.default_rng(seed)
    orders, ids = period_orders(workload)
    first = int(np.searchsorted(workload.test_dates, start))
    for day_orders in orders[first : first + picking_days]:
        chosen = rng.random(len(day_orders)) < share
        for index in np.nonzero(chosen)[0]:
            if sku not in day_orders[index]:
                day_orders[index] = np.append(day_orders[index], sku)
    code = workload.sku_codes[sku]
    return with_period_orders(
        workload,
        orders,
        ids,
        f"surge: product {code} added to {share:.0%} of orders for {picking_days} picking days",
    )


def pick_slow_mover(workload: Workload, seed: int = 0, low: int = 3, high: int = 10) -> int:
    """A product sold in the history period, but only a few times: a cold product."""
    counts = workload.history_counts
    pool = np.nonzero((counts >= low) & (counts <= high))[0]
    return int(np.random.default_rng(seed).choice(pool))
