import numpy as np

from scentra.stress import add_extra_orders, add_surge, period_orders, pick_slow_mover
from scentra.workload import build_workload


def test_extra_orders_copy_real_baskets(small_lines):
    workload = build_workload(small_lines, "2024-03-01")
    busier = add_extra_orders(workload, 0.3, seed=0)
    for day, more in zip(workload.days, busier.days, strict=True):
        assert more.n_orders == day.n_orders + round(0.3 * day.n_orders)
    original, _ = period_orders(workload)
    baskets = {tuple(sorted(o)) for day in original for o in day}
    extra, ids = period_orders(busier)
    for day_orders, day_ids in zip(extra, ids, strict=True):
        for order, order_id in zip(day_orders, day_ids, strict=True):
            if order_id.startswith("SYN"):
                assert tuple(sorted(order)) in baskets
    assert "orders" in busier.meta["synthetic"]


def test_surge_adds_the_product_only_inside_its_window(small_lines):
    workload = build_workload(small_lines, "2024-03-01")
    sku = pick_slow_mover(workload, seed=0)
    surged = add_surge(workload, sku, "2024-03-10", picking_days=5, share=0.5, seed=1)
    first = int(np.searchsorted(workload.test_dates, "2024-03-10"))
    for index, (day, after) in enumerate(zip(workload.days, surged.days, strict=True)):
        added = (after.row_skus == sku).sum() - (day.row_skus == sku).sum()
        if first <= index < first + 5:
            assert added > 0
        else:
            assert added == 0
    assert 3 <= workload.history_counts[sku] <= 10
