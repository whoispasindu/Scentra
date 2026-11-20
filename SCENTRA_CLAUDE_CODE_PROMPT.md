# Scentra — Claude Code kickoff prompt

You are building **Scentra**, our team's Round 2 prototype for the NEXUS 2026 Ideathon (Rotaract Club, University of Moratuwa), Intelligent & Digital Warehouse challenge. Round 2 gives a team of 1–4 undergraduates **two weeks** to deliver a demonstration that reviewers (AI specialists and software engineers) can **run, test and inspect**. Read this whole file before writing code.

## 1. What Scentra is

Pheromone-guided, self-healing slotting for an urban warehouse.

- Every pick line deposits "pheromone" on that SKU's trail score τ.
- Every night all trails evaporate by a fraction ρ.
- A budgeted planner makes at most **K** moves per night, swapping hot SKUs toward dispatch. A swap happens only if the incoming trail beats the occupant's by a threshold θ.
- A digital twin replays real orders to measure walking, and tunes K, ρ and θ to maximise **net labour hours**, defined as walking hours saved minus moves × minutes per move.

The nature lens is ant stigmergy: deposit, evaporation, threshold response and a limited workforce. Where the analogy breaks: ants move for free and cartons don't, which is why K exists.

## 2. Reference material

If a `reference/` folder exists in the repo, use it as the spec:

- `reference/prelim/`: the working preliminary prototype (`load.py`, `evidence.py`, `sim.py`, `summarise.py`, `charts.py`). **`sim.py` is the source of truth for the algorithms.** Port it faithfully before improving anything.
- `reference/viewer/`: HTML mockups (`index.html` is the 3D view; `screens.html?s=route|plan|tuner` gives the other three) plus the export scripts that fed them. Their paths are absolute and need adjusting. Match their look and information design.
- `reference/proposal.pdf`: the Round 1 proposal. The KPIs, scenarios and claims in it are commitments.

## 3. Non-negotiable rules

1. **No fabricated numbers.** Every figure in the UI, README or reports must come from a run of this code or a cited source. Label assumptions as assumptions.
2. **Reproducibility.** Seeded RNG everywhere. One command reproduces the benchmark table.
3. **Port first, then improve.** Milestone 1 must reproduce the golden numbers in §8 within ±0.5% before any algorithm change.
4. **No test-set leakage in final results.** Final parameters are tuned on year 1 only (§9, S8).
5. **Privacy.** Use SKU-level pick counts only. No worker identifiers, no individual performance metrics.
6. **Code style.** Clean, self-explanatory code with **no inline comments**. Clear names, type hints, and short docstrings on public functions only. Python formatted with ruff; TypeScript with prettier/eslint.
7. **Git.** Small, meaningful commits. **Never add a `Co-Authored-By: Claude` line (or any AI co-author trailer) to commit messages.**
8. Before creating anything, write a `CLAUDE.md` at the repo root that summarises §1, §3, §4 and §6, so later sessions keep these rules.

## 4. Repository layout

```
scentra/
  CLAUDE.md
  README.md
  pyproject.toml
  Dockerfile
  .github/workflows/ci.yml
  data/README.md
  reference/
  scentra/
    __init__.py
    config.py
    data.py
    layout.py
    routing.py
    pheromone.py
    planner.py
    policies.py
    twin.py
    kpi.py
    scenarios.py
    tuning.py
    export.py
    cli.py
    api.py
  experiments/
    scenarios.yaml
  tests/
    test_data.py
    test_layout.py
    test_routing.py
    test_pheromone.py
    test_planner.py
    test_golden.py
  viewer/
    package.json
    vite.config.ts
    src/
    public/data/
```

- **Python:** 3.11+, numpy, pandas, openpyxl, pyarrow, typer, fastapi, uvicorn, scipy, pyyaml, pytest, ruff.
- **Viewer:** React, Vite, TypeScript, three.js via @react-three/fiber.

## 5. Data

- Source: **UCI Online Retail II**, CC BY 4.0, https://archive.ics.uci.edu/dataset/502/online+retail+ii (zip contains `online_retail_II.xlsx`, sheets `Year 2009-2010` and `Year 2010-2011`). `scentra data fetch` downloads it into `data/raw/` and caches a cleaned parquet in `data/processed/`. Never commit the dataset.
- Raw rows: 525,461 + 541,910 = **1,067,371**. Assert this.
- Cleaning, in order:
  1. Concatenate both sheets.
  2. Cast `Invoice` and `StockCode` to `str`. The xlsx stores numeric codes as ints, so this step is required.
  3. Parse `InvoiceDate`.
  4. Drop invoices starting with `C`/`c`.
  5. Keep `Quantity > 0` and `Price > 0`.
  6. Keep `StockCode` matching `^\d{5}[A-Za-z]{0,2}$`, then uppercase it.
  7. Drop duplicates on `(Invoice, StockCode)`. The two sheets overlap on 1–9 Dec 2010; this step also removes that overlap.
  8. Add `day = InvoiceDate.normalize()`.
