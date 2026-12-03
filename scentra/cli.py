import json
from pathlib import Path

import typer

from scentra import benchmark as bench
from scentra import config, data, evidence, export, orders, runner, scenarios, tuning
from scentra.custom import run_custom, start_notes
from scentra.floorplan import FloorPlan, Layout
from scentra.layout import DISPATCH_POSITIONS, Warehouse
from scentra.locations import read_locations

app = typer.Typer(
    help="Scentra: pheromone-guided slotting for an urban warehouse", no_args_is_help=True
)
data_app = typer.Typer(help="Dataset commands", no_args_is_help=True)
app.add_typer(data_app, name="data")


def print_counts(counts: dict[str, int]) -> None:
    for key, value in counts.items():
        typer.echo(f"{key:>14}: {value:,}")


@data_app.command("fetch")
def data_fetch(force: bool = typer.Option(False, help="Download again even if cached")) -> None:
    """Download the dataset, clean it and cache the parquet."""
    workbook = data.fetch_dataset(force=force)
    typer.echo(f"workbook: {workbook}")
    lines = data.build_processed(workbook)
    typer.echo(f"cached: {data.processed_path()}")
    print_counts(data.summarise(lines))


@app.command("benchmark")
def benchmark_command(
    seeds: str = typer.Option("1-5", help="Seeds such as 1-5 or 1,3"),
    minutes_per_move: float = typer.Option(
        config.MINUTES_PER_MOVE, help="Minutes per carton move (assumption)"
    ),
    jobs: int = typer.Option(runner.default_jobs(), help="Parallel worker processes"),
) -> None:
    """Run every policy on the test year and print the benchmark table."""
    workload = data.load_workload()
    runs = bench.run_benchmark(
        workload, bench.parse_seeds(seeds), data.workload_path(), jobs, typer.echo
    )
    rows = bench.summarise_benchmark(runs, minutes_per_move)
    typer.echo(bench.format_table(rows))
    typer.echo(f"written: {bench.write_benchmark(runs, rows)}")


@app.command("sweep")
def sweep_command(
    budgets: str = typer.Option("2,5,10,20,40,80", "--K", help="Moves per night"),
    rho: str = typer.Option("0.02", help="Fade rates"),
    theta: str = typer.Option("0.5", help="Thresholds"),
    seeds: str = typer.Option("1-5", help="Seeds such as 1-5"),
    minutes_per_move: float = typer.Option(
        config.MINUTES_PER_MOVE, help="Minutes per carton move (assumption)"
    ),
    jobs: int = typer.Option(runner.default_jobs(), help="Parallel worker processes"),
) -> None:
    """Sweep the move budget K (and optionally rho, theta) against the static layout."""
    workload = data.load_workload()
    sweep = bench.run_sweep(
        workload,
        [int(k) for k in bench.parse_numbers(budgets)],
        bench.parse_numbers(rho),
        bench.parse_numbers(theta),
        bench.parse_seeds(seeds),
        data.workload_path(),
        jobs,
        typer.echo,
    )
    typer.echo(bench.format_sweep(sweep, minutes_per_move))
    typer.echo(f"written: {bench.write_json(sweep, 'sweep.json')}")


@data_app.command("evidence")
def data_evidence() -> None:
    """Summarise demand skew, seasonality and new products; writes results/evidence.json."""
    found = evidence.demand_evidence(data.load_processed())
    for line in evidence.format_evidence(found):
        typer.echo(line)
    typer.echo(f"written: {bench.write_json(found, 'evidence.json')}")


@data_app.command("clean")
def data_clean() -> None:
    """Rebuild the cleaned parquet from the downloaded workbook."""
    lines = data.build_processed()
    print_counts(data.summarise(lines))


def resolve_columns(
    table_headers: list[str],
    order_id: str | None,
    sku: str | None,
    date: str | None,
    quantity: str | None,
    name: str | None,
) -> orders.ColumnMap:
    guess = orders.guess_columns(table_headers)
    chosen = {
        "order_id": order_id or guess["order_id"],
        "sku": sku or guess["sku"],
        "date": date or guess["date"],
    }
    missing = [field for field, column in chosen.items() if column is None]
    if missing:
        raise typer.BadParameter(
            f"could not find columns for {', '.join(missing)}; "
            f"pass --{missing[0].replace('_', '-')}"
        )
    return orders.ColumnMap(
        order_id=chosen["order_id"],
        sku=chosen["sku"],
        date=chosen["date"],
        quantity=quantity or guess["quantity"],
        name=name or guess["name"],
    )


CUSTOM_OUT = config.RESULTS_DIR / "custom"
ORDER_ID = typer.Option(None, "--order-id", help="Column holding the order id")
SKU = typer.Option(None, help="Column holding the product code")
DATE = typer.Option(None, help="Column holding the order date")
QUANTITY = typer.Option(None, help="Column holding the quantity (optional)")
NAME = typer.Option(None, help="Column holding the product name (optional)")
DAYFIRST = typer.Option(False, help="Dates are written day first, e.g. 31/12/2025")


