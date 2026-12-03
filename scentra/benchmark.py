import json
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from scentra import config, policies
from scentra.kpi import RunResult, net_labour_hours, walking_hours_saved
from scentra.runner import RunSpec, run_specs
from scentra.workload import Workload


@dataclass(frozen=True)
class BenchmarkEntry:
    label: str
    policy: str
    params: config.PlannerParams = config.DEFAULT_PARAMS


BENCHMARK_ENTRIES = (
    BenchmarkEntry("random", policies.RANDOM),
    BenchmarkEntry("static", policies.STATIC),
    BenchmarkEntry("quarterly", policies.QUARTERLY),
    BenchmarkEntry("scentra K=5", policies.SCENTRA, config.PlannerParams(budget=5)),
    BenchmarkEntry("scentra K=10", policies.SCENTRA, config.PlannerParams(budget=10)),
    BenchmarkEntry("oracle_month", policies.ORACLE_MONTH),
)


def parse_seeds(text: str) -> list[int]:
    """Parse seed specs such as '1-5', '1,3,7' or '2'."""
    seeds: list[int] = []
    for part in text.split(","):
        if "-" in part:
            low, high = part.split("-")
            seeds.extend(range(int(low), int(high) + 1))
        else:
            seeds.append(int(part))
    return seeds


def parse_numbers(text: str) -> list[float]:
    """Parse comma-separated numbers such as '0.02,0.05'."""
    return [float(part) for part in text.split(",") if part.strip()]


def run_benchmark(
    workload: Workload,
    seeds: list[int],
    workload_file: Path | None = None,
    jobs: int = 1,
    progress: Callable[[str], None] = lambda message: None,
) -> dict[str, list[RunResult]]:
    """Run every benchmark entry for every seed."""
    specs = [
        RunSpec(entry.label, entry.policy, seed, entry.params)
        for entry in BENCHMARK_ENTRIES
        for seed in seeds
    ]
    results = run_specs(specs, workload, workload_file, jobs, progress)
    runs: dict[str, list[RunResult]] = {entry.label: [] for entry in BENCHMARK_ENTRIES}
    for spec, result in zip(specs, results, strict=True):
        runs[spec.label].append(result)
    return runs


def summarise_benchmark(runs: dict[str, list[RunResult]], minutes_per_move: float) -> list[dict]:
    """Per-entry table rows: first-seed walking, mean walking, moves and net labour hours."""
    static_runs = {run.seed: run for run in runs["static"]}
    rows = []
    for label, results in runs.items():
        net = [net_labour_hours(static_runs[r.seed], r, minutes_per_move) for r in results]
        rows.append(
            {
                "policy": label,
                "first_seed": results[0].seed,
                "first_seed_metres_per_order": results[0].metres_per_order,
                "mean_metres_per_order": float(np.mean([r.metres_per_order for r in results])),
                "first_seed_moves": results[0].moves,
                "mean_moves": float(np.mean([r.moves for r in results])),
                "mean_net_labour_hours": float(np.mean(net)),
                "minutes_per_move": minutes_per_move,
                "seeds": [r.seed for r in results],
            }
        )
    return rows


def format_table(rows: list[dict]) -> str:
    first_seed = rows[0]["first_seed"]
    header = (
        f"{'policy':<14}{'seed ' + str(first_seed):>10}{'mean':>10}"
        f"{'moves (seed ' + str(first_seed) + ')':>18}{'moves (mean)':>14}{'net h vs static':>17}"
    )
    lines = [header, "-" * len(header)]
    for row in rows:
        lines.append(
            f"{row['policy']:<14}{row['first_seed_metres_per_order']:>10.2f}"
            f"{row['mean_metres_per_order']:>10.1f}{row['first_seed_moves']:>18,}"
            f"{row['mean_moves']:>14,.0f}{row['mean_net_labour_hours']:>+17,.0f}"
        )
    return "\n".join(lines)


def write_json(payload: dict, name: str) -> Path:
    path = config.RESULTS_DIR / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=1))
    return path


def write_benchmark(runs: dict[str, list[RunResult]], rows: list[dict]) -> Path:
    return write_json(
        {
            "walking_speed_mps": config.WALKING_SPEED_MPS,
            "summary": rows,
            "runs": {label: [run.to_dict() for run in results] for label, results in runs.items()},
        },
        "benchmark.json",
    )


def run_sweep(
    workload: Workload,
    budgets: list[int],
    rhos: list[float],
    thetas: list[float],
    seeds: list[int],
    workload_file: Path | None = None,
    jobs: int = 1,
    progress: Callable[[str], None] = lambda message: None,
) -> dict:
    """Run static plus scentra over a grid of K, rho and theta; return mean results per cell."""
    specs = [RunSpec("static", policies.STATIC, seed) for seed in seeds]
    grid = [(k, rho, theta) for rho in rhos for theta in thetas for k in budgets]
    for k, rho, theta in grid:
        params = config.PlannerParams(rho=rho, theta=theta, budget=k)
        specs += [
            RunSpec(f"K={k} rho={rho} theta={theta}", policies.SCENTRA, seed, params)
            for seed in seeds
        ]
    results = run_specs(specs, workload, workload_file, jobs, progress)
    static = {r.seed: r for r in results[: len(seeds)]}
    cells = []
    for index, (k, rho, theta) in enumerate(grid):
        chunk = results[len(seeds) * (index + 1) : len(seeds) * (index + 2)]
        cells.append(
            {
                "K": k,
                "rho": rho,
                "theta": theta,
                "metres_per_order": float(np.mean([r.metres_per_order for r in chunk])),
                "moves": float(np.mean([r.moves for r in chunk])),
                "walking_hours_saved": float(
                    np.mean([walking_hours_saved(static[r.seed], r) for r in chunk])
                ),
            }
        )
    return {
        "seeds": seeds,
        "static_metres_per_order": float(np.mean([r.metres_per_order for r in static.values()])),
        "cells": cells,
    }


def format_sweep(sweep: dict, minutes_per_move: float) -> str:
    header = f"{'K':>4}{'rho':>7}{'theta':>7}{'walk/order':>12}{'moves':>9}{'net h':>9}"
    lines = [header, "-" * len(header)]
    for cell in sweep["cells"]:
        net = cell["walking_hours_saved"] - cell["moves"] * minutes_per_move / 60
        lines.append(
            f"{cell['K']:>4}{cell['rho']:>7}{cell['theta']:>7}"
            f"{cell['metres_per_order']:>12.1f}{cell['moves']:>9,.0f}{net:>+9,.0f}"
        )
    lines.append(f"static: {sweep['static_metres_per_order']:.1f} m per order, 0 moves")
    return "\n".join(lines)
