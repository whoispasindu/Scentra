# Scentra

Round 2 prototype for the NEXUS 2026 Ideathon (Rotaract Club, University of Moratuwa), Intelligent & Digital Warehouse challenge. Reviewers must be able to run, test and inspect it. The full brief is `SCENTRA_CLAUDE_CODE_PROMPT.md`; the reference prototype is in `reference/` and `reference/prelim/sim.py` is the source of truth for the algorithms.

## What Scentra is

Pheromone-guided, self-healing slotting for an urban warehouse.

- Every pick line deposits pheromone on that SKU's trail score tau.
- Every night all trails evaporate by a fraction rho.
- A budgeted planner makes at most K moves per night, swapping hot SKUs toward dispatch. A swap happens only if the incoming trail beats the occupant's by a threshold theta.
- A digital twin replays real orders to measure walking, and tunes K, rho and theta to maximise net labour hours: walking hours saved minus moves x minutes per move.

The nature lens is ant stigmergy: deposit, evaporation, threshold response and a limited workforce. The analogy breaks where ants move for free and cartons do not, which is why K exists.

## Non-negotiable rules

1. No fabricated numbers. Every figure in the UI, README or reports comes from a run of this code or a cited source. Label assumptions as assumptions.
2. Reproducibility. Seeded RNG everywhere. One command reproduces the benchmark table.
3. Port first, then improve. Milestone 1 reproduces the golden numbers (seed 1: random 534.45, static 409.21, quarterly 346.03, scentra K=5 344.32, K=10 319.62, oracle_month 277.68 metres per order) within 0.5% before any algorithm change. If results differ, report the cause rather than tweaking until they match.
4. No test-set leakage in final results. Final parameters are tuned on year 1 only.
5. Privacy. SKU-level pick counts only. No worker identifiers, no individual performance metrics.
6. Code style: see below.
7. Git. Small, meaningful commits. Never add a `Co-Authored-By: Claude` line or any AI co-author trailer to commit messages.
8. If the spec conflicts with `reference/prelim/sim.py`, follow the code and tell the user about the conflict.

## Repository layout

```
scentra/        python package: config, data, layout, floorplan, locations, routing, pheromone, planner,
                policies, twin, profile, kpi, scenarios, tuning, export, cli, api
experiments/    scenarios.yaml
tests/          unit tests and the golden test
viewer/         React + Vite + TypeScript + three.js (@react-three/fiber)
data/           README only is committed; raw/ and processed/ are git-ignored
reference/      Round 1 material (prelim code, viewer mockups, proposal)
```

Python 3.11+, numpy, pandas, openpyxl, pyarrow, typer, fastapi, uvicorn, scipy, pyyaml, pytest, ruff.

## Model specification (summary)

- Layout: `scentra.layout.Warehouse` (configurable: aisles, bays, levels, sides, spacing, dispatch left/centre/right). Its defaults are the reference layout: 4,800 slots = 20 aisles x 30 bays x 8 slots, pitch 4.0, bay 1.2, cross aisle 2.0, traverse 38.0, dispatch x 38.0, depot offset 3.0. `cost(s) = 2|x - x_dispatch| + y/10`; slot order = `argsort(cost, stable)`.
- Routing: S-shape over the aisles an order touches. Odd aisle counts use the far-aisle return leg.
- Policies (all start 1 Dec 2010, year 1 is before that): random, static, quarterly (re-slot on the first picking day of Mar/Jun/Sep/Dec 2011 ranked by the last 75 picking days), oracle_month (hindsight, monthly), scentra (nightly healing planner).
- New SKUs take a seeded random free slot on first appearance, in ascending SKU index.
- RNG: one `np.random.default_rng(seed)` per run, consumed in this order: random-layout permutation, new-SKU placement, missing-scan drops.
- Pheromone: `tau = (1 - rho) * tau + bincount(lines)` per picking day, year 1 first, then nightly in year 2 followed by `heal()`.
- Defaults: rho 0.02, theta 0.5, K 10. Walking speed 1.0 m/s (assumption).
- Data: UCI Online Retail II (CC BY 4.0). Expected after cleaning: 991,909 lines, 39,516 orders, 4,707 SKUs.

## Code style

- Clean, self-explanatory code with no inline comments. Clear names, type hints, short docstrings on public functions only.
- Python is formatted with ruff (`ruff format`, `ruff check`). TypeScript uses prettier and eslint.
- Prefer prose in README and docs over code comments.

## Commands

```
uv venv --python 3.12 .venv
uv pip install --python .venv/Scripts/python.exe -e ".[dev]"
python -m scentra data fetch           # download, clean, validate counts
python -m scentra benchmark --seeds 1-5
python -m scentra sweep --K 2,5,10,20,40,80
python -m scentra data evidence
python -m scentra check FILE           # any order-lines CSV/XLSX: column mapping + skip report
python -m scentra run FILE --aisles 16 --dispatch left   # own data: static vs quarterly vs Scentra
pytest
ruff check . && ruff format --check .
```

- The replay engine (layout, routing, pheromone, planner, policies, twin, workload, runner) must import with numpy alone, because it runs in the browser through Pyodide. pandas is only for loading data.
- On this Windows machine, run Python through `.venv/Scripts/python.exe -m ...`; Application Control blocks the `scentra.exe` launcher. If a copied venv is blocked, recreate it.
- The build plan and phase status are in `docs/PLAN.md`.
