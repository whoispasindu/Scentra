# Scentra build plan: Round 2

Source of truth: the NEXUS 2026 Round 2 Brief (Develop: Build & Validate) plus `SCENTRA_CLAUDE_CODE_PROMPT.md`. Where they differ, the official brief wins.

## What Round 2 actually asks for

| Item | Requirement | What it means for us |
|---|---|---|
| Deadline | **Mon 14 Dec 2026, 11:59 PM**. No late entries. | 13 working days from Wed 2 Dec. We aim to submit on 14 Dec morning. |
| 01 Technical report | One PDF, **≤ 5 pages** excluding references, six fixed sections | Written from `results/*.json`, so every number traces to a run |
| 02 Working prototype | One link plus a short README (link and any login). Best: a **hosted demo that opens in a browser**. Evaluators will not install anything. | The hosted web app *is* the prototype. CLI and Docker are for reproducibility, not for evaluators. |
| 03 Demo video | **≤ 5 min** screen recording with voice, uploaded as a file | Most weight goes to the prototype running live, plus normal and stress test results |
| Submission | One Google Drive folder, "Anyone with the link can view", sent through the portal | The team does this; the checklist is in Phase 6 |
| Must show | The core mechanism **runs for real**. A clickable UI alone fails. A real workflow: **inputs → processing → outputs**. | The engine must run in the hosted demo on user inputs, not only replay stored JSON |
| Testing | **Two scenarios**, normal and stress or exception. Each records **input, baseline, result and metric** with its limits. | A Tests tab and a report section built from one `results/scenarios.json` |
| Integrity | Label simulated data and assumptions. Simulated results are **not** real-world savings. No unsupported % claims. | Every KPI in the UI and report says "simulated on real orders" |

### Rubric and where our effort goes

| Criterion | Marks | Our main lever |
|---|---|---|
| Working prototype (core mechanism) | **30** | Hosted app that runs the twin and planner live on inputs the evaluator chooses, including **their own warehouse and order data** ("Handles inputs and outputs … more complete solutions score higher") |
| Testing and results vs baseline | **20** | Normal and stress scenarios against static ABC and quarterly baselines, reproducible with one command |
| Technical approach and justification | 15 | Architecture diagram, why a decaying trail beats a forecaster here, gap to the exact optimum |
| Problem understanding and validation | 10 | Evidence from the data plus any interviews since Round 1 *(team input needed)* |
| Nature-inspired design | 10 | Ant stigmergy mapping and where it breaks (already strong in Round 1) |
| Feasibility, KPIs and impact | 10 | 2–4 KPIs (baseline, target, assumption), five-model snapshot, integration via CSV |
| Integrity, disclosure and clarity | 5 | Declarations, licences, member roles, privacy note |

## Architecture

```
UCI Online Retail II ─► scentra.data (pandas) ─► order_lines.parquet ─► compact workload (npz)
                                                                          │
                  ┌───────────────────────────────────────────────────────┤
                  ▼                                                       ▼
   scentra engine (numpy only)                              Experiments (CLI, reproducible)
   layout · routing · pheromone · planner ·                 benchmark · sweep · scenarios ·
   policies · twin · constraints · scenarios                tuner (year 1 only) · gap check
                  │                                                       │
     ┌────────────┴──────────────┐                                        ▼
     ▼                           ▼                             results/*.json ─► report numbers
  export-viewer             Pyodide (same Python                        
  precomputed year          package, in the browser)                    
     │                           │                                      
     ▼                           ▼                                      
  Hosted web app (React · Vite · TS · three.js), static, no server
  Explore: 3D · Top-down · Move plan · What-if   (instant, precomputed)
  Run:     bring your own warehouse: layout form + orders CSV (+ optional locations,
           product rules, blocked areas) → learn/test split, settings, stress options
           → engine runs live in the browser (data never leaves the device)
           → static vs quarterly vs Scentra on their data + tonight's move list (CSV)
  Tests:   normal and stress scenarios: input · baseline · result · metric
```

**Key decision:** the hosted demo runs the **same tested Python engine** in the browser through Pyodide. It needs no server, so it can't go to sleep on judging day. Because the code is the same, the golden test also covers the demo. The fallback, if load time is unacceptable (over ~15 s), is a TypeScript port of the replay loop, checked against the golden numbers.

## Scenarios (the brief's "two scenarios", done properly)

Baselines run on the same data: the **static ABC layout** (a simple heuristic) and **quarterly full re-slot** (common manual practice). The oracle is an upper bound only.

