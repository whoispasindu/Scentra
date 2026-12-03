import shutil
import urllib.request
import zipfile
from pathlib import Path

import pandas as pd

from scentra import config
from scentra.workload import Workload, build_workload

RAW_COLUMNS = ["Invoice", "StockCode", "Description", "Quantity", "InvoiceDate", "Price"]
STOCK_CODE_PATTERN = r"^\d{5}[A-Za-z]{0,2}$"


class DataValidationError(AssertionError):
    """Raised when the dataset does not match the published row counts."""


def fetch_dataset(destination: Path = config.DATA_RAW, force: bool = False) -> Path:
    """Download and unpack the UCI Online Retail II workbook, returning its path."""
    destination.mkdir(parents=True, exist_ok=True)
    workbook = destination / config.WORKBOOK_NAME
    if workbook.exists() and not force:
        return workbook
    archive = destination / "online_retail_ii.zip"
    with urllib.request.urlopen(config.DATASET_URL) as response, archive.open("wb") as handle:
        shutil.copyfileobj(response, handle)
    with zipfile.ZipFile(archive) as bundle:
        bundle.extract(config.WORKBOOK_NAME, destination)
    return workbook


def load_raw(workbook: Path | None = None) -> pd.DataFrame:
    """Read both sheets of the workbook and concatenate them."""
    workbook = workbook or config.DATA_RAW / config.WORKBOOK_NAME
    sheets = pd.read_excel(workbook, sheet_name=list(config.SHEET_NAMES), usecols=RAW_COLUMNS)
    raw = pd.concat([sheets[name] for name in config.SHEET_NAMES], ignore_index=True)
    if len(raw) != config.EXPECTED_RAW_ROWS:
        raise DataValidationError(
            f"expected {config.EXPECTED_RAW_ROWS:,} raw rows, found {len(raw):,}"
        )
    return raw


def clean(raw: pd.DataFrame) -> pd.DataFrame:
    """Turn raw invoice rows into one row per (order, SKU) pick line."""
    lines = raw.copy()
    lines["Invoice"] = lines["Invoice"].astype(str)
    lines["StockCode"] = lines["StockCode"].astype(str)
    lines["InvoiceDate"] = pd.to_datetime(lines["InvoiceDate"], errors="coerce")
    lines = lines[~lines["Invoice"].str.upper().str.startswith("C")]
    lines = lines[(lines["Quantity"] > 0) & (lines["Price"] > 0)]
    lines = lines[lines["StockCode"].str.match(STOCK_CODE_PATTERN, na=False)]
    lines["StockCode"] = lines["StockCode"].str.upper()
    lines = lines.drop_duplicates(["Invoice", "StockCode"])
    lines["day"] = lines["InvoiceDate"].dt.normalize()
    return lines.reset_index(drop=True)


def summarise(lines: pd.DataFrame) -> dict[str, int]:
    """Count lines, orders, SKUs and the year 1 / year 2 split."""
    year1 = lines[lines["day"] < config.YEAR1_END]
    year2 = lines[lines["day"] >= config.YEAR1_END]
    return {
        "lines": len(lines),
        "orders": lines["Invoice"].nunique(),
        "skus": lines["StockCode"].nunique(),
        "year1_skus": year1["StockCode"].nunique(),
        "year1_lines": len(year1),
        "year2_orders": year2["Invoice"].nunique(),
        "year2_lines": len(year2),
        "year2_days": year2["day"].nunique(),
    }


def validate(lines: pd.DataFrame) -> dict[str, int]:
    """Assert the cleaned data matches the expected counts and return them."""
    counts = summarise(lines)
    mismatches = {
        key: (counts[key], expected)
        for key, expected in config.EXPECTED_CLEAN.items()
        if counts[key] != expected
    }
    if mismatches:
        detail = ", ".join(f"{k}: got {g:,}, expected {e:,}" for k, (g, e) in mismatches.items())
        raise DataValidationError(detail)
    return counts


def processed_path(directory: Path = config.DATA_PROCESSED) -> Path:
    return directory / config.PROCESSED_NAME


def build_processed(
    workbook: Path | None = None, directory: Path = config.DATA_PROCESSED
) -> pd.DataFrame:
    """Clean the workbook, validate the counts and cache the result as parquet."""
    lines = clean(load_raw(workbook))
    validate(lines)
    directory.mkdir(parents=True, exist_ok=True)
    lines.to_parquet(processed_path(directory), index=False)
    return lines


def load_processed(directory: Path = config.DATA_PROCESSED) -> pd.DataFrame:
    """Load the cached cleaned order lines."""
    path = processed_path(directory)
    if not path.exists():
        raise FileNotFoundError(f"{path} not found; run `scentra data fetch` first")
    return pd.read_parquet(path)


def workload_path(directory: Path = config.DATA_PROCESSED) -> Path:
    return directory / config.WORKLOAD_NAME


def load_workload(directory: Path = config.DATA_PROCESSED, rebuild: bool = False) -> Workload:
    """Load the cached replay workload, rebuilding it from the parquet when stale."""
    cached = workload_path(directory)
    source = processed_path(directory)
    if cached.exists() and not rebuild and cached.stat().st_mtime >= source.stat().st_mtime:
        return Workload.load(cached)
    workload = build_workload(load_processed(directory))
    workload.save(cached)
    return workload
