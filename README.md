# Scentra

Pheromone-guided, self-healing slotting for an urban warehouse. Round 2 prototype for the NEXUS 2026 Ideathon (Intelligent & Digital Warehouse challenge).

Every pick leaves a "scent" on that product. Scents fade a little every night. A small nightly crew makes at most K swaps, moving products with a strong scent closer to dispatch. A digital twin replays real orders and measures walking distance, so every number comes from a simulation run, not from an estimate. **All results are simulated, not measured savings in a real warehouse.**

## Try it (no install)

Open **https://whoispasindu.github.io/Scentra/**. Code: https://github.com/whoispasindu/Scentra

Everything runs in your browser. The Run tab loads our Python engine through Pyodide, so your order file never leaves your computer. The first run needs an internet connection to download Pyodide with numpy and pandas (about 25 MB, then cached).

The site opens on a short animated explainer of how Scentra works, with the headline results. Each page shows a short guided tour of its main parts on the first visit; press **Tips** (top right) to see it again. The quickest check: press **Get started**, then **Run on sample data** on the Run page. In about a minute you get static vs quarterly vs Scentra on twelve months of real orders. Then follow **What to look at next**: the tabs are numbered 1 to 6, and each one opens with a short guide and a Next button.

| Tab | What it shows |
| --- | --- |
| 1 Run | Describe your warehouse (a scale plan updates as you type), load your own order file (CSV, TSV, XLSX or .gz) or the sample, match the columns, check the data, and run static vs quarterly vs Scentra. Download tonight's move list as CSV or JSON. |
| My warehouse | Your own warehouses, saved in this browser (pick one on Home or here), with automatic backups to a folder you choose: add each day's sales, get tonight's moves, mark each one done or skipped, record changes made by hand, and export or import the whole profile as one zip (see below). |
| 2 3D | Two warehouses, static beside Scentra, coloured by trail strength. Press play to watch the year (see below). Orbit, zoom, hover a slot, or press ⤢ for full screen. |
| 3 Top-down | One real order from the chosen day, routed on both layouts. |
| 4 Move plan | Tonight's swaps with arrows on the map, the checks they pass, and a demo approve and scan workflow. |
| 5 What-if | Change moves per night (K), fade rate (rho) and threshold (theta) and see walking, moves and net labour hours. |
| 6 Tests | Every scenario: input, baseline, result, metric and pass or fail. The two required scenarios come first. Press **Run this test** (or re-run all nine quick ones, about 2 minutes) to replay it in your browser with the same engine, data and seeds; the page says whether your result is identical to the published one. |

### The 3D replay

With the speed set to **Watch each order** (the default on the 3D tab), every day plays in three parts:

1. **Day.** A picker walks each of the first orders of the day in both warehouses at once, at the same speed (100 times real walking speed). Slots light up as they are picked, and the shorter walk finishes first. The panel below names the order, shows metres walked in each layout and ticks off every item as it is picked. You choose how many orders a day are walked in full (1, 3 or 10).
2. **Rest of the day.** The remaining orders fast-forward as flashes, one per pick, with a running total of metres walked in each layout.
3. **Night.** Tonight's moves fly to their new slots: orange for the busy product moving toward dispatch, grey for the one it swaps with. The static layout never moves.

Then the next day starts. Faster speeds (1, 4 or 10 days a second) fade the colours from one day to the next; at 1 day a second, each day still flashes its picks and moves. When paused, **Watch one order** replays any order of the day, and **Tonight's moves** replays the night. **Full screen** shows one or both warehouses large, with the order panel beside them and its own timeline.

Routes and metres come from the engine's own S-shape routing on the replayed layouts, for every order of every test day (`viewer/public/data/orders/`).

### Bring your own warehouse

1. In the **Run** tab, either set aisles, bays, levels, sides, spacing and where dispatch is, or choose **Any shape** and draw your floor plan (see below).
2. Load an order-lines file. One row per product per order is enough. You need an order id, a product code and a date; quantity and product name are optional.
3. Check the column mapping. The check report lists rows kept and rows skipped, with the reason for each skipped row.
4. Optional: load where your products are now (see below).
5. Pick the learn/test split (default: the median day), the settings and any stress test (extra orders, lost scans, a blocked aisle), then press **Run**.