def load_upload(
    path: Path,
    order_id: str | None,
    sku: str | None,
    date: str | None,
    quantity: str | None,
    name: str | None,
    dayfirst: bool,
) -> tuple[orders.ColumnMap, "orders.pd.DataFrame", orders.CheckReport]:
    table = orders.read_table(path, path.name)
    columns = resolve_columns(list(table.columns), order_id, sku, date, quantity, name)
    lines, report = orders.load_orders(table, columns, orders.CleaningRules(dayfirst=dayfirst))
    return columns, lines, report


@app.command("scenarios")
def scenarios_command(
    all_scenarios: bool = typer.Option(False, "--all", help="Run every scenario"),
    only: str = typer.Option("", help="Comma-separated ids, e.g. N1,X1"),
    jobs: int = typer.Option(runner.default_jobs(), help="Parallel worker processes"),
) -> None:
    """Run the normal, stress and exception scenarios; prints pass/fail and writes
    results/scenarios.json."""
    ids = [i.strip() for i in only.split(",") if i.strip()] or None
    if not all_scenarios and ids is None:
        raise typer.BadParameter("pass --all or --only")
    found = scenarios.run_scenarios(data.load_workload(), ids, jobs, typer.echo)
    typer.echo(f"{'id':<4}{'type':<11}{'result':<6} title")
    for item in found["scenarios"]:
        verdict = scenarios.verdict(item["passed"])
        typer.echo(f"{item['id']:<4}{item['type']:<11}{verdict:<6} {item['title']}")
    name = "scenarios.json" if ids is None else f"scenarios_{'_'.join(ids)}.json"
    typer.echo(f"written: {bench.write_json(found, name)}")


@app.command("tune")
def tune_command(
    validate: str = typer.Option(
        "2010-06-01:2010-12-01", help="Validation replay FROM:TO (TO exclusive); history before"
    ),
    minutes_per_move: float = typer.Option(config.MINUTES_PER_MOVE),
    seeds: str = typer.Option("1-5", help="Seeds such as 1-5"),
    jobs: int = typer.Option(runner.default_jobs(), help="Parallel worker processes"),
) -> None:
    """Grid-search rho, theta, K and re-targeting on year 1 only; writes results/tuning.json."""
    start, end = validate.split(":")
    workload = data.load_window_workload(start, end)
    ctx = scenarios.Context(workload, bench.parse_seeds(seeds), minutes_per_move, jobs)
    cells = tuning.evaluate_grid(workload, ctx.seeds, ctx.run)
    chosen = tuning.choose(cells, minutes_per_move)
    ranked = sorted(cells, key=lambda c: -c.net_hours(minutes_per_move))
    typer.echo(f"{'K':>4}{'rho':>7}{'theta':>7}{'retarget':>10}{'walk':>8}{'moves':>8}{'net h':>8}")
    for cell in ranked[:10]:
        typer.echo(
            f"{cell.budget:>4}{cell.rho:>7}{cell.theta:>7}{str(cell.retarget):>10}"
            f"{cell.metres_per_order:>8.1f}{cell.moves:>8,.0f}"
            f"{cell.net_hours(minutes_per_move):>+8,.0f}"
        )
    typer.echo(f"chosen (tie rule: within 2% of best net, least walking): {chosen}")
    payload = {
        "history_until": start,
        "validation": [start, end],
        "minutes_per_move": minutes_per_move,
        "seeds": ctx.seeds,
        "chosen": tuning.cell_dict(chosen, minutes_per_move),
        "cells": [tuning.cell_dict(c, minutes_per_move) for c in cells],
    }
    typer.echo(f"written: {bench.write_json(payload, 'tuning.json')}")


VIEWER_DATA = config.ROOT / "viewer" / "public" / "data"


@app.command("export-viewer")
def export_viewer_command(
    out: Path = typer.Option(VIEWER_DATA, help="Folder the web app reads"),
    seeds: str = typer.Option(
        "1-5", help="Seeds for the what-if grid; the first drives the replay"
    ),
    sample: bool = typer.Option(False, help="Also rebuild the Run tab sample from the workbook"),
    jobs: int = typer.Option(runner.default_jobs(), help="Parallel worker processes"),
) -> None:
    """Write the web app's data: index.json, one file per day, scenarios and the engine bundle."""
    plan = scenarios.load_scenarios()
    params = config.PlannerParams(**plan["planner"])
    ctx = scenarios.Context(data.load_workload(), bench.parse_seeds(seeds), 5.0, jobs)
    out.mkdir(parents=True, exist_ok=True)
    index = export.export_viewer(ctx.workload, out, params, ctx.seeds, ctx.run, progress=typer.echo)
    found = config.RESULTS_DIR / "scenarios.json"
    if found.exists():
        (out / "scenarios.json").write_text(found.read_text())
    typer.echo(f"engine bundle: {export.write_engine_bundle(out)}")
    window = next(s for s in plan["scenarios"] if s["kind"] == "out_of_sample")
    validation = data.load_window_workload(window["validate_from"], window["validate_to"])
    for path in export.write_scenario_data(ctx.workload, validation, out):
        typer.echo(f"scenario data: {path}")
    if sample or not (out / "sample_orders.csv.gz").exists():
        typer.echo(f"sample: {export.write_sample(data.load_raw(), out)}")
    typer.echo(f"days: {len(index['dates'])}, written to {out}")


