import typer

from scentra import benchmark as bench
from scentra import data, twin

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
    minutes_per_move: float = typer.Option(5.0, help="Minutes per carton move (assumption)"),
) -> None:
    """Run every policy on the test year and print the benchmark table."""
    workload = twin.build_workload(data.load_processed())
    runs = bench.run_benchmark(workload, bench.parse_seeds(seeds), typer.echo)
    rows = bench.summarise_benchmark(runs, minutes_per_move)
    typer.echo(bench.format_table(rows))
    typer.echo(f"written: {bench.write_benchmark(runs, rows)}")


@data_app.command("clean")
def data_clean() -> None:
    """Rebuild the cleaned parquet from the downloaded workbook."""
    lines = data.build_processed()
    print_counts(data.summarise(lines))


if __name__ == "__main__":
    app()