A 12-month file of about 500,000 rows takes roughly 30 seconds on a laptop.

### Where your products are now

Without a locations file, every layout starts from an ABC layout learnt from your orders, which assumes the warehouse is already well ordered. Step 3, **Where products are now**, takes a CSV with one line per product: its code (as in the order file), optionally its name, the slot it sits in today, and an optional **fixed** column (`yes`, `x`, `1` or `true`):

```
code,name,location,fixed
85123A,WHITE HANGING HEART T-LIGHT HOLDER,A01-B01-L1,
22423,REGENCY CAKESTAND 3 TIER,A01-B01-L2,yes
```

Locations must use the warehouse's slot names: `A03-B12-L2` for a rectangle, or the location names of a drawn plan, so a site's own codes work once they are imported in the drawer. **Download every slot name** gives a template with every slot to fill in. The app checks the file at once and lists every skipped line with its reason (unknown slot name, two products in one slot, a product listed twice, a missing code).

With a locations file:

- every layout starts from your real layout, and a fourth line is added: **your current layout, unchanged**. Walking saved and net labour hours are measured against it;
- the ABC and quarterly layouts first re-slot the whole warehouse, and those day-one moves are counted;
- products marked fixed never move under any policy, and no other product is ever put in their slots. The planner skips them, so tonight's move list never includes them;
- products in your orders but not in the file start in free slots chosen at random (seeded); listed products that never appear in the orders keep their slots, which count as taken;
- tonight's move list uses your real locations.

### My warehouse: use it every day

The Run page compares layouts once. **My warehouse** keeps a warehouse going day after day:

1. Set up the Run page (warehouse, order file, ideally where products are now) and run it. Under the results, **Save as my warehouse** saves the warehouse, its settings, the locations file and those sales in this browser.
2. Each day, **Add the day's sales**. Files with the same column names as last time are read straight away; otherwise you match the columns once. Days that are already saved are flagged, and you choose to replace them or keep them. Only order, product code, date and product name are kept.
3. **Tonight's moves** lists the night's swaps with your location names. Mark each one **Done** or **Skipped**. Only moves marked done change the saved layout; moves left open are treated as not done.
4. **Record changes made by hand**: a product moved outside the plan (it swaps places with whatever was in the slot), or a fresh "where products are now" file after a stock count, which replaces the saved layout from that day. Products that sell but have no slot yet are listed with a suggested free slot, as good as their demand.
5. **Export profile** saves one zip: `profile.json` (everything needed to import it again, here or on another computer), one CSV per sales upload, the starting locations file, `changes.csv` (every move done or skipped and every change by hand), `current_layout.csv` and `tonight_moves.csv`.

**Several warehouses.** Each warehouse is saved as its own profile, with its own sales, moves and settings; saving another one from the Run page never overwrites a saved one (names must differ). Once a warehouse is saved, Scentra opens on **Which warehouse today?** instead of the introduction: a card for each one with a preview of its design (rectangle or drawn plan) and how many days of sales it holds. The introduction stays one click away (**See what it does and how it works**, or `#/about`). My warehouse asks which one to work on at the start of each visit, shows the chosen design in **Warehouse design**, and **Switch warehouse** changes it at any time.

A profile stores only these inputs. The layout, the trails and every night's plan are rebuilt from them each time, with the same engine as the Run page (`scentra/profile.py`), so the same profile always gives the same plan. **Since you started** walks your saved orders on the layout as it really was each day, and on the same layout without the moves marked done: walking saved and net labour hours are modelled with the route model, not measured. Without a locations file, the products of the first upload are assumed to sit in an ABC layout, and the page says so.

Everything stays in this browser (IndexedDB) until you export it or choose a backup folder. Clearing the browser's site data deletes it, and another browser or Windows account does not see it. A year of sales for about 4,000 products takes about 12 MB in the browser and 2 MB as a zip, and a replay takes a few seconds.

