import gzip
import io
import re
from dataclasses import asdict, dataclass, field
from pathlib import Path

import pandas as pd

GZIP_MAGIC = b"\x1f\x8b"
FIELDS = ("order_id", "sku", "date", "quantity", "price", "name")
REQUIRED_FIELDS = ("order_id", "sku", "date")
SYNONYMS = {
    "order_id": (
        "invoice",
        "invoiceno",
        "invoicenumber",
        "order",
        "orderid",
        "orderno",
        "ordernumber",
        "document",
        "documentno",
        "bill",
        "billno",
        "receipt",
        "transactionid",
        "pickticket",
    ),
    "sku": (
        "stockcode",
        "sku",
        "item",
        "itemcode",
        "itemno",
        "product",
        "productid",
        "productcode",
        "article",
        "articleno",
        "material",
        "partno",
        "partnumber",
    ),
    "date": (
        "invoicedate",
        "date",
        "orderdate",
        "pickdate",
        "shipdate",
        "datetime",
        "timestamp",
        "created",
        "createdat",
    ),
    "quantity": ("quantity", "qty", "units", "pieces", "pcs", "qtyordered"),
    "price": ("price", "unitprice", "rate", "unitcost"),
    "name": ("description", "name", "productname", "itemname", "title", "itemdescription"),
}
SKIP_REASONS = (
    "missing order id",
    "missing product code",
    "date not readable",
    "cancelled order",
    "quantity not positive",
    "price not positive",
    "not a product code",
    "same product repeated in an order (merged)",
)


@dataclass(frozen=True)
class ColumnMap:
    """Which column of an uploaded table holds each field."""

    order_id: str
    sku: str
    date: str
    quantity: str | None = None
    price: str | None = None
    name: str | None = None


@dataclass(frozen=True)
class CleaningRules:
    """Optional filters; the defaults suit any order-lines export."""

    cancel_prefix: str | None = None
    sku_pattern: str | None = None
    require_positive_price: bool = False
    uppercase_sku: bool = True
    dayfirst: bool = False


UCI_COLUMNS = ColumnMap(
    order_id="Invoice",
    sku="StockCode",
    date="InvoiceDate",
    quantity="Quantity",
    price="Price",
    name="Description",
)
UCI_RULES = CleaningRules(
    cancel_prefix="C", sku_pattern=r"^\d{5}[A-Za-z]{0,2}$", require_positive_price=True
)


@dataclass
class CheckReport:
    """What an upload contained and why rows were left out."""

    rows_read: int
    rows_kept: int
    orders: int
    skus: int
    days: int
    first_day: str | None
    last_day: str | None
    skipped: dict[str, int] = field(default_factory=dict)
    warnings: list[str] = field(default_factory=list)

    def to_dict(self) -> dict:
        return asdict(self)

    def summary_lines(self) -> list[str]:
        lines = [
            f"rows read: {self.rows_read:,}",
            f"rows kept: {self.rows_kept:,}",
            f"orders: {self.orders:,}  products: {self.skus:,}  picking days: {self.days:,}",
            f"period: {self.first_day} to {self.last_day}",
        ]
        lines += [f"skipped {count:,}: {reason}" for reason, count in self.skipped.items() if count]
        lines += [f"warning: {warning}" for warning in self.warnings]
        return lines


def normalise_header(header: str) -> str:
    return re.sub(r"[^a-z0-9]", "", str(header).lower())


def guess_columns(headers: list[str]) -> dict[str, str | None]:
    """Suggest a column for each field from common header names; None where nothing fits."""
    normalised = {header: normalise_header(header) for header in headers}
    guess: dict[str, str | None] = {}
    taken: set[str] = set()
    for field_name in FIELDS:
        synonyms = SYNONYMS[field_name]
        match = next(
            (h for s in synonyms for h, n in normalised.items() if n == s and h not in taken),
            None,
        )
        if match is None:
            match = next(
                (
                    h
                    for s in synonyms
                    for h, n in normalised.items()
                    if len(s) > 3 and s in n and h not in taken
                ),
                None,
            )
        guess[field_name] = match
        if match is not None:
            taken.add(match)
    return guess


def read_table(source: Path | bytes, filename: str, sheet: str | int | None = 0) -> pd.DataFrame:
    """Read a CSV, TSV or Excel upload (optionally gzipped) into a table of raw columns."""
    if filename.lower().endswith(".gz"):
        raw_bytes = source if isinstance(source, bytes) else Path(source).read_bytes()
        if raw_bytes[:2] == GZIP_MAGIC:
            raw_bytes = gzip.decompress(raw_bytes)
        return read_table(raw_bytes, filename[:-3], sheet)
    suffix = Path(filename).suffix.lower()
    if suffix in (".xlsx", ".xlsm", ".xls"):
        handle = io.BytesIO(source) if isinstance(source, bytes) else source
        return pd.read_excel(handle, sheet_name=sheet)
    raw = source if isinstance(source, bytes) else Path(source).read_bytes()
    for encoding in ("utf-8-sig", "latin-1"):
        try:
            text = raw.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    separator = "\t" if suffix == ".tsv" else None
    return pd.read_csv(io.StringIO(text), sep=separator, engine="python", dtype=str)


