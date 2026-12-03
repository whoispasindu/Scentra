import itertools
from collections.abc import Callable
from dataclasses import asdict, dataclass

import numpy as np

from scentra import config, policies
from scentra.kpi import RunResult, walking_hours_saved
from scentra.runner import RunSpec
from scentra.workload import Workload

RHOS = (0.01, 0.02, 0.05, 0.1)
THETAS = (0.25, 0.5, 1.0)
BUDGETS = (2, 5, 10, 20)
RETARGET = (False, True)
TIE_TOLERANCE = 0.02


@dataclass(frozen=True)
class Cell:
    """Mean outcome of one setting over the seeds, measured against static on the same days."""

    rho: float
    theta: float
    budget: int
    retarget: bool
    metres_per_order: float
    moves: float
    walking_hours_saved: float

    def net_hours(self, minutes_per_move: float) -> float:
        return self.walking_hours_saved - self.moves * minutes_per_move / 60

    def params(self) -> config.PlannerParams:
        return config.PlannerParams(
            rho=self.rho, theta=self.theta, budget=self.budget, retarget=self.retarget
        )


def grid_specs(seeds: list[int]) -> list[RunSpec]:
    specs = [RunSpec("static", policies.STATIC, seed) for seed in seeds]
    for rho, theta, budget, retarget in itertools.product(RHOS, THETAS, BUDGETS, RETARGET):
        params = config.PlannerParams(rho=rho, theta=theta, budget=budget, retarget=retarget)
        specs += [RunSpec("grid", policies.SCENTRA, seed, params) for seed in seeds]
    return specs


def evaluate_grid(
    workload: Workload,
    seeds: list[int],
    run: Callable[[Workload, list[RunSpec]], list[RunResult]],
) -> list[Cell]:
    """Run static and every grid setting on the workload; return one Cell per setting."""
    specs = grid_specs(seeds)
    results = run(workload, specs)
    static = {r.seed: r for r in results[: len(seeds)]}
    cells = []
    rest = results[len(seeds) :]
    for index in range(0, len(rest), len(seeds)):
        chunk = rest[index : index + len(seeds)]
        params = specs[len(seeds) + index].params
        cells.append(
            Cell(
                rho=params.rho,
                theta=params.theta,
                budget=params.budget,
                retarget=params.retarget,
                metres_per_order=float(np.mean([r.metres_per_order for r in chunk])),
                moves=float(np.mean([r.moves for r in chunk])),
                walking_hours_saved=float(
                    np.mean([walking_hours_saved(static[r.seed], r) for r in chunk])
                ),
            )
        )
    return cells


def choose(cells: list[Cell], minutes_per_move: float) -> Cell:
    """Highest net labour hours; among settings within 2% of it, the one that walks least."""
    best = max(cells, key=lambda c: c.net_hours(minutes_per_move))
    floor = best.net_hours(minutes_per_move) - TIE_TOLERANCE * abs(best.net_hours(minutes_per_move))
    tied = [c for c in cells if c.net_hours(minutes_per_move) >= floor]
    return min(tied, key=lambda c: (c.metres_per_order, c.moves))


def cell_dict(cell: Cell, minutes_per_move: float) -> dict:
    return {**asdict(cell), "net_labour_hours": cell.net_hours(minutes_per_move)}
