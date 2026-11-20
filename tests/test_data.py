import pandas as pd
import pytest

from scentra import config, data


def raw_frame() -> pd.DataFrame:
    return pd.DataFrame(
        {
            "Invoice": [1001, 1001, 1001, 1002, "C1003", 1004, 1004, 1005, 1005, 1001],
            "StockCode": [
                85123,
                "85123A",
                "POST",
                "85123a",
                85123,
                "22423",
                "22423",
                "ABCDE",
                "123456",
                85123,
            ],
            "Description": ["x"] * 10,
            "Quantity": [1, 2, 1, 3, 1, 0, 5, 1, 1, 4],
            "InvoiceDate": pd.to_datetime(["2010-12-01 09:00"] * 10),
            "Price": [1.0, 2.0, 1.0, 3.0, 1.0, 1.0, 5.0, 1.0, 1.0, 0.0],
        }
    )


def test_clean_applies_each_rule_in_order():
    lines = data.clean(raw_frame())
    kept = list(zip(lines["Invoice"], lines["StockCode"], strict=True))
    assert kept == [("1001", "85123"), ("1001", "85123A"), ("1002", "85123A"), ("1004", "22423")]


def test_clean_casts_numeric_codes_to_strings_and_adds_day():
    lines = data.clean(raw_frame())
    assert lines["StockCode"].map(type).eq(str).all()
    assert (lines["day"] == pd.Timestamp("2010-12-01")).all()


def test_clean_removes_overlap_duplicates_across_sheets():
    frame = raw_frame()
    doubled = pd.concat([frame, frame], ignore_index=True)
    assert len(data.clean(doubled)) == len(data.clean(frame))


def test_validate_reports_mismatches():
    lines = data.clean(raw_frame())
    with pytest.raises(data.DataValidationError, match="lines"):
        data.validate(lines)


@pytest.fixture(scope="module")
def cached_lines() -> pd.DataFrame:
    if not data.processed_path().exists():
        pytest.skip("cleaned dataset not cached; run `scentra data fetch`")
    return data.load_processed()


def test_cached_counts_match_specification(cached_lines):
    assert data.summarise(cached_lines) == config.EXPECTED_CLEAN