- Expected after cleaning: **991,909 order lines, 39,516 orders, 4,707 SKUs**. Year 1 (`day < 2010-12-01`): 4,055 SKUs, 474,655 lines. Year 2 (`day >= 2010-12-01`): 19,773 orders, 517,254 lines, 305 picking days.
- An order (`Invoice`) is one picking tour. SKU index = position in `np.sort(unique StockCode)`.

## 6. Model specification (port exactly from `reference/prelim/sim.py`)

### Layout

The layout has 4,800 pick slots: 20 aisles × 30 bays × 8 slots per bay (2 sides × 4 levels).

```
AISLES=20, BAYS=30, SLOTS_PER_BAY=8, AISLE_PITCH=4.0, BAY_W=1.2, CROSS=2.0
L_AISLE = 36.0, L_TRAV = 38.0, X_DEPOT = 38.0, DEPOT_OFFSET = 3.0
slot s: aisle a = s // 240, bay b = (s // 8) % 30, k = s % 8, side = k // 4, level = k % 4
x = a * 4.0, y = (b + 0.5) * 1.2
cost(s) = 2 * |x - X_DEPOT| + y / 10
SLOT_ORDER = argsort(cost, stable)
```

### Routing (S-shape)

For the set of slots in one order:

```
aisles = unique aisle ids, n = count
horiz = |X_DEPOT - xmin| + (xmax - xmin) + |xmax - X_DEPOT| + 2 * DEPOT_OFFSET
vert  = n * L_TRAV                                  if n even
      = (n - 1) * L_TRAV + 2 * (yfar + CROSS / 2)   if n odd
yfar  = max y among picks in the highest-numbered aisle visited
distance = horiz + vert
```

### Assignment helper

`full_assign(ranked_skus, reserve_frac)`:

- Reserve `round(4800 * reserve_frac)` positions of `SLOT_ORDER`, at indices `linspace(0, 4799, n_res).round()`. These stay free, spread across slot qualities.
- Assign the ranked SKUs to the remaining slots in order.
- `reserve_frac` defaults to `1 - |year-1 SKUs| / 4800`.

### Policies

All policies start on 1 Dec 2010.

- **random:** a seeded permutation; year-1 SKUs take the first slots.
- **static:** rank year-1 SKUs by year-1 line count (descending, stable sort). Ties keep the order of first appearance in year 1 (`y1.si.unique()`). Then `full_assign`. The layout never changes.
- **quarterly:** start from the static layout. On the first picking day of Mar, Jun, Sep and Dec 2011, run `full_assign` again, ranked by line counts over the last 75 picking days. Moves = SKUs whose slot changed.
- **oracle_month:** an upper bound that uses hindsight. On the first picking day of each month, run `full_assign` ranked by that month's actual counts.
- **scentra:** start from the static layout and run the nightly healing planner.
- **New SKUs** (no slot yet): on first appearance, take a seeded random free slot via `rng.choice(sorted free slots)`, processing each day's new SKUs in ascending SKU index. Every policy uses this rule.
- **RNG:** one `np.random.default_rng(seed)` per run, consumed in this order: random-layout permutation, new-SKU placement, missing-scan drops. Keep this order or the golden numbers will drift.

### Pheromone

```
tau = 0; for each year-1 picking day: tau = (1 - rho) * tau + bincount(lines)
for scentra, after each year-2 day's picks: tau = (1 - rho) * tau + bincount(lines); then heal()
```

### Healing planner

`heal()` makes one nightly pass:

1. `v[s]` = τ of slot s's occupant, or 0 if the slot is empty.
2. Candidates: SKUs that have a slot and τ > 0.5.
3. Target for SKU i: the best-quality slot (in `SLOT_ORDER`) whose `v < τ_i / (1 + θ)`. Implementation: `cummin(v[SLOT_ORDER])` plus `searchsorted`.
4. Keep candidates where `cost(current) - cost(target) > 1.0`.
5. Score: `benefit = (τ_i - v[target]) * (cost(current) - cost(target))`.
6. Walk candidates in descending benefit. Skip a candidate if:
   - the budget is used up;
   - its target slot or current slot was already used tonight;
   - the SKU, or the target's occupant, already moved tonight;
   - `τ_i <= (1 + θ) * τ_occupant`;
   - its move cost does not fit in the remaining budget.

   Move cost is 1 if the target is empty and 2 for a swap.
