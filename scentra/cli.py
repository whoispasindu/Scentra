import typer

from scentra import data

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


@data_app.command("clean")
def data_clean() -> None:
    """Rebuild the cleaned parquet from the downloaded workbook."""
    lines = data.build_processed()
    print_counts(data.summarise(lines))


if __name__ == "__main__":
    app()
