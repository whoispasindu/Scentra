import json
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from scentra import config, policies
from scentra.kpi import RunResult, net_labour_hours
from scentra.twin import Workload, simulate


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


def run_benchmark(
    workload: Workload,
    seeds: list[int],
    progress: Callable[[str], None] = lambda message: None,
) -> dict[str, list[RunResult]]:
    """Run every benchmark entry for every seed."""
    runs: dict[str, list[RunResult]] = {entry.label: [] for entry in BENCHMARK_ENTRIES}
    for entry in BENCHMARK_ENTRIES:
        for seed in seeds:
            started = time.time()
            runs[entry.label].append(simulate(workload, entry.policy, seed, entry.params))
            progress(f"{entry.label} seed {seed}: {time.time() - started:.1f}s")
    return runs


def summarise_benchmark(runs: dict[str, list[RunResult]], minutes_per_move: float) -> list[dict]:
    """Per-entry table rows: seed-1 walking, mean walking, moves and net labour hours."""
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


def write_benchmark(
    runs: dict[str, list[RunResult]],
    rows: list[dict],
    path: Path = config.RESULTS_DIR / "benchmark.json",
) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "walking_speed_mps": config.WALKING_SPEED_MPS,
        "summary": rows,
        "runs": {label: [run.to_dict() for run in results] for label, results in runs.items()},
    }
    path.write_text(json.dumps(payload, indent=1))
    return path