7. Apply the move. The occupant takes SKU i's old slot.

### Day loop (year 2)

For each picking day:

1. Do any scheduled full re-slot (quarterly or oracle).
2. Place new SKUs.
3. Route every order with the current layout and accumulate distance.
4. If the policy is scentra: update τ, then `heal()`.

KPIs: walking per order (m), total km, total moves, monthly walking per order.

### Default parameters

`rho=0.02`, `theta=0.5`, `K=10`. Walking speed is 1.0 m/s (assumption).

## 7. CLI

- `scentra data fetch | clean | evidence`
- `scentra benchmark --seeds 1-5` prints the §8 table and writes `results/benchmark.json`
- `scentra sweep --K 2,5,10,20,40,80 --rho 0.02 --seeds 1-5`
- `scentra scenarios --all` runs S1–S8 from `experiments/scenarios.yaml` and prints pass/fail
- `scentra tune --train 2009-12-01:2010-05-31 --validate 2010-06-01:2010-11-30`
- `scentra export-viewer --out viewer/public/data`
- `scentra serve` starts the FastAPI app (optional what-if and CSV upload)

## 8. Golden numbers (milestone 1 acceptance)

Test year Dec 2010 – Dec 2011. Walking is metres per order.

| Policy | Seed 1 | Mean of seeds 1–5 | Moves |
|---|---|---|---|
| random | 534.45 | – | 0 |
| static | 409.21 | 408.2 | 0 |
| quarterly | 346.03 | 347.8 | 21,065 |
| scentra K=5 | 344.32 | 341.0 | ≈1,340 |
| scentra K=10 | 319.62 | 318.7 | ≈2,824 |
| oracle_month | 277.68 | – | 53,718 |

Sweep (ρ = 0.02, θ = 0.5, means of seeds 1–5):

| K | Walking per order | Moves |
|---|---|---|
| 2 | 357.7 | 541 |
| 20 | 309.1 | 5,111 |
| 40 | 304.5 | 8,705 |
| 80 | 304.0 | 11,213 |

Net labour hours vs static at 5 min per move: K=5 +258, K=10 +256, quarterly −1,423.

`tests/test_golden.py` asserts the seed-1 values within ±0.5%. Small differences can appear because the reference run used a CSV export of the xlsx. If yours differ, report the cause rather than tweaking until they match.

## 9. Round 2 features (after the golden test passes)

1. **Constraints:** seeded tags with 5% cold-chain SKUs (cold zone = aisles 1–2) and 10% heavy SKUs (levels 1–2 only). All policies must respect them. Report constrained and unconstrained results separately.
2. **Scout deposit:** new SKUs start with a small τ (tunable).
3. **Seasonal memory variant:** `τ_eff = τ + β · (last year's trail for the next 14 days)`. Report whether it helps; keep it only if it does.
4. **Auto-tuner:** grid over ρ ∈ {0.01, 0.02, 0.05, 0.1}, θ ∈ {0.25, 0.5, 1.0}, K ∈ {2, 5, 10, 20}. Objective: net labour hours for a given minutes-per-move. Tie rule: if two options are within 2%, prefer the one with lower walking.
5. **Gap check:** on a 200-SKU, 200-slot sub-problem, compare the planner's result with an exact `scipy.optimize.linear_sum_assignment` minimising Σ τ·cost.
6. **Missing scans:** drop pick lines from the pheromone input only (never from routing). Two modes: random (10–30%) and biased (50% of lines for SKUs located in aisles 1–5).

Scenarios (`experiments/scenarios.yaml`) with pass criteria:

| ID | Scenario | Pass if |
|---|---|---|
| S1 | Full test year | Walking ≥15% below static |
| S2 | Sep–Nov 2011 | Peak walking ≥20% below static |
| S3 | Sudden hit: synthetic surge on a cold SKU from a set date, labelled synthetic | Reaches the best 10% of slots within 7 picking days |
| S4 | New SKUs (652 SKUs first seen in year 2) | Their walking share is no worse than under static |
| S5 | Missing scans, random and biased | ≤2% degradation |
| S6 | Move cost 2, 5, 10, 20 min with auto-tuned K | Net labour ≥ 0 at every move cost |
| S7 | Constraints | Zero violations |
| S8 | Tune on year 1 only, test once on year 2 | Report the out-of-sample result honestly, even if it is lower |

## 10. Viewer (React + Vite + TS + three.js)

