import numpy as np
import pandas as pd
import pytest

from scentra import orders


def upload() -> pd.DataFrame:
    return pd.DataFrame(
        {
            "Order No": [1001.0, 1001.0, 1002.0, None, 1003.0, 1004.0, 1004.0, 1005.0],
            "Item Code": ["a1", "B2", "a1", "C3", "", "D4", "D4", "E5"],
            "Order Date": [
                "31/01/2025 09:00",
                "31/01/2025 09:00",
                "01/02/2025 10:30",
                "01/02/2025",
                "02/02/2025",
                "not a date",
                "03/02/2025",
                "03/02/2025",
            ],
            "Qty": ["2", "1", "0", "1", "1", "1", "3", "-1"],
            "Item Name": ["Mug", "Plate", "Mug", "Cup", "Bowl", "Jar", "Jar", "Pan"],
        }
    )


def test_guess_columns_matches_common_headers():
    guess = orders.guess_columns(["Order No", "Item Code", "Order Date", "Qty", "Item Name"])
    assert guess == {
        "order_id": "Order No",
        "sku": "Item Code",
        "date": "Order Date",
        "quantity": "Qty",
        "price": None,
        "name": "Item Name",
    }
    assert orders.guess_columns(["Invoice", "StockCode", "InvoiceDate"])["sku"] == "StockCode"


def test_load_orders_reports_each_skip_reason_once():
    columns = orders.ColumnMap(
        "Order No", "Item Code", "Order Date", quantity="Qty", name="Item Name"
    )
    lines, report = orders.load_orders(upload(), columns, orders.CleaningRules(dayfirst=True))
    assert lines["Invoice"].tolist() == ["1001", "1001", "1004"]
    assert lines["StockCode"].tolist() == ["A1", "B2", "D4"]
    assert lines["day"].dt.strftime("%Y-%m-%d").tolist() == [
        "2025-01-31",
        "2025-01-31",
        "2025-02-03",
    ]
    assert report.rows_read == 8 and report.rows_kept == 3
    assert report.skipped["missing order id"] == 1
    assert report.skipped["missing product code"] == 1
    assert report.skipped["date not readable"] == 1
    assert report.skipped["quantity not positive"] == 2
    assert sum(report.skipped.values()) == report.rows_read - report.rows_kept
    assert report.orders == 2 and report.skus == 3 and report.days == 2


def test_load_orders_rejects_unknown_columns():
    with pytest.raises(KeyError, match="Missing"):
        orders.load_orders(upload(), orders.ColumnMap("Missing", "Item Code", "Order Date"))


def test_duplicate_lines_in_an_order_are_merged_and_counted():
    table = pd.DataFrame({"o": ["1", "1", "1"], "s": ["x", "x", "y"], "d": ["2025-01-01"] * 3})
    lines, report = orders.load_orders(table, orders.ColumnMap("o", "s", "d"))
    assert len(lines) == 2
    assert report.skipped["same product repeated in an order (merged)"] == 1


def test_uci_rules_drop_cancellations_prices_and_non_product_codes():
    table = pd.DataFrame(
        {
            "Invoice": [1, "C2", 3, 4, 5],
            "StockCode": [85123, "85123A", "POST", "22423", "22423"],
            "Description": ["x"] * 5,
            "Quantity": [1, 1, 1, 1, 1],
            "InvoiceDate": pd.to_datetime(["2010-12-01"] * 5),
            "Price": [1.0, 1.0, 1.0, 0.0, 2.0],
        }
    )
    lines, report = orders.load_orders(table, orders.UCI_COLUMNS, orders.UCI_RULES)
    assert lines["Invoice"].tolist() == ["1", "5"]
    assert report.skipped["cancelled order"] == 1
    assert report.skipped["not a product code"] == 1
    assert report.skipped["price not positive"] == 1


def test_read_table_handles_csv_bytes_with_bom():
    raw = "\ufeffOrder,SKU,Date\n1,A,2025-01-01\n".encode()
    table = orders.read_table(raw, "upload.csv")
    assert list(table.columns) == ["Order", "SKU", "Date"]


def test_warnings_flag_short_histories():
    table = pd.DataFrame({"o": ["1"], "s": ["x"], "d": ["2025-01-01"]})
    _, report = orders.load_orders(table, orders.ColumnMap("o", "s", "d"))
    assert any("picking days" in w for w in report.warnings)
    assert np.isclose(report.rows_kept, 1)


def test_read_table_accepts_gz_names_whether_or_not_the_bytes_are_compressed():
    import gzip

    text = b"Order,SKU,Date\n1,A,2025-01-01\n"
    assert len(orders.read_table(gzip.compress(text), "orders.csv.gz")) == 1
    assert len(orders.read_table(text, "orders.csv.gz")) == 1