| ID | Type | Input | Metric and pass rule |
|---|---|---|---|
| N1 | **Normal** | Full test year, Dec 2010–Dec 2011, 19,773 real orders | Walking per order ≥ 15% below static; moves vs quarterly; net labour hours |
| N2 | Normal (peak) | Sep–Nov 2011 | Peak walking ≥ 20% below static |
| X1 | **Stress: +30% orders** | Each day's real orders plus 30% extra, re-sampled with a seed and labelled synthetic | Still beats both baselines; net hours reported |
| X2 | **Exception: bad scan data** | 10/20/30% random missing scans, and 50% biased to aisles 1–5 (pheromone input only) | ≤ 2% degradation vs clean data |
| X3 | **Exception: blocked aisle** | One aisle near dispatch closed for 14 picking days in Nov, labelled synthetic | Planner evacuates hot SKUs within budget; walking recovers within N days; zero picks from the blocked aisle |
| X4 | **Exception: missing stock record / new products** | 652 SKUs first seen in year 2 with no slot | New-SKU walking no worse than static; scout deposit effect |
| X5 | Sudden hit | Synthetic surge on one cold-chain SKU | Reaches the best 10% of its allowed slots within 7 picking days |
| C1 | Safety constraints | 5% cold-chain (aisles 1–2), 10% heavy (levels 1–2), synthetic tags | **Zero violations** in every policy |
| T1 | Move-cost sensitivity | 2, 5, 10, 20 min per move with auto-tuned K | Net labour ≥ 0 at every cost |
| T2 | Out-of-sample | Tune ρ, θ, K on year 1 only, test once on year 2 | Reported as is, next to the in-sample result |

The report and video lead with **N1 (normal)** and **X1 plus X2 (stress and exception)**, as the brief asks. The rest strengthen the Tests tab.

## Phases and dates

### Phase 0: Foundation ✅ done

The data pipeline, a faithful port of `sim.py`, and the golden numbers (seed 1 to two decimals, 5-seed means), with 38 tests.

### Phase 1: Engine hardening (Wed 2 – Thu 3 Dec) ✅ done 3 Dec

- Recreate the venv at the new repo path (`Desktop/Projects/Scentra`). The copied one points at the old OneDrive path, and Windows Application Control blocks its `python.exe`.
- **Configurable warehouse.** Replace the fixed layout constants with a `Warehouse` object: aisles, bays, levels, sides, aisle pitch, bay width, cross-aisle width, and dispatch at front-left, front-centre or front-right. Cost, `SLOT_ORDER`, routing, labels and the reserve all derive from it. The defaults equal today's constants, so the golden test must still pass unchanged.
- **Generic data input.** `load_orders(table, column_map)` accepts any order-lines table (order id, SKU, date, with optional quantity and name). It applies the same cleaning rules where they make sense and returns a check report: rows, orders, SKUs and days kept, and rows skipped with the reason for each. The UCI path becomes one caller of it.
- Split the engine so the replay loop needs **numpy only**, with no pandas or Timestamps. Workload preparation stays in pandas and writes a compact `workload.npz`. The golden test must still pass. This is what makes the Pyodide demo possible.
- An event hook records nightly moves, placements and per-order distances (for the export and the move plan).
- `scentra sweep` and `scentra data evidence`. Parallel runs. CI with ruff and pytest on a small fixture.
- **Exit:** the golden and sweep numbers are unchanged, CI is green, and the engine imports with numpy alone.
- **Result:**
  - Golden, sweep and evidence numbers reproduce exactly; 74 tests pass.
  - The full 5-seed benchmark takes 4 s, down from 13 s.
  - `scentra check` and `scentra run` work on a renamed, day-first CSV with a 16-aisle, left-dispatch layout.
  - CI cannot run yet because there is no GitHub remote.
- **Spec conflict:** `sim.py` also re-slots quarterly on the first picking day after 15 Dec 2010, not only in Mar, Jun, Sep and Dec 2011 as the brief says. We follow the code, as rule 8 requires. That extra December re-slot is part of the 21,065 quarterly moves.

### Phase 2: Scenarios and tuning (Fri 4 – Sun 6 Dec) ✅ done 3 Dec

