from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_RAW = ROOT / "data" / "raw"
DATA_PROCESSED = ROOT / "data" / "processed"
RESULTS_DIR = ROOT / "results"

DATASET_URL = "https://archive.ics.uci.edu/static/public/502/online+retail+ii.zip"
WORKBOOK_NAME = "online_retail_II.xlsx"
SHEET_NAMES = ("Year 2009-2010", "Year 2010-2011")
PROCESSED_NAME = "order_lines.parquet"
WORKLOAD_NAME = "workload.npz"

YEAR1_END = "2010-12-01"
QUARTERLY_MONTHS = (3, 6, 9, 12)
QUARTERLY_GRACE_DAYS = 14
QUARTERLY_WINDOW_DAYS = 75
TRAIL_FLOOR = 0.5
MIN_GAIN_DISTANCE = 1.0

WALKING_SPEED_MPS = 1.0
MINUTES_PER_MOVE = 5.0

EXPECTED_RAW_ROWS = 525_461 + 541_910
EXPECTED_CLEAN = {
    "lines": 991_909,
    "orders": 39_516,
    "skus": 4_707,
    "year1_skus": 4_055,
    "year1_lines": 474_655,
    "year2_orders": 19_773,
    "year2_lines": 517_254,
    "year2_days": 305,
}


@dataclass(frozen=True)
class PlannerParams:
    """Tunable parameters of the pheromone planner."""

    rho: float = 0.02
    theta: float = 0.5
    budget: int = 10
    scout: float = 0.0
    retarget: bool = False


DEFAULT_PARAMS = PlannerParams()