Four tabs, matching `reference/viewer` and the proposal's Figures 5–8.

### 1. 3D

- Two stacked panels (static vs Scentra).
- 4,800 slots as one `InstancedMesh` per panel, coloured by trail bin. Dispatch slab at the front centre.
- Timeline slider and play control from Dec 2010 to Dec 2011.
- KPI cards: walking per order this month for both layouts, walking saved %, moves tonight, net hours year to date, moves this year.
- Tonight's move list.

### 2. Top-down

- Both layouts as 2D grids.
- One real order routed with S-shape on each; show distances and aisles entered. Pick a representative order per day: 12–20 lines, with its reduction closest to that day's average reduction.
- The day's average reduction across all orders.

### 3. Move plan

- Tonight's swaps: product moving in, trail, from → to, the partner product taking the old slot, moves, status.
- A mini map with numbered arrows.
- Checks that are actually computed: within budget, threshold met, no product moved twice.

### 4. What-if

- Controls: minutes per move, ρ, θ.
- Chart: net labour hours vs K for 2, 5 and 10 minutes per move.
- Recommendation card and K table.
- Compute net hours in the browser from precomputed walking-hours-saved and moves per (K, ρ, θ), so the hosted demo needs no backend.

### Data contract (written by `export-viewer`)

`public/data/index.json` holds:
- meta: layout constants, dates, bin edges `[2, 10, 37, 98, 200]`
- the what-if grid
- monthly KPIs

`public/data/days/YYYY-MM-DD.json` holds:
- `static_bins` and `trail_bins`: 4,800-character strings, one char per slot, `0`–`5` for the trail bin or `-` for empty
- `kpi`
- `moves`
- `route_order`: id, lines, path points and pick points for both layouts, distances, aisles entered

### Design tokens

| Token | Value |
|---|---|
| Background | `#f5f5f3` |
| Panels | `#ffffff` |
| Border | `#e4e3df` |
| Ink | `#14171c` |
| Secondary ink | `#5b5e66` |
| Accent | `#2a78d6` |
| Route | `#eb6834` |
| Good | `#0f7a3d` |
| Trail ramp | `#e3e7ee #cde2fb #9ec5f4 #5598e7 #256abf #0d366b` |
| Empty slot | `#f1f0ed` |

Font: Inter. Rounded 12px cards, no gradients, no decoration.

Deploy the viewer as a static site (GitHub Pages or Vercel) and link it in the README.

## 11. Quality bar

- Unit tests:
  - routing: hand-calculated cases for even and odd aisle counts, and a single pick
  - pheromone: evaporation half-life
  - planner invariants: one SKU per slot, ≤K moves, every swap meets θ, no SKU moved twice, constraints respected
  - data: row counts
  - golden test
- CI (GitHub Actions): ruff and pytest on a small cached fixture. Run the golden test locally, or in CI behind a flag if the dataset is cached.
- Dockerfile: `docker run scentra benchmark` works on a clean machine.
- README:
  - one-command quickstart
  - what each screen proves
  - an assumptions table (layout, 1.0 m/s, minutes per move, synthetic tags)
  - limitations: simulation only, no congestion, replenishment, slot sizes or batching
  - data licence
  - AI-tool declaration
- Full benchmark runtime target: under 2 minutes on a laptop. Profile before optimising.

## 12. Plan (14 days)

| Days | Work |
|---|---|
| 1–2 | Repo, `CLAUDE.md`, data pipeline and checks, layout and routing with tests |
| 3–4 | Port policies, pheromone, planner and twin; golden test passes; `benchmark` and `sweep` CLI |
| 5–6 | Constraints, scout deposit, missing-scan modes, scenarios S1–S7 |
| 7 | Freeze the core; internal demo |
| 8–9 | Auto-tuner, S8 out-of-sample, gap check, seasonal-memory experiment |
| 10–11 | `export-viewer`, viewer tabs 3D and Top-down |
| 12 | Move plan and What-if tabs, static deploy |
| 13 | Docker, README, results report (`results/REPORT.md` generated from JSON) |
| 14 | Dry run by someone outside the team using only the README; buffer |

## 13. Start now

1. Create the repo skeleton and `CLAUDE.md`.
2. Implement `data.py` (fetch and clean) with the §5 assertions. Run it and show me the counts.
3. Implement `layout.py` and `routing.py` with unit tests.
4. Port the policies, pheromone, planner and twin, then run `scentra benchmark --seeds 1`. Compare against §8 and stop for my review.

Work in small steps. After each step, show the command you ran and its output. If anything in this spec conflicts with `reference/prelim/sim.py`, follow the code and tell me about the conflict.
