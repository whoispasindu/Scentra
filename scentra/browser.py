"""Entry points the web app calls through Pyodide. Arguments and results are JSON strings."""

import json
import math
import time
from pathlib import Path

from scentra import config, profile, scenarios
from scentra.custom import StressOptions, run_custom
from scentra.floorplan import layout_from_dict
from scentra.locations import read_locations
from scentra.orders import CleaningRules, ColumnMap, guess_columns, load_orders, read_table
from scentra.workload import Workload

_tables: dict[str, object] = {}
_lines: dict[str, object] = {}
_contexts: dict[tuple[int, ...], scenarios.Context] = {}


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


def _labels(warehouse) -> list[str]:
    return [warehouse.label(slot) for slot in range(warehouse.n_slots)]


def check_locations(text: str, warehouse_json: str) -> str:
    """Read a locations file against the warehouse's slot names; reports what was skipped and,
    when orders are loaded, how many listed products appear in them."""
    warehouse = layout_from_dict(json.loads(warehouse_json))
    found = read_locations(text, _labels(warehouse))
    report = found.to_dict()
    report["slots"] = warehouse.n_slots
    report["in_orders"] = None
    if _lines:
        lines, _ = next(iter(_lines.values()))
        codes = {str(c).strip().upper() for c in lines["StockCode"].unique()}
        report["in_orders"] = sum(code in codes for code, _ in found.spec.slots)
    return _json(report)


def profile_sales(path: str, filename: str, mapping_json: str, dayfirst: bool) -> str:
    """Check an upload for a saved profile and return its lines in the profile's own format:
    order, product code, date and product name only."""
    lines, report = _load(path, filename, json.loads(mapping_json), dayfirst)
    dates = lines["day"].dt.strftime("%Y-%m-%d") if len(lines) else lines["day"]
    names = lines["Description"].fillna("").astype(str) if "Description" in lines else None
    text = profile.write_sales(
        lines["Invoice"].tolist(),
        lines["StockCode"].tolist(),
        dates.tolist(),
        names.tolist() if names is not None else None,
    )
    return _json({"report": report.to_dict(), "days": sorted(set(dates.tolist())), "csv": text})


def profile_state(settings_json: str) -> str:
    """Replay a saved profile: layout, trails, tonight's plan, unplaced products and walking."""
    settings = json.loads(settings_json)
    spec = profile.ProfileSpec(
        warehouse=layout_from_dict(settings["warehouse"]),
        params=config.PlannerParams(**settings["params"]),
        uploads=[(u["text"], u.get("days")) for u in settings["uploads"]],
        locations=settings.get("locations") or None,
        events=settings.get("events", []),
        minutes_per_move=float(settings.get("minutes_per_move", config.MINUTES_PER_MOVE)),
    )
    state = profile.replay(spec)
    payload = state.to_dict()
    payload["layout_csv"] = state.layout_csv()
    return _json(payload)


def run(path: str, filename: str, mapping_json: str, dayfirst: bool, settings_json: str, progress):
    """Compare static, quarterly and Scentra on the upload; returns results and the move CSV."""
    settings = json.loads(settings_json)
    lines, report = _load(path, filename, json.loads(mapping_json), dayfirst)
    warehouse = layout_from_dict(settings["warehouse"])
    params = config.PlannerParams(**settings["params"])
    stress = StressOptions(**settings.get("stress", {}))
    locations = settings.get("locations")
    start = read_locations(locations, _labels(warehouse)).spec if locations else None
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
        start,
    )
    payload = result.to_dict()
    payload["report"] = report.to_dict()
    payload["move_list_csv"] = result.move_list_csv()
    payload["orders_tested"] = result.results[result.baseline].orders
    return _json(payload)


def run_scenario(
    workload_path: str, validation_path: str, scenario_id: str, seeds_json: str, progress
) -> str:
    """Re-run one scenario from experiments/scenarios.yaml on the replay data, here and now.

    Runs already made for the same seeds are reused, as in `python -m scentra scenarios`."""
    plan = scenarios.load_scenarios()
    spec = next((s for s in plan["scenarios"] if s["id"] == scenario_id), None)
    if spec is None:
        raise KeyError(f"unknown scenario {scenario_id}")
    seeds = tuple(int(s) for s in json.loads(seeds_json))
    if seeds not in _contexts:
        _contexts.clear()
        _contexts[seeds] = scenarios.Context(
            Workload.load(Path(workload_path)),
            list(seeds),
            plan["minutes_per_move"],
            params=config.PlannerParams(**plan["planner"]),
            round1_params=config.PlannerParams(**plan["round1_planner"]),
            validation=Workload.load(Path(validation_path)),
        )
    ctx = _contexts[seeds]
    ctx.progress = lambda message: progress(message)
    started = time.perf_counter()
    found = scenarios.KINDS[spec["kind"]](ctx, spec)
    found["headline"], found["headline_note"] = scenarios.headline(spec["kind"], found["values"])
    found["seeds"] = list(seeds)
    found["seconds"] = round(time.perf_counter() - started, 1)
    return _json(found)
