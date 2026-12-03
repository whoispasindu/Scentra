import numpy as np
import pytest

from scentra import config, policies
from scentra.constraints import Blockage, ConstraintSpec
from scentra.layout import Warehouse
from scentra.planner import heal
from scentra.twin import ScanLoss, Twin, simulate
from scentra.workload import build_workload

SMALL = Warehouse(aisles=8, bays=10, levels=4, sides=2)
RULES = ConstraintSpec(cold_share=0.1, heavy_share=0.2)


@pytest.fixture(scope="module")
def workload(small_lines):
    return build_workload(small_lines, "2024-03-01")


def test_tags_are_seeded_disjoint_and_sized():
    rules = RULES.build(SMALL, 300)
    assert rules.cold.sum() == 30 and rules.heavy.sum() == 60
    assert not (rules.cold & rules.heavy).any()
    again = RULES.build(SMALL, 300)
    assert np.array_equal(rules.cold, again.cold)


def test_class_masks_follow_the_rules():
    rules = RULES.build(SMALL, 300)
    g = SMALL.geometry
    assert rules.class_masks[2][np.isin(g.aisle, (0, 1))].all()
    assert not rules.class_masks[2][~np.isin(g.aisle, (0, 1))].any()
    assert not rules.class_masks[1][g.level >= 2].any()
    assert (~rules.class_masks[0]).sum() == rules.cold.sum()


@pytest.mark.parametrize("policy", policies.POLICIES)
def test_every_policy_has_zero_violations(workload, policy):
    result = simulate(workload, policy, seed=1, warehouse=SMALL, constraints=RULES)
    assert result.violations == 0


@pytest.mark.parametrize("retarget", [False, True])
def test_constrained_planner_never_breaks_a_rule(workload, retarget):
    params = config.PlannerParams(budget=12, retarget=retarget)
    twin = Twin(workload, policies.SCENTRA, 2, params, warehouse=SMALL, constraints=RULES)
    rules = twin.constraints

    def check(t, record):
        assert rules.violations(t.slot_of) == 0
        for move in record.moves:
            assert rules.sku_may_use(move.sku, move.to_slot)
            if move.partner >= 0:
                assert rules.sku_may_use(move.partner, move.from_slot)

    twin.run(check)


def test_blockage_empties_the_area_and_no_pick_comes_from_it(workload):
    blockage = Blockage(aisle=3, first_bay=0, last_bay=4, start="2024-03-20", picking_days=10)
    spec = ConstraintSpec(cold_share=0, heavy_share=0, blockages=(blockage,))
    twin = Twin(workload, policies.SCENTRA, 1, warehouse=SMALL, constraints=spec)
    region = blockage.slots(SMALL)
    first = int(np.searchsorted(workload.test_dates, "2024-03-20"))
    seen = []

    def check(t, record):
        index = len(seen)
        seen.append(index)
        if first <= index < first + 10:
            assert not np.isin(record.slot_of_at_pick, region).any()

    result = twin.run(check)
    assert result.blocked_picks == 0
    assert result.emergency_moves > 0
    assert result.violations == 0


def test_biased_scan_loss_only_drops_lines_in_its_aisles(workload):
    twin = Twin(workload, policies.SCENTRA, 1, scan_loss=ScanLoss(rate=1.0, aisles=(0, 1, 2)))
    day = workload.days[0]
    twin.place_new_skus(day.row_skus)
    kept = twin.observed_lines(day)
    aisle = twin.warehouse.geometry.aisle
    assert not np.isin(aisle[twin.slot_of[kept]], (0, 1, 2)).any()
    expected = (~np.isin(aisle[twin.slot_of[day.row_skus]], (0, 1, 2))).sum()
    assert len(kept) == expected


def test_scout_deposit_starts_new_products_with_a_trail(small_lines):
    early = build_workload(small_lines, "2024-01-05")
    twin = Twin(early, policies.SCENTRA, 1, config.PlannerParams(scout=3.0))
    day = early.days[0]
    new = [s for s in np.unique(day.row_skus) if twin.slot_of[s] < 0]
    twin.place_new_skus(day.row_skus)
    assert new and all(twin.trail[s] >= 3.0 for s in new)


def test_retarget_uses_more_of_the_budget_when_targets_collide():
    w = Warehouse(aisles=6, bays=10, levels=2, sides=2)
    rng = np.random.default_rng(0)
    slot_of = w.geometry.order[-150:].copy()
    trail = rng.uniform(5, 50, size=150)
    plain = heal(slot_of.copy(), trail, 20, 0.5, w)
    better = heal(slot_of.copy(), trail, 20, 0.5, w, retarget=True)
    assert sum(m.cost for m in better) > sum(m.cost for m in plain)
    assert sum(m.cost for m in better) <= 20
    targets = [m.to_slot for m in better]
    assert len(targets) == len(set(targets))