- Constraints mask (cold-chain, heavy, blocked slots) applied in `full_assign`, new-SKU placement and the planner's target search.
- Synthetic generators: +30% orders, blocked aisle, surge. Each is seeded and flagged `synthetic`.
- Missing-scan modes, scout deposit, auto-tuner (with the tie rule), T2 out-of-sample, and the 200-SKU gap check against `linear_sum_assignment`.
- `experiments/scenarios.yaml` and `scentra scenarios --all` write `results/scenarios.json`. Each scenario records **input, baseline, result, metric and limits** in exactly the brief's format.
- **Exit:** every scenario prints pass/fail with numbers, C1 shows zero violations, and the planner invariant tests include constraints.
- **Result:** `scentra scenarios --all` takes about 1m45s and writes `results/scenarios.json`. Every rule passes: N1, N2, X1–X5, C1, T1 and T2. G1 is report-only. The scenarios use the settings tuned on year 1 (K 10, ρ 0.05, θ 1.0, re-target), as rule 4 requires.

  | Scenario | Result |
  |---|---|
  | N1 | 308.9 m vs static 408.2 m (−24.3%), 3,040 moves vs quarterly 21,065 |
  | N2 (peak) | −27.2% |
  | X1 (+30% orders) | −23.9%, net +445 h |
  | X2 (missing scans) | worst case +1.06% |
  | X3 (blocked area) | 0 picks from blocked slots; Scentra +4.3% during, +1.4% after, still well below static |
  | X4 (new products) | 356 m vs static 498 m |
  | X5 (sudden hit) | 6–7 picking days to reach the best 10% of slots |
  | C1 (constraints) | 0 violations; −20.7% under constraints |
  | T1 (move cost) | net ≥ 0 at 2, 5, 10 and 20 min per move |
  | T2 (out-of-sample) | +292 h, against +256 h for the Round 1 in-sample settings |
  | G1 (gap check) | 1.3% above the exact optimum after 25 nights |

- **Decisions made along the way (tell reviewers):**
  - **Cold zone is not exclusive.** An exclusive cold zone (aisles 1–2) cannot fit 4,472 ambient products into 4,320 slots. Cold-chain products must sit in aisles 1–2, and ambient products may share them except for one reserved slot per cold-chain product.
  - **New planner option, re-targeting.** The blocked-aisle test exposed target collisions in the reference planner. With re-targeting, a candidate whose target is taken tonight tries the next eligible slot. The reference planner stays the default, so the golden numbers are unchanged. Year-1 tuning chose re-targeting on its own.
  - **X3 pass rule.** I first set it as "Scentra within 2% after reopening", then replaced it before the final run with "no picks from blocked slots, and Scentra below static during and after". Scentra keeps its hottest products where the blockage hits, so its relative penalty is larger than static's, and the report states this as a limitation.
  - **Evacuation rule.** Products in a blocked area move busiest first, and each may bump a product with under a quarter of its recent demand. The same rule applies to every policy.

### Phase 3: Hosted app (Sun 6 – Thu 10 Dec) ✅ built 3 Dec, deployment pending

- **Design first (6 Dec):** add *Run* and *Tests* artboards to the existing canvas and get your OK.
- `scentra export-viewer` writes the precomputed year, as in the earlier data contract, plus `scenarios.json` and the what-if grid.
- React app with these tabs:
  - **3D**, **Top-down**, **Move plan** and **What-if**, as designed;
  - **Run: bring your own warehouse.** A 4-step flow, with the sample data one click away so a judge who does nothing extra still sees it work:
    1. **Warehouse:** a layout form (aisles, bays, levels, sides, spacing, dispatch position, walking speed, minutes per move) with a live top-down preview.
    2. **Orders (required):** a CSV or XLSX of order lines. A column matcher maps any headers to order id, SKU, date, and optional quantity and name. A check report lists what was found, what was skipped and why. Blank templates and a sample file can be downloaded.
    3. **Optional files:**
       - current shelf locations (sku, aisle, bay, level); without them the app builds an ABC layout from the learning period;
       - product rules (cold-chain, heavy);
       - blocked areas (aisle or bay, with from and to dates).
    4. **Test:** a learn/test date split, K, ρ and θ (or **Auto-tune on the learning period only**), and stress options (+30% orders, missing scans, block an aisle). Then Run, with a progress bar.

    Outputs:
    - static vs quarterly vs Scentra on **their** orders: walking per order, monthly chart, moves, net labour hours;
    - their layout in 3D and top-down;
    - **tonight's move list CSV** (`sku, from, to, partner`);
    - a downloadable results JSON.

    A "Your data stays in this browser" note is visible throughout. Limits are shown in the app:
    - rectangular layouts with one dispatch point and S-shape routing only;
    - no slot sizes, congestion or restocking;
    - a large-file warning above a set row count;
    - daily-totals-only data (no order ids) can be split into estimated orders, labelled as an assumption *(could)*.
  - **Tests**: one card per scenario showing input, baseline, result, metric and pass/fail.
