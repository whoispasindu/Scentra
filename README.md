# Scentra

Pheromone-guided, self-healing slotting for an urban warehouse. Round 2 prototype for the NEXUS 2026 Ideathon (Intelligent & Digital Warehouse challenge).

Every pick leaves a "scent" on that product. Scents fade a little every night. A small nightly crew makes at most K swaps, moving products with a strong scent closer to dispatch. A digital twin replays real orders and measures walking distance, so every number comes from a simulation run, not from an estimate. **All results are simulated, not measured savings in a real warehouse.**

## Try it (no install)

Open the hosted link: _added here after deployment_.

Everything runs in your browser. The Run tab loads our Python engine through Pyodide, so your order file never leaves your computer. The first run needs an internet connection to download Pyodide with numpy and pandas (about 25 MB, then cached).

The site opens on a short animated explainer of how Scentra works, with the headline results. Each page shows a short guided tour of its main parts on the first visit; press **Tips** (top right) to see it again. The quickest check: press **Run the demo** there (or **Run on sample data** in the Run tab). In about a minute you get static vs quarterly vs Scentra on twelve months of real orders. Then follow **What to look at next**: the tabs are numbered 1 to 6, and each one opens with a short guide and a Next button.

| Tab | What it shows |
| --- | --- |
| 1 Run | Describe your warehouse (a scale plan updates as you type), load your own order file (CSV, TSV, XLSX or .gz) or the sample, match the columns, check the data, and run static vs quarterly vs Scentra. Download tonight's move list as CSV or JSON. |
| 2 3D | Two warehouses, static above Scentra, coloured by trail strength. Play through the year, orbit, zoom, hover a slot. |
| 3 Top-down | One real order from the chosen day, routed on both layouts. |
| 4 Move plan | Tonight's swaps with arrows on the map, the checks they pass, and a demo approve and scan workflow. |
| 5 What-if | Change moves per night (K), fade rate (rho) and threshold (theta) and see walking, moves and net labour hours. |
| 6 Tests | Every scenario: input, baseline, result, metric and pass or fail. The two required scenarios come first. Press **Run this test** (or re-run all nine quick ones, about 2 minutes) to replay it in your browser with the same engine, data and seeds; the page says whether your result is identical to the published one. |

### Bring your own warehouse

1. In the **Run** tab, set aisles, bays, levels, sides, spacing and where dispatch is.
2. Load an order-lines file. One row per product per order is enough. You need an order id, a product code and a date; quantity and product name are optional.
3. Check the column mapping. The check report lists rows kept and rows skipped, with the reason for each skipped row.
4. Pick the learn/test split (default: the median day), the settings and any stress test (extra orders, lost scans, a blocked aisle), then press **Run**.

A 12-month file of about 500,000 rows takes roughly 30 seconds on a laptop.

## Run the web app locally

Needs Node.js 20.19+ or 22.12+.

```
cd viewer
npm ci
npm run dev
```

Open http://localhost:5173. All data the app needs is already committed in `viewer/public/data`.

To build the static site that gets hosted:

```
cd viewer
npm run build
npm run preview
```

The build goes to `viewer/dist`. It is a plain static site with relative paths, so any static host works.

Viewer checks: `npm test` (vitest) and `npm run lint` (eslint and prettier).

## Run the Python engine

The engine produces every number in the app and the report. Needs Python 3.11 or newer; [uv](https://docs.astral.sh/uv/) is the easiest way to set it up.

```
uv venv --python 3.12 .venv
uv pip install --python .venv/Scripts/python.exe -e ".[dev]"
```

On macOS or Linux use `.venv/bin/python` instead of `.venv/Scripts/python.exe`. The commands below are written as `python -m scentra`; run them with the venv's Python.

### Try your own order file

```
python -m scentra check orders.csv
python -m scentra run orders.csv --aisles 16 --dispatch left
```

`check` prints the column mapping and the skip report. `run` compares static, quarterly and Scentra on your file and writes `results/custom/comparison.json` and `results/custom/moves_tonight.csv`. If a column is not detected, name it with `--order-id`, `--sku`, `--date`, `--quantity` or `--name`. Use `--dayfirst` for dates such as 31/12/2025. Run `python -m scentra run --help` for every warehouse and planner option. To match the settings tuned on year 1, add `--K 10 --rho 0.05 --theta 1.0`.

### Reproduce our results

The benchmark uses the UCI Online Retail II dataset (CC BY 4.0). It is downloaded on first use and never committed; see [data/README.md](data/README.md).

```
python -m scentra data fetch          # download, clean, check the expected counts
python -m scentra benchmark --seeds 1-5
python -m scentra sweep --K 2,5,10,20,40,80
python -m scentra tune                # choose K, rho and theta on year 1 only
python -m scentra scenarios --all     # normal and stress scenarios, results/scenarios.json
python -m scentra export-viewer       # rebuild the web app's data in viewer/public/data
```

Results are written to `results/`. Every run is seeded, so the same command gives the same numbers.

### Tests

```
pytest
ruff check . && ruff format --check .
```

The golden test (`pytest -m golden`) needs the dataset and checks the Round 1 reference numbers (seed 1: static 409.21, Scentra K=10 319.62 metres per order).

## Repository layout

```
scentra/       Python engine: layout, routing, pheromone, planner, policies, twin, scenarios, tuning
experiments/   scenarios.yaml: every scenario and the tuned planner settings
tests/         unit tests and the golden test
viewer/        web app: React, Vite, TypeScript, three.js, Pyodide
results/       benchmark, sweep, tuning and scenario outputs
data/          dataset notes (raw and processed data are not committed)
docs/PLAN.md   Round 2 build plan
```

## Assumptions

- Walking speed 1.0 m/s. One move takes 5 minutes of labour (can be changed in the Run tab).
- Picking follows an S-shape route over the aisles each order touches.
- Only product-level pick counts are used. No worker or customer data.

## Troubleshooting

- **The Run tab stays on "Loading Python".** It needs internet access to cdn.jsdelivr.net the first time.
- **Windows blocks `python.exe` in `.venv` ("An Application Control policy has blocked this file").** This comes from the machine's Smart App Control or WDAC policy, not from Scentra. Use a machine without that policy, or ask whoever manages the machine. The web app is not affected.
