import os
import time
from collections.abc import Callable, Sequence
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path

from scentra import config
from scentra.constraints import ConstraintSpec
from scentra.kpi import RunResult
from scentra.layout import DEFAULT_WAREHOUSE, Warehouse
from scentra.twin import NO_SCAN_LOSS, ScanLoss, simulate
from scentra.workload import Workload


@dataclass(frozen=True)
class RunSpec:
    """One simulation to run: a policy, a seed and its settings."""

    label: str
    policy: str
    seed: int
    params: config.PlannerParams = config.DEFAULT_PARAMS
    scan_loss: ScanLoss = NO_SCAN_LOSS
    warehouse: Warehouse = field(default=DEFAULT_WAREHOUSE)
    constraints: ConstraintSpec | None = None


_worker_workload: Workload | None = None


def _load_worker(path: str) -> None:
    global _worker_workload
    _worker_workload = Workload.load(Path(path))


def _run_in_worker(spec: RunSpec) -> tuple[RunSpec, RunResult, float]:
    assert _worker_workload is not None
    return _execute(_worker_workload, spec)


def _execute(workload: Workload, spec: RunSpec) -> tuple[RunSpec, RunResult, float]:
    started = time.perf_counter()
    result = simulate(
        workload,
        spec.policy,
        spec.seed,
        spec.params,
        spec.scan_loss,
        spec.warehouse,
        constraints=spec.constraints,
    )
    return spec, result, time.perf_counter() - started


def default_jobs() -> int:
    return max(1, min(8, (os.cpu_count() or 2) - 1))


def run_specs(
    specs: Sequence[RunSpec],
    workload: Workload,
    workload_file: Path | None = None,
    jobs: int = 1,
    progress: Callable[[str], None] = lambda message: None,
) -> list[RunResult]:
    """Run specs in order of the input; uses worker processes when jobs > 1 and a file is given."""
    results: list[RunResult] = []
    if jobs <= 1 or workload_file is None or len(specs) <= 1:
        for spec in specs:
            spec, result, seconds = _execute(workload, spec)
            progress(f"{spec.label} seed {spec.seed}: {seconds:.1f}s")
            results.append(result)
        return results
    with ProcessPoolExecutor(
        max_workers=jobs, initializer=_load_worker, initargs=(str(workload_file),)
    ) as pool:
        for spec, result, seconds in pool.map(_run_in_worker, specs):
            progress(f"{spec.label} seed {spec.seed}: {seconds:.1f}s")
            results.append(result)
    return results
