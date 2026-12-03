import numpy as np
import pytest

from scentra import config, policies
from scentra.layout import Warehouse
from scentra.twin import Twin, simulate
from scentra.workload import build_workload

SMALL = Warehouse(aisles=8, bays=10, levels=3, sides=2)


@pytest.fixture(scope="module")
def workload(small_lines):
    return build_workload(small_lines, "2024-03-01")


@pytest.mark.parametrize("policy", policies.POLICIES)
def test_every_policy_runs_on_a_custom_warehouse(workload, policy):
    result = simulate(workload, policy, seed=1, warehouse=SMALL)
    assert result.orders == len(workload.test_order_ids)
    assert result.metres_per_order > 0
    if policy in (policies.STATIC, policies.RANDOM):
        assert result.moves == 0


def test_runs_are_reproducible(workload):
    a = simulate(workload, policies.SCENTRA, seed=3, warehouse=SMALL)
    b = simulate(workload, policies.SCENTRA, seed=3, warehouse=SMALL)
    assert a.total_metres == b.total_metres and a.moves == b.moves


def test_scentra_beats_static_when_demand_drifts(workload):
    static = simulate(workload, policies.STATIC, seed=1, warehouse=SMALL)
    scentra = simulate(workload, policies.SCENTRA, seed=1, warehouse=SMALL)
    assert scentra.metres_per_order < static.metres_per_order


def test_observer_sees_every_day_and_moves_add_up(workload):
    records = []
    params = config.PlannerParams(budget=6)
    twin = Twin(workload, policies.SCENTRA, 1, params, warehouse=SMALL)
    result = twin.run(lambda _, record: records.append(record))
    assert len(records) == len(workload.days)
    assert sum(sum(m.cost for m in r.moves) for r in records) == result.moves
    assert all(sum(m.cost for m in r.moves) <= 6 for r in records)
    assert sum(r.metres for r in records) == pytest.approx(result.total_metres)
    for record in records:
        placed = record.slot_of_at_pick[record.slot_of_at_pick >= 0]
        assert len(np.unique(placed)) == len(placed)


def test_too_many_products_for_the_warehouse_is_explained(workload):
    tiny = Warehouse(aisles=1, bays=2, levels=1, sides=1)
    with pytest.raises(ValueError, match="slots"):
        Twin(workload, policies.STATIC, 1, warehouse=tiny)
