"""Entry points the web app calls through Pyodide. Arguments and results are JSON strings."""

import json
import math
from pathlib import Path

from scentra import config
from scentra.custom import StressOptions, run_custom
from scentra.layout import Warehouse
from scentra.orders import CleaningRules, ColumnMap, guess_columns, load_orders, read_table

_tables: dict[str, object] = {}
_lines: dict[str, object] = {}


def _finite(value):
    if isinstance(value, float) and not math.isfinite(value):
        return None
    if isinstance(value, dict):
        return {k: _finite(v) for k, v in value.items()}
    if isinstance(value, list | tuple):
        return [_finite(v) for v in value]
    return value


def _json(value) -> str:
    return json.dumps(_finite(value), allow_nan=False)


def _table(path: str, filename: str):
    if path not in _tables:
        _tables.clear()
        _lines.clear()
        _tables[path] = read_table(Path(path), filename)
    return _tables[path]


def inspect_file(path: str, filename: str) -> str:
    """Headers, a guessed column mapping and the first rows of an uploaded file."""
    table = _table(path, filename)
    headers = [str(h) for h in table.columns]
    preview = table.head(5).fillna("").astype(str).values.tolist()
    return _json(
        {
            "headers": headers,
            "guess": guess_columns(headers),
            "rows": len(table),
            "preview": preview,
        }
    )


def _load(path: str, filename: str, mapping: dict, dayfirst: bool):
    key = json.dumps([path, mapping, dayfirst], sort_keys=True)
    if key not in _lines:
        columns = ColumnMap(
            order_id=mapping["order_id"],
            sku=mapping["sku"],
            date=mapping["date"],
            quantity=mapping.get("quantity") or None,
            name=mapping.get("name") or None,
        )
        _lines.clear()
        _lines[key] = load_orders(_table(path, filename), columns, CleaningRules(dayfirst=dayfirst))
    return _lines[key]


def check(path: str, filename: str, mapping_json: str, dayfirst: bool) -> str:
    """Check report plus the list of picking days, for the learn/test split control."""
    lines, report = _load(path, filename, json.loads(mapping_json), dayfirst)
    days = sorted(lines["day"].dt.strftime("%Y-%m-%d").unique().tolist()) if len(lines) else []
    return _json({"report": report.to_dict(), "days": days})


def run(path: str, filename: str, mapping_json: str, dayfirst: bool, settings_json: str, progress):
    """Compare static, quarterly and Scentra on the upload; returns results and the move CSV."""
    settings = json.loads(settings_json)
    lines, report = _load(path, filename, json.loads(mapping_json), dayfirst)
    warehouse = Warehouse(**settings["warehouse"])
    params = config.PlannerParams(**settings["params"])
    stress = StressOptions(**settings.get("stress", {}))
    result = run_custom(
        lines,
        warehouse,
        params,
        settings.get("split") or None,
        int(settings.get("seed", 1)),
        float(settings.get("minutes_per_move", config.MINUTES_PER_MOVE)),
        report,
        stress,
        lambda policy, done, total: progress(policy, done, total),
    )
    payload = result.to_dict()
    payload["report"] = report.to_dict()
    payload["move_list_csv"] = result.move_list_csv()
    payload["orders_tested"] = result.results["static"].orders
    return _json(payload)