@app.command("check")
def check_command(
    path: Path,
    order_id: str | None = ORDER_ID,
    sku: str | None = SKU,
    date: str | None = DATE,
    quantity: str | None = QUANTITY,
    name: str | None = NAME,
    dayfirst: bool = DAYFIRST,
) -> None:
    """Check an order-lines file: column mapping, rows kept and rows skipped."""
    columns, _, report = load_upload(path, order_id, sku, date, quantity, name, dayfirst)
    for field, column in vars(columns).items():
        typer.echo(f"{field:>9} <- {column}")
    for line in report.summary_lines():
        typer.echo(line)


@app.command("run")
def run_command(
    path: Path,
    order_id: str | None = ORDER_ID,
    sku: str | None = SKU,
    date: str | None = DATE,
    quantity: str | None = QUANTITY,
    name: str | None = NAME,
    dayfirst: bool = DAYFIRST,
    split: str | None = typer.Option(None, help="First test day, YYYY-MM-DD (default: median)"),
    aisles: int = typer.Option(20),
    bays: int = typer.Option(30, help="Bays per aisle"),
    levels: int = typer.Option(4),
    sides: int = typer.Option(2, help="Rack faces per aisle: 1 or 2"),
    aisle_pitch: float = typer.Option(4.0, help="Metres between aisle centres"),
    bay_width: float = typer.Option(1.2, help="Metres per bay"),
    dispatch: str = typer.Option("centre", help=f"One of {', '.join(DISPATCH_POSITIONS)}"),
    plan: Path | None = typer.Option(
        None, help="Floor plan JSON drawn in the app; replaces the rectangle options"
    ),
    locations: Path | None = typer.Option(
        None,
        help="CSV of where products sit today (code, location, optional fixed); every policy "
        "starts there and fixed products never move",
    ),
    budget: int = typer.Option(10, "--K", help="Moves per night"),
    rho: float = typer.Option(0.02, help="Nightly fade rate"),
    theta: float = typer.Option(0.5, help="Swap threshold"),
    minutes_per_move: float = typer.Option(config.MINUTES_PER_MOVE),
    seed: int = typer.Option(1),
    out: Path = typer.Option(CUSTOM_OUT, help="Output folder"),
) -> None:
    """Simulate your own orders and warehouse: static vs quarterly vs Scentra, plus tonight's
    move list."""
    _, lines, report = load_upload(path, order_id, sku, date, quantity, name, dayfirst)
    for line in report.summary_lines():
        typer.echo(line)
    warehouse: Layout = (
        FloorPlan.from_dict(json.loads(plan.read_text(encoding="utf-8")))
        if plan
        else Warehouse(
            aisles=aisles,
            bays=bays,
            levels=levels,
            sides=sides,
            aisle_pitch=aisle_pitch,
            bay_width=bay_width,
            dispatch=dispatch,
        )
    )
    params = config.PlannerParams(rho=rho, theta=theta, budget=budget)
    start = None
    if locations:
        labels = [warehouse.label(slot) for slot in range(warehouse.n_slots)]
        found = read_locations(locations.read_text(encoding="utf-8-sig"), labels)
        typer.echo(
            f"locations: {len(found.spec.slots):,} placed, {len(found.spec.fixed):,} fixed, "
            f"{found.problem_count:,} lines skipped"
        )
        for problem in found.problems[:10]:
            typer.echo(f"  {problem}")
        start = found.spec
    result = run_custom(
        lines, warehouse, params, split, seed, minutes_per_move, report, start=start
    )
    for note in start_notes(result.start) if result.start else []:
        typer.echo(note)
    typer.echo(f"learn before {result.split_date}, replay to {result.tonight_date} (simulated)")
    typer.echo(f"{'policy':<11}{'walk/order':>11}{'saved':>8}{'moves':>9}{'net h':>9}")
    typer.echo(f"walking saved and net hours are versus {result.baseline}")
    for row in result.summary():
        typer.echo(
            f"{row['policy']:<11}{row['metres_per_order']:>11.1f}"
            f"{row['walking_saved_pct']:>7.1f}%{row['moves']:>9,}{row['net_labour_hours']:>+9,.0f}"
        )
    out.mkdir(parents=True, exist_ok=True)
    (out / "comparison.json").write_text(json.dumps(result.to_dict(), indent=1))
    (out / "moves_tonight.csv").write_text(result.move_list_csv())
    typer.echo(f"tonight's moves: {len(result.tonight)} written to {out / 'moves_tonight.csv'}")


if __name__ == "__main__":
    app()
