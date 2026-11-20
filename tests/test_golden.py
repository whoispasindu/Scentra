import pytest

from scentra import config, data, policies
from scentra.twin import build_workload, simulate

pytestmark = pytest.mark.golden

GOLDEN_SEED_1 = {
    "random": (policies.RANDOM, config.PlannerParams(), 534.45, 0),
    "static": (policies.STATIC, config.PlannerParams(), 409.21, 0),
    "quarterly": (policies.QUARTERLY, config.PlannerParams(), 346.03, 21_065),
    "scentra K=5": (policies.SCENTRA, config.PlannerParams(budget=5), 344.32, 1_340),
    "scentra K=10": (policies.SCENTRA, config.PlannerParams(budget=10), 319.62, 2_824),
    "oracle_month": (policies.ORACLE_MONTH, config.PlannerParams(), 277.68, 53_718),
}


@pytest.fixture(scope="module")
def workload():
    if not data.processed_path().exists():
        pytest.skip("cleaned dataset not cached; run `scentra data fetch`")
    return build_workload(data.load_processed())


@pytest.mark.parametrize("label", list(GOLDEN_SEED_1))
def test_seed_1_matches_golden_numbers(workload, label):
    policy, params, walking, moves = GOLDEN_SEED_1[label]
    result = simulate(workload, policy, seed=1, params=params)
    assert result.metres_per_order == pytest.approx(walking, rel=0.005)
    assert result.moves == pytest.approx(moves, rel=0.005, abs=1)
