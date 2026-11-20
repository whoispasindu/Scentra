from dataclasses import dataclass
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
DATA_RAW = ROOT / "data" / "raw"
DATA_PROCESSED = ROOT / "data" / "processed"
RESULTS_DIR = ROOT / "results"

DATASET_URL = "https://archive.ics.uci.edu/static/public/502/online+retail+ii.zip"
WORKBOOK_NAME = "online_retail_II.xlsx"
SHEET_NAMES = ("Year 2009-2010", "Year 2010-2011")
PROCESSED_NAME = "order_lines.parquet"

AISLES = 20
BAYS = 30
SLOTS_PER_BAY = 8
SLOTS_PER_AISLE = BAYS * SLOTS_PER_BAY
N_SLOTS = AISLES * SLOTS_PER_AISLE
AISLE_PITCH = 4.0
BAY_WIDTH = 1.2
CROSS = 2.0
AISLE_LENGTH = BAYS * BAY_WIDTH
TRAVERSE_LENGTH = AISLE_LENGTH + 2 * CROSS / 2
X_DEPOT = (AISLES - 1) / 2 * AISLE_PITCH
DEPOT_OFFSET = 3.0

YEAR1_END = pd.Timestamp("2010-12-01")
QUARTERLY_MONTHS = (3, 6, 9, 12)
QUARTERLY_AFTER = pd.Timestamp("2010-12-15")
QUARTERLY_WINDOW_DAYS = 75
TRAIL_FLOOR = 0.5
MIN_GAIN_DISTANCE = 1.0

WALKING_SPEED_MPS = 1.0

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


DEFAULT_PARAMS = PlannerParams()