- "Simulated" labels and an assumptions drawer on every screen.
- Deploy as a static site (GitHub Pages, Netlify or Cloudflare Pages). Test it on a clean browser and a phone.
- **Exit:** a public URL works with no install. The Run tab reproduces the CLI numbers for the same inputs, and a vitest check covers the browser maths.
- **Result:**
  - All six tabs are built from the approved designs.
  - The Run tab runs the Python engine through Pyodide 314.0.8 in a web worker. On the sample (522,432 raw rows, 12 months) the full run takes about 30 s in the browser, and its numbers match native Python exactly (static 385.9 m, quarterly 339.4 m, Scentra 299.0 m, 1,482 moves, +94 h).
  - CI gains a viewer job (eslint, prettier, vitest, build).
  - Still to do: hosting, an optional current-locations upload, and the in-browser auto-tune.

### Phase 4: Technical report (Thu 10 – Sat 12 Dec)

Five pages, six sections, numbers generated from `results/*.json`:

1. Problem and validation: the problem, who is affected, root causes, evidence since Round 1 (data analysis plus team interviews).
2. Solution and architecture: one diagram, the mechanism, why it fits, and where a simpler method would do.
3. Nature lens: stigmergy mapping and where the analogy breaks.
4. Prototype and testing: what was built, how to run it, N1, X1 and X2 vs baselines, and honest limitations.
5. Feasibility and impact: 2–4 KPIs (baseline, target, assumption) and the five-model snapshot.
6. Disclosures and references: datasets, libraries, AI tools, each member's role, privacy note.

**Exit:** the PDF is ≤ 5 pages and every figure is traceable to a JSON file or a citation.

### Phase 5: Demo video (Sat 12 – Sun 13 Dec)

I write a timed script and shot list (≤ 5 min):

- problem, 30 s;
- solution and nature lens, 45 s;
- **live prototype**, about 2.5 min: Run tab with an uploaded file using different column names and a custom layout, then 3D, Move plan and What-if;
- tests (normal, +30% orders, bad scans), 45 s;
- limitations and rollout, 30 s.

The team records with voice.

### Phase 6: Submission (Mon 14 Dec, finish by noon)

- Freeze code on **Fri 11 Dec**. After that, fix bugs only.
- Drive folder holds the report PDF, the video file, and a README (prototype link, how to run, repo link).
- Set sharing to "Anyone with the link can view" and test it in a logged-out browser.
- Submit through the portal, then make a dry run by someone outside the team, using only the README.

## Priorities if time runs short

- **Must:**
  - live engine in the hosted app;
  - Run tab with **orders upload, column matcher, check report, learn/test split, settings, results and move-list CSV**, plus a one-click sample;
  - N1, X1 and X2 with baselines;
  - 3D, Move plan and What-if tabs;
  - report and video.
- **Should:**
  - configurable warehouse layout form;
  - current-locations upload;
  - Auto-tune on the learning period;
  - Top-down and Tests tabs;
  - X3 blocked aisle and C1 constraints;
  - T2 out-of-sample;
  - CI.
- **Could:**
  - product-rules and blocked-area uploads in the Run tab;
  - daily-totals-only input;
  - gap check, X5 surge, T1, seasonal memory;
  - Docker. FastAPI is no longer needed, because Pyodide replaces it.

## Test files for "bring your own warehouse"

So we know uploads work before judges try them, CI and the demo use these files:

- the UCI sample in our template format;
- the same orders with different column names, to exercise the matcher;
- a small hand-made warehouse (5 aisles) with a known answer, to check routing and labels;
- a file with bad rows (missing dates, negative quantities, blank SKUs), where the check report must explain each skip.

## Decisions for you

1. **Live engine:** Pyodide running the same Python (recommended) or a TypeScript port.
2. **Hosting:** GitHub Pages (needs a GitHub repo) or Netlify / Cloudflare Pages.
3. **Team input I can't fabricate:** member names and roles, any interviews or site evidence gathered since Round 1, and who records the video voice-over.
4. Earlier open points still stand: the scan-status demo workflow, lines-per-day scaling labelled as an assumption, and the quarterly re-slot quirk kept for baseline fidelity.
