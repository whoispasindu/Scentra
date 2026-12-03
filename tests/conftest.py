import numpy as np
import pandas as pd
import pytest


def synthetic_lines(
    seed: int = 0, n_days: int = 120, n_skus: int = 300, orders_per_day: int = 25
) -> pd.DataFrame:
    """Labelled synthetic order lines whose popular products drift over time."""
    rng = np.random.default_rng(seed)
    start = pd.Timestamp("2024-01-01")
    rows = []
    order_number = 1000
    for day_index in range(n_days):
        day = start + pd.Timedelta(days=day_index)
        centre = (day_index / n_days) * n_skus
        weights = np.exp(-np.abs(np.arange(n_skus) - centre) / (n_skus / 8)) + 0.02
        weights /= weights.sum()
        for _ in range(orders_per_day):
            size = int(rng.integers(1, 12))
            skus = rng.choice(n_skus, size=size, replace=False, p=weights)
            for sku in skus:
                rows.append((str(order_number), f"P{sku:04d}", day + pd.Timedelta(hours=9)))
            order_number += 1
    lines = pd.DataFrame(rows, columns=["Invoice", "StockCode", "InvoiceDate"])
    lines["day"] = lines["InvoiceDate"].dt.normalize()
    return lines


@pytest.fixture(scope="session")
def small_lines() -> pd.DataFrame:
    return synthetic_lines()