**Automatic backups.** In Chrome or Edge on a computer, **Choose a backup folder** on My warehouse (for example a `Scentra` folder inside Documents, OneDrive or a shared drive; the browser refuses Documents itself). While My warehouse is open, every change is followed by a fresh copy there, in the same zip format as an export: one file per warehouse per day, such as `kandy_dc_k3x9q1_2026-12-02.zip`. Old files are never deleted, so clear them out when you no longer need them. After a browser restart the browser may ask for permission again; the page then says backups are paused and shows **Resume backups**. To restore, **Import** the newest file. A folder on the same computer does not survive that computer failing, so prefer a synced or shared one, and update each warehouse from one computer only. Other browsers have no folder access, so the page reminds you to export instead.

### Warehouses of any shape

Choose **Any shape · draw it** in step 1 to open the warehouse drawer. The floor is a grid of square cells; paint each one as a rack bay, aisle, wall or dispatch point, with a brush or a box. Start from a template (L-shape, U-shape, cross-dock, open floor with islands) or from your rectangle, and set the cell size in metres and the number of shelf levels. The drawer checks the plan as you draw: every rack needs an aisle beside it, every aisle must connect, and there must be at least one dispatch point. Racks are shaded by their walking distance from dispatch.

In a drawn plan, pickers walk the shortest way along the drawn aisles, and each order is picked by going to the nearest next pick, starting and ending at the nearest dispatch point.

**Location names.** The drawer's **Location names** panel names every slot, and the move list uses those names. By default, racks facing one aisle share its number, with sides L and R, and bay 1 is at the end nearest dispatch: `A03-B12-L2`. You can change the pattern (tokens `{aisle}`, `{bay}`, `{side}`, `{level}`, `{row}`, `{column}`), whether racks run up and down or left to right, where aisle 1 and bay 1 are, and whether aisles and levels are numbers or letters. Hover over a rack to see its codes. If your warehouse system already has location codes, **Download list** gives a CSV with one line per slot (`row,column,level,location`); type your codes into the location column and **Import codes**. Codes must be unique; the drawer will not accept a plan with repeated codes.

Before any upload (order file, location codes or plan file) the app shows an example of the expected file and lets you download it.

**Plan files.** **Export plan** saves the drawing as JSON; **Import plan** reads it back. A plain text file also works, one row per line, using `#` rack, `.` aisle, `X` wall and `D` dispatch:

```
{"kind": "floor-plan", "version": 1, "name": "Main floor", "cell_size": 1.2, "levels": 4,
 "rows": ["#.##.##.#", "#.##.##.#", "#.##.##.#", ".........", "XXXXDXXXX"]}
```

A plan can be up to 160 × 160 cells with at most 4,000 aisle cells beside racks. Larger sites can use bigger cells.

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

The build goes to `viewer/dist`. It is a plain static site with relative paths, so any static host works. Every push to `main` builds it and publishes it to GitHub Pages (`.github/workflows/pages.yml`).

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
python -m scentra run orders.csv --plan main_floor.json --K 10 --rho 0.05 --theta 1.0
python -m scentra run orders.csv --locations where_products_are.csv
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
scentra/       Python engine: layout, floorplan, locations, routing, pheromone, planner, policies, twin, profile, scenarios, tuning
experiments/   scenarios.yaml: every scenario and the tuned planner settings
tests/         unit tests and the golden test
viewer/        web app: React, Vite, TypeScript, three.js, Pyodide
results/       benchmark, sweep, tuning and scenario outputs
data/          dataset notes (raw and processed data are not committed)
docs/PLAN.md   Round 2 build plan
```

## Assumptions

- Walking speed 1.0 m/s. One move takes 5 minutes of labour (can be changed in the Run tab).
- Rectangular warehouses: picking follows an S-shape route over the aisles each order touches. Drawn floor plans: shortest paths along the drawn aisles with a nearest-next-pick order, so their metres are not directly comparable with the rectangle benchmark.
- Only product-level pick counts are used. No worker or customer data.

## Troubleshooting

- **The Run tab stays on "Loading Python".** It needs internet access to cdn.jsdelivr.net the first time.
- **Windows blocks `python.exe` in `.venv` ("An Application Control policy has blocked this file").** This comes from the machine's Smart App Control or WDAC policy, not from Scentra. Use a machine without that policy, or ask whoever manages the machine. The web app is not affected.