def as_text(column: pd.Series) -> pd.Series:
    """Values as strings; whole-number floats lose their '.0' so 1001.0 reads as 1001."""
    if pd.api.types.is_float_dtype(column):
        whole = column.dropna()
        if (whole == whole.round()).all():
            return column.astype("Int64").astype(str)
    return column.astype(str)


def is_blank(column: pd.Series) -> pd.Series:
    return column.isna() | column.astype(str).str.strip().isin(["", "nan", "None", "<NA>"])


def parse_dates(column: pd.Series, dayfirst: bool) -> pd.Series:
    if pd.api.types.is_datetime64_any_dtype(column):
        return column
    return pd.to_datetime(column, errors="coerce", dayfirst=dayfirst, format="mixed")


def load_orders(
    table: pd.DataFrame, columns: ColumnMap, rules: CleaningRules = CleaningRules()
) -> tuple[pd.DataFrame, CheckReport]:
    """Map, clean and validate order lines; returns the lines and a check report.

    Output columns: Invoice, StockCode, InvoiceDate, day, plus Quantity, Price and Description
    when mapped. Each dropped row is counted once, under the first rule it fails.
    """
    missing = [c for c in asdict(columns).values() if c is not None and c not in table.columns]
    if missing:
        raise KeyError(f"columns not found in the file: {', '.join(missing)}")
    skipped = dict.fromkeys(SKIP_REASONS, 0)
    rows_read = len(table)
    lines = pd.DataFrame(
        {
            "Invoice": as_text(table[columns.order_id]),
            "StockCode": as_text(table[columns.sku]),
            "InvoiceDate": table[columns.date],
        }
    )
    if columns.quantity:
        lines["Quantity"] = pd.to_numeric(table[columns.quantity], errors="coerce")
    if columns.price:
        lines["Price"] = pd.to_numeric(table[columns.price], errors="coerce")
    if columns.name:
        lines["Description"] = table[columns.name]

    def drop(mask: pd.Series, reason: str) -> None:
        nonlocal lines
        skipped[reason] += int(mask.sum())
        lines = lines[~mask]

    drop(is_blank(table.loc[lines.index, columns.order_id]), "missing order id")
    drop(is_blank(table.loc[lines.index, columns.sku]), "missing product code")
    lines["InvoiceDate"] = parse_dates(lines["InvoiceDate"], rules.dayfirst)
    drop(lines["InvoiceDate"].isna(), "date not readable")
    if rules.cancel_prefix:
        drop(
            lines["Invoice"].str.upper().str.startswith(rules.cancel_prefix.upper()),
            "cancelled order",
        )
    if columns.quantity:
        drop(~(lines["Quantity"] > 0), "quantity not positive")
    if columns.price and rules.require_positive_price:
        drop(~(lines["Price"] > 0), "price not positive")
    if rules.sku_pattern:
        drop(~lines["StockCode"].str.match(rules.sku_pattern, na=False), "not a product code")
    if rules.uppercase_sku:
        lines["StockCode"] = lines["StockCode"].str.upper()
    drop(
        lines.duplicated(["Invoice", "StockCode"]),
        "same product repeated in an order (merged)",
    )
    lines = lines.copy()
    lines["day"] = lines["InvoiceDate"].dt.normalize()
    lines = lines.reset_index(drop=True)
    report = CheckReport(
        rows_read=rows_read,
        rows_kept=len(lines),
        orders=int(lines["Invoice"].nunique()),
        skus=int(lines["StockCode"].nunique()),
        days=int(lines["day"].nunique()),
        first_day=str(lines["day"].min().date()) if len(lines) else None,
        last_day=str(lines["day"].max().date()) if len(lines) else None,
        skipped=skipped,
    )
    report.warnings.extend(data_warnings(report))
    return lines, report


def data_warnings(report: CheckReport) -> list[str]:
    warnings = []
    if report.rows_kept == 0:
        warnings.append("no usable rows: check the column mapping")
    elif report.days < 60:
        warnings.append(
            f"only {report.days} picking days: use at least a few months so the trail can learn"
        )
    if report.rows_read and report.rows_kept / report.rows_read < 0.5:
        warnings.append("more than half the rows were skipped: check the column mapping")
    return warnings
