import typer

from scentra import benchmark as bench
from scentra import config, data, runner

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


@data_app.command("clean")
def data_clean() -> None:
    """Rebuild the cleaned parquet from the downloaded workbook."""
    lines = data.build_processed()
    print_counts(data.summarise(lines))


if __name__ == "__main__":
    app()
