import tempfile
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from pathlib import Path

import numpy as np
import yaml

from scentra import config, policies
from scentra.constraints import Blockage, ConstraintSpec
from scentra.kpi import RunResult, net_labour_hours
from scentra.layout import DEFAULT_WAREHOUSE
from scentra.runner import RunSpec, run_specs
from scentra.stress import add_extra_orders, add_surge, pick_slow_mover
from scentra.tuning import Cell, cell_dict, choose, evaluate_grid
from scentra.twin import DayRecord, ScanLoss, Twin
from scentra.workload import Workload

SCENARIOS_FILE = config.ROOT / "experiments" / "scenarios.yaml"
BASELINE_TEXT = (
    "Static ABC layout set once from the history period (simple heuristic) and a quarterly "
    "full re-slot (common practice), on the same orders and the same S-shape routing"
)
LIMITS_TEXT = (
    "Simulated on real orders, not measured in a warehouse. Layout, 1.0 m/s walking speed and "
    "minutes per move are assumptions. No congestion, replenishment, slot sizes or batching."
)
COMPARED = (policies.STATIC, policies.QUARTERLY, policies.SCENTRA)


@dataclass
class Context:
    """Shared inputs and cached runs for one scenarios session."""

    workload: Workload
    seeds: list[int]
    minutes_per_move: float
    jobs: int = 1
    progress: Callable[[str], None] = lambda message: None
    cache: dict = field(default_factory=dict)
    params: config.PlannerParams = config.DEFAULT_PARAMS
    round1_params: config.PlannerParams = config.DEFAULT_PARAMS
    validation: Workload | None = None

    def run(self, workload: Workload, specs: list[RunSpec]) -> list[RunResult]:
        if self.jobs <= 1:
            return run_specs(specs, workload, progress=self.progress)
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "workload.npz"
            workload.save(path)
            return run_specs(specs, workload, path, self.jobs)

    def policies(
        self,
        workload: Workload,
        names: tuple[str, ...] = COMPARED,
        constraints: ConstraintSpec | None = None,
        scan_loss: ScanLoss | None = None,
        key: str | None = None,
        params: config.PlannerParams | None = None,
    ) -> dict[str, list[RunResult]]:
        """Mean-able runs per policy over all seeds, cached under key when given."""
        if key and key in self.cache:
            return self.cache[key]
        specs = [
            RunSpec(
                name,
                name,
                seed,
                (params or self.params) if name == policies.SCENTRA else config.DEFAULT_PARAMS,
                scan_loss=scan_loss or ScanLoss(),
                constraints=constraints,
            )
            for name in names
            for seed in self.seeds
        ]
        results = self.run(workload, specs)
        grouped: dict[str, list[RunResult]] = {name: [] for name in names}
        for spec, result in zip(specs, results, strict=True):
            grouped[spec.label].append(result)
        if key:
            self.cache[key] = grouped
        return grouped


def gap_pct(value: float, reference: float) -> float:
    return 100 * (value / reference - 1)


def mean(values) -> float:
    return float(np.mean(list(values)))


def walk(runs: list[RunResult]) -> float:
    return mean(r.metres_per_order for r in runs)


def reduction_pct(runs: dict[str, list[RunResult]], policy: str = policies.SCENTRA) -> float:
    return 100 * (1 - walk(runs[policy]) / walk(runs[policies.STATIC]))


def net_hours(runs: dict[str, list[RunResult]], policy: str, minutes_per_move: float) -> float:
    static = {r.seed: r for r in runs[policies.STATIC]}
    return mean(net_labour_hours(static[r.seed], r, minutes_per_move) for r in runs[policy])


def policy_table(runs: dict[str, list[RunResult]], minutes_per_move: float) -> dict:
    return {
        name: {
            "metres_per_order": walk(results),
            "walking_reduction_pct": reduction_pct(runs, name),
            "moves": mean(r.moves for r in results),
            "net_labour_hours": net_hours(runs, name, minutes_per_move),
        }
        for name, results in runs.items()
    }


def describe_input(workload: Workload) -> str:
    orders = len(workload.test_order_ids)
    lines = len(workload.test_row_skus)
    return (
        f"{orders:,} orders, {lines:,} order lines, {len(workload.test_dates)} picking days "
        f"({workload.test_dates[0]} to {workload.test_dates[-1]}), UCI Online Retail II"
    )


def record(spec: dict, **fields) -> dict:
    return {
        "id": spec["id"],
        "type": spec["type"],
        "title": spec["title"],
        "synthetic": fields.pop("synthetic", False),
        **fields,
    }


def full_year(ctx: Context, spec: dict) -> dict:
    runs = ctx.policies(ctx.workload, key="base")
    table = policy_table(runs, ctx.minutes_per_move)
    cut = table[policies.SCENTRA]["walking_reduction_pct"]
    return record(
        spec,
        input=describe_input(ctx.workload),
        baseline=BASELINE_TEXT,
        result=(
            f"Scentra {table['scentra']['metres_per_order']:.1f} m per order vs static "
            f"{table['static']['metres_per_order']:.1f} m ({cut:.1f}% less) and quarterly "
            f"{table['quarterly']['metres_per_order']:.1f} m, with "
            f"{table['scentra']['moves']:,.0f} moves vs {table['quarterly']['moves']:,.0f}"
        ),
        metric=(
            f"Walking per order (S-shape, mean of {len(ctx.seeds)} seeds); pass if at least "
            f"{spec['min_reduction_pct']}% below static"
        ),
        limits=LIMITS_TEXT,
        passed=cut >= spec["min_reduction_pct"],
        values=table,
    )


def peak(ctx: Context, spec: dict) -> dict:
    runs = ctx.policies(ctx.workload, key="base")
    months = spec["months"]

    def peak_walk(results: list[RunResult]) -> float:
        return mean(
            sum(r.monthly_metres[m] for m in months) / sum(r.monthly_orders[m] for m in months)
            for r in results
        )

    values = {name: peak_walk(results) for name, results in runs.items()}
    cut = 100 * (1 - values[policies.SCENTRA] / values[policies.STATIC])
    return record(
        spec,
        input=f"Orders in {', '.join(months)} from the full-year replay (real orders)",
        baseline=BASELINE_TEXT,
        result=(
            f"Peak walking: Scentra {values['scentra']:.1f} m vs static {values['static']:.1f} m "
            f"({cut:.1f}% less), quarterly {values['quarterly']:.1f} m"
        ),
        metric=f"Walking per order over the peak months; pass if {spec['min_reduction_pct']}% "
        "or more below static",
        limits=LIMITS_TEXT,
        passed=cut >= spec["min_reduction_pct"],
        values={"metres_per_order": values, "walking_reduction_pct": cut},
    )


def extra_orders(ctx: Context, spec: dict) -> dict:
    busier = add_extra_orders(ctx.workload, spec["fraction"], seed=0)
    runs = ctx.policies(busier)
    table = policy_table(runs, ctx.minutes_per_move)
    cut = table[policies.SCENTRA]["walking_reduction_pct"]
    net = table[policies.SCENTRA]["net_labour_hours"]
    beats_quarterly = (
        table[policies.SCENTRA]["metres_per_order"] < table[policies.QUARTERLY]["metres_per_order"]
    )
    return record(
        spec,
        synthetic=True,
        input=(
            f"{describe_input(busier)}; each day gets {spec['fraction']:.0%} extra orders copied "
            "at random (fixed seed) from that day's real orders, labelled synthetic"
        ),
        baseline=BASELINE_TEXT,
        result=(
            f"Scentra {table['scentra']['metres_per_order']:.1f} m vs static "
            f"{table['static']['metres_per_order']:.1f} m ({cut:.1f}% less), quarterly "
            f"{table['quarterly']['metres_per_order']:.1f} m; net labour {net:+,.0f} h"
        ),
        metric=(
            f"Walking per order and net labour hours at {ctx.minutes_per_move:g} min per move; "
            f"pass if at least {spec['min_reduction_pct']}% below static, below quarterly, "
            "and net hours above zero"
        ),
        limits=LIMITS_TEXT + " Extra orders repeat real baskets, so the product mix is unchanged.",
        passed=cut >= spec["min_reduction_pct"] and beats_quarterly and net > 0,
        values=table,
    )


def missing_scans(ctx: Context, spec: dict) -> dict:
    clean = walk(ctx.policies(ctx.workload, key="base")[policies.SCENTRA])
    static = walk(ctx.policies(ctx.workload, key="base")[policies.STATIC])
    variants = {f"random {rate:.0%}": ScanLoss(rate=rate) for rate in spec["random_rates"]}
    biased = spec["biased"]
    aisles = tuple(biased["aisles"])
    label = f"biased {biased['rate']:.0%} in aisles {aisles[0] + 1}-{aisles[-1] + 1}"
    variants[label] = ScanLoss(rate=biased["rate"], aisles=aisles)
    values = {}
    for name, loss in variants.items():
        runs = ctx.policies(ctx.workload, (policies.SCENTRA,), scan_loss=loss)
        lossy = walk(runs[policies.SCENTRA])
        values[name] = {
            "metres_per_order": lossy,
            "degradation_pct": 100 * (lossy / clean - 1),
        }
    worst = max(v["degradation_pct"] for v in values.values())
    return record(
        spec,
        synthetic=True,
        input=(
            f"{describe_input(ctx.workload)}; scan records removed from the pheromone input only "
            "(routing still uses every line): " + ", ".join(variants)
        ),
        baseline=f"Scentra with clean scans {clean:.1f} m per order (static {static:.1f} m)",
        result=", ".join(
            f"{name}: {v['metres_per_order']:.1f} m ({v['degradation_pct']:+.2f}%)"
            for name, v in values.items()
        ),
        metric=f"Walking per order vs clean data; pass if every case degrades by at most "
        f"{spec['max_degradation_pct']}%",
        limits=LIMITS_TEXT + " Lost scans are drawn at random with a fixed seed.",
        passed=worst <= spec["max_degradation_pct"],
        values={"clean_metres_per_order": clean, "static_metres_per_order": static, **values},
    )


def blocked_area(ctx: Context, spec: dict) -> dict:
    blockage = Blockage(
        spec["aisle"], spec["first_bay"], spec["last_bay"], spec["start"], spec["picking_days"]
    )
    constraint = ConstraintSpec(cold_share=0.0, heavy_share=0.0, blockages=(blockage,))
    blocked = ctx.policies(ctx.workload, constraints=constraint)
    normal = ctx.policies(ctx.workload, key="base")
    first = int(np.searchsorted(ctx.workload.test_dates, spec["start"]))
    during = (first, first + spec["picking_days"])
    after = (during[1], during[1] + spec["after_days"])

    def window(results: list[RunResult], bounds: tuple[int, int]) -> float:
        return mean(r.window_metres_per_order(*bounds) for r in results)

    values = {}
    for name in COMPARED:
        values[name] = {
            "during_metres_per_order": window(blocked[name], during),
            "during_gap_pct": 100
            * (window(blocked[name], during) / window(normal[name], during) - 1),
            "after_metres_per_order": window(blocked[name], after),
            "after_gap_pct": gap_pct(window(blocked[name], after), window(normal[name], after)),
            "emergency_moves": mean(r.emergency_moves for r in blocked[name]),
            "blocked_picks": sum(r.blocked_picks for r in blocked[name]),
        }
    no_blocked_picks = all(v["blocked_picks"] == 0 for v in values.values())
    scentra, static = values[policies.SCENTRA], values[policies.STATIC]
    still_ahead = (
        scentra["during_metres_per_order"] < static["during_metres_per_order"]
        and scentra["after_metres_per_order"] < static["after_metres_per_order"]
    )
    slots = (spec["last_bay"] - spec["first_bay"] + 1) * 8
    return record(
        spec,
        synthetic=True,
        input=(
            f"{describe_input(ctx.workload)}; aisle A{spec['aisle'] + 1:02d} bays "
            f"{spec['first_bay'] + 1}-{spec['last_bay'] + 1} ({slots} slots next to dispatch) "
            f"closed for {spec['picking_days']} picking days from "
            f"{ctx.workload.test_dates[first]}, "
            "labelled synthetic; products inside are moved out busiest-first"
        ),
        baseline="Same policies on the same orders without the blockage",
        result=(
            "During: "
            + ", ".join(f"{n} {v['during_gap_pct']:+.1f}%" for n, v in values.items())
            + f". {spec['after_days']} picking days after reopening: "
            + ", ".join(f"{n} {v['after_gap_pct']:+.1f}%" for n, v in values.items())
            + ". Walking during the blockage: "
            + ", ".join(f"{n} {v['during_metres_per_order']:.0f} m" for n, v in values.items())
            + f". Picks from the blocked slots: {sum(v['blocked_picks'] for v in values.values())}"
        ),
        metric=(
            "Walking per order vs the same policy without the blockage, during the blockage and "
            "after it reopens; pass if no product is ever picked from the blocked slots and "
            "Scentra still walks less than static in both windows"
        ),
        limits=LIMITS_TEXT
        + " Emptying the blocked area counts one move per product moved or bumped. Scentra keeps "
        "its hottest products next to dispatch, so a blockage there costs it more, relative to "
        "its normal walking, than it costs a static layout.",
        passed=no_blocked_picks and still_ahead,
        values=values,
    )


def new_products(ctx: Context, spec: dict) -> dict:
    known = np.zeros(ctx.workload.n_skus, dtype=bool)
    known[ctx.workload.first_seen] = True
    variants = {
        "static": (policies.STATIC, config.DEFAULT_PARAMS),
        "scentra": (policies.SCENTRA, ctx.params),
        f"scentra scout {spec['scout']:g}": (
            policies.SCENTRA,
            replace(ctx.params, scout=spec["scout"]),
        ),
    }
    values = {}
    for name, (policy, params) in variants.items():
        per_seed = []
        for seed in ctx.seeds:
            totals = {"metres": 0.0, "orders": 0, "cost": 0.0, "lines": 0}

            def observe(twin: Twin, day_record: DayRecord, totals: dict = totals) -> None:
                day = day_record.day
                new_line = ~known[day.route_skus]
                order_of_line = np.repeat(
                    np.arange(day.n_orders),
                    np.diff(np.append(day.order_starts, len(day.route_skus))).astype(np.intp),
                )
                has_new = np.bincount(order_of_line[new_line], minlength=day.n_orders) > 0
                totals["metres"] += float(day_record.order_metres[has_new].sum())
                totals["orders"] += int(has_new.sum())
                slots = day_record.slot_of_at_pick[day.route_skus[new_line]]
                totals["cost"] += float(twin.warehouse.geometry.cost[slots].sum())
                totals["lines"] += int(new_line.sum())

            Twin(ctx.workload, policy, seed, params).run(observe)
            per_seed.append(totals)
        values[name] = {
            "metres_per_order_with_new": mean(t["metres"] / t["orders"] for t in per_seed),
            "new_line_dispatch_cost": mean(t["cost"] / t["lines"] for t in per_seed),
            "orders_with_new": mean(t["orders"] for t in per_seed),
        }
    static = values["static"]["metres_per_order_with_new"]
    scentra = values["scentra"]["metres_per_order_with_new"]
    return record(
        spec,
        input=(
            f"{describe_input(ctx.workload)}; {int((~known).sum()):,} products first seen in the "
            "test period have no slot and get a random free one on first order"
        ),
        baseline="Static ABC layout on the same orders",
        result=", ".join(
            f"{n}: {v['metres_per_order_with_new']:.1f} m per order containing a new product"
            for n, v in values.items()
        ),
        metric="Walking per order for orders that contain a new product; pass if Scentra is no "
        "worse than static",
        limits=LIMITS_TEXT,
        passed=scentra <= static,
        values=values,
    )


def surge(ctx: Context, spec: dict) -> dict:
    sku = pick_slow_mover(ctx.workload, seed=0)
    surged = add_surge(ctx.workload, sku, spec["start"], spec["picking_days"], spec["share"])
    first = int(np.searchsorted(surged.test_dates, spec["start"]))
    geometry = DEFAULT_WAREHOUSE.geometry
    rank_of_slot = np.empty(len(geometry.order), dtype=int)
    rank_of_slot[geometry.order] = np.arange(len(geometry.order))
    best_tenth = len(geometry.order) // 10
    days_needed = []
    start_rank = None
    for seed in ctx.seeds:
        found: dict[str, int | None] = {"day": None}
        state = {"index": 0}

        def observe(twin: Twin, day_record: DayRecord, found=found, state=state) -> None:
            nonlocal start_rank
            index = state["index"]
            state["index"] += 1
            if index == first and start_rank is None:
                start_rank = int(rank_of_slot[day_record.slot_of_at_pick[sku]])
            if index >= first and found["day"] is None:
                if rank_of_slot[twin.slot_of[sku]] < best_tenth:
                    found["day"] = index - first + 1

        Twin(surged, policies.SCENTRA, seed, ctx.params).run(observe)
        days_needed.append(found["day"])
    reached = [d for d in days_needed if d is not None]
    worst = max(reached) if len(reached) == len(days_needed) else None
    code = str(surged.sku_codes[sku])
    return record(
        spec,
        synthetic=True,
        input=(
            f"Real orders plus product {code} ({surged.sku_names[sku]}), sold "
            f"{int(ctx.workload.history_counts[sku])} times in the history year, added to "
            f"{spec['share']:.0%} of orders for {spec['picking_days']} picking days from "
            f"{surged.test_dates[first]}, labelled synthetic"
        ),
        baseline=f"Its slot before the surge: rank {start_rank} of {len(geometry.order):,} "
        "by distance to dispatch; a static layout never moves it",
        result=f"Picking days to reach the best 10% of slots, per seed: {days_needed}",
        metric=f"Picking days until the product sits in the best 10% of slots; pass if within "
        f"{spec['max_days']} for every seed",
        limits=LIMITS_TEXT,
        passed=worst is not None and worst <= spec["max_days"],
        values={"sku": code, "start_rank": start_rank, "days_needed": days_needed},
    )


def constraints(ctx: Context, spec: dict) -> dict:
    rules = ConstraintSpec(cold_share=spec["cold_share"], heavy_share=spec["heavy_share"])
    constrained = ctx.policies(ctx.workload, policies.POLICIES, constraints=rules)
    free = ctx.policies(ctx.workload, key="base")
    violations = {name: sum(r.violations for r in runs) for name, runs in constrained.items()}
    table = policy_table({name: constrained[name] for name in COMPARED}, ctx.minutes_per_move)
    for name in COMPARED:
        table[name]["unconstrained_metres_per_order"] = walk(free[name])
        table[name]["violations"] = violations[name]
    return record(
        spec,
        synthetic=True,
        input=(
            f"{describe_input(ctx.workload)}; synthetic tags: {spec['cold_share']:.0%} of products "
            f"cold-chain (aisles A01-A02 only), {spec['heavy_share']:.0%} heavy (levels 1-2 only)"
        ),
        baseline=BASELINE_TEXT + ", all under the same rules",
        result=(
            f"Violations: {violations}. Constrained walking: Scentra "
            f"{table['scentra']['metres_per_order']:.1f} m vs static "
            f"{table['static']['metres_per_order']:.1f} m "
            f"({table['scentra']['walking_reduction_pct']:.1f}% less), quarterly "
            f"{table['quarterly']['metres_per_order']:.1f} m"
        ),
        metric="Products in a slot their rules forbid, checked every picking day for every "
        "policy; pass if zero",
        limits=LIMITS_TEXT + " Tags are synthetic, drawn with a fixed seed.",
        passed=all(v == 0 for v in violations.values()),
        values={"violations": violations, "policies": table},
    )


def validation_grid(ctx: Context, spec: dict) -> tuple[list[Cell], Workload]:
    key = ("grid", spec["validate_from"], spec["validate_to"])
    if key not in ctx.cache:
        validation = ctx.validation
        if validation is None:
            from scentra import data

            validation = data.load_window_workload(spec["validate_from"], spec["validate_to"])
        ctx.cache[key] = (evaluate_grid(validation, ctx.seeds, ctx.run), validation)
    return ctx.cache[key]


def window_text(spec: dict, validation: Workload) -> str:
    return (
        f"tuned on year 1 only: history {validation.history_dates[0]} to "
        f"{validation.history_dates[-1]}, validation replay {validation.test_dates[0]} to "
        f"{validation.test_dates[-1]} ({len(validation.test_order_ids):,} orders)"
    )


def move_cost(ctx: Context, spec: dict) -> dict:
    grid, validation = validation_grid(ctx, spec)
    values = {}
    for minutes in spec["minutes_per_move"]:
        chosen = choose(grid, minutes)
        if chosen.net_hours(minutes) <= 0:
            values[f"{minutes:g} min"] = {"recommendation": "stay static (K = 0)", "net": 0.0}
            continue
        runs = ctx.policies(
            ctx.workload, (policies.STATIC, policies.SCENTRA), params=chosen.params()
        )
        values[f"{minutes:g} min"] = {
            "recommendation": (
                f"K = {chosen.budget}, rho = {chosen.rho:g}, theta = {chosen.theta:g}"
                + (", re-target" if chosen.retarget else "")
            ),
            "validation_net": chosen.net_hours(minutes),
            "net": net_hours(runs, policies.SCENTRA, minutes),
            "metres_per_order": walk(runs[policies.SCENTRA]),
            "moves": mean(r.moves for r in runs[policies.SCENTRA]),
        }
    return record(
        spec,
        input=f"{describe_input(ctx.workload)}; settings {window_text(spec, validation)}",
        baseline="Static ABC layout on the same test-year orders (net labour 0 by definition)",
        result="; ".join(
            f"{cost}: {v['recommendation']}, net {v['net']:+,.0f} h" for cost, v in values.items()
        ),
        metric="Net labour hours on the test year = walking hours saved - moves x minutes per "
        "move; pass if at least zero at every move cost",
        limits=LIMITS_TEXT,
        passed=all(v["net"] >= 0 for v in values.values()),
        values=values,
    )


def out_of_sample(ctx: Context, spec: dict) -> dict:
    grid, validation = validation_grid(ctx, spec)
    minutes = ctx.minutes_per_move
    chosen = choose(grid, minutes)
    tuned = ctx.policies(ctx.workload, (policies.STATIC, policies.SCENTRA), params=chosen.params())
    round1 = ctx.policies(
        ctx.workload, (policies.STATIC, policies.SCENTRA), params=ctx.round1_params
    )
    tuned_net = net_hours(tuned, policies.SCENTRA, minutes)
    values = {
        "chosen": cell_dict(chosen, minutes),
        "out_of_sample": {
            "metres_per_order": walk(tuned[policies.SCENTRA]),
            "walking_reduction_pct": reduction_pct(tuned),
            "moves": mean(r.moves for r in tuned[policies.SCENTRA]),
            "net_labour_hours": tuned_net,
        },
        "round1_in_sample": policy_table(round1, minutes)[policies.SCENTRA],
    }
    oos, ins = values["out_of_sample"], values["round1_in_sample"]
    return record(
        spec,
        input=f"{describe_input(ctx.workload)}; settings {window_text(spec, validation)}",
        baseline=(
            "Round 1 settings (rho 0.02, theta 0.5, K 10), which were picked by sweeping the test "
            "year itself (in-sample), and the static layout"
        ),
        result=(
            f"Tuned on year 1: K = {chosen.budget}, rho = {chosen.rho:g}, theta = {chosen.theta:g}"
            + (", re-target" if chosen.retarget else "")
            + f". On the test year: {oos['metres_per_order']:.1f} m per order "
            f"({oos['walking_reduction_pct']:.1f}% below static), {oos['moves']:,.0f} moves, net "
            f"{oos['net_labour_hours']:+,.0f} h, vs Round 1 in-sample "
            f"{ins['metres_per_order']:.1f} m, net {ins['net_labour_hours']:+,.0f} h"
        ),
        metric=f"Walking per order and net labour hours at {minutes:g} min per move, test year run "
        "once with settings frozen from year 1; pass if net labour stays above zero and the "
        "settings used by every other scenario are exactly these",
        limits=LIMITS_TEXT + " The grid covers 96 settings; finer grids may tune differently.",
        passed=tuned_net > 0 and chosen.params() == ctx.params,
        values=values,
    )


def gap(ctx: Context, spec: dict) -> dict:
    from scentra.gapcheck import gap_check

    found = gap_check(ctx.workload, spec["date"], spec["products"], spec["budget"])
    main = found["runs"]["theta=0.5"]
    no_threshold = found["runs"]["theta=0"]
    by_night = main["gap_pct_by_night"]

    def at(night: int) -> float:
        return by_night[min(night, len(by_night) - 1)]

    return record(
        spec,
        input=(
            f"{spec['products']} real products and their slots on {spec['date']} (Scentra, seed "
            "1), trails frozen, budget "
            f"{spec['budget']} moves per night"
        ),
        baseline="Exact optimum of sum(trail x dispatch cost) from the Hungarian algorithm "
        "(scipy linear_sum_assignment)",
        result=(
            f"Gap to optimum: start {found['start_gap_pct']:.1f}%, after 1 night {at(1):.1f}%, "
            f"5 nights {at(5):.1f}%, 10 nights {at(10):.1f}%, settles at "
            f"{main['final_gap_pct']:.1f}% after {main['nights_until_no_moves']} nights "
            f"(theta 0.5); without the threshold it settles at "
            f"{no_threshold['final_gap_pct']:.1f}%"
        ),
        metric="Percentage above the optimum; reported, no pass mark",
        limits="The sub-problem freezes trails and ignores routing, so it measures the planner "
        "alone. The threshold deliberately leaves near-ties in place to avoid churn.",
        passed=None,
        values=found,
    )


KINDS: dict[str, Callable[[Context, dict], dict]] = {
    "full_year": full_year,
    "peak": peak,
    "extra_orders": extra_orders,
    "missing_scans": missing_scans,
    "blocked_area": blocked_area,
    "new_products": new_products,
    "surge": surge,
    "constraints": constraints,
    "move_cost": move_cost,
    "out_of_sample": out_of_sample,
    "gap": gap,
}


MINUS = "−"


def signed_pct(value: float) -> str:
    return f"{MINUS if value < 0 else '+'}{abs(value):.1f}%"


def headline(kind: str, values: dict) -> tuple[str, str]:
    """The one number a reader should take away from a scenario, and what it measures."""
    if kind == "full_year":
        return signed_pct(
            -values["scentra"]["walking_reduction_pct"]
        ), "walking per order vs static"
    if kind == "peak":
        return signed_pct(-values["walking_reduction_pct"]), "peak walking vs static"
    if kind == "extra_orders":
        scentra = values["scentra"]
        return (
            signed_pct(-scentra["walking_reduction_pct"]),
            f"walking vs static, net {scentra['net_labour_hours']:+,.0f} h",
        )
    if kind == "missing_scans":
        worst = max(v["degradation_pct"] for v in values.values() if isinstance(v, dict))
        return signed_pct(worst), "worst case vs clean scans"
    if kind == "blocked_area":
        return f"{sum(v['blocked_picks'] for v in values.values())}", "picks from the blocked slots"
    if kind == "new_products":
        return (
            f"{values['scentra']['metres_per_order_with_new']:.0f} m",
            f"vs static {values['static']['metres_per_order_with_new']:.0f} m per order with a "
            "new product",
        )
    if kind == "surge":
        days = values["days_needed"]
        if any(d is None for d in days):
            return "not reached", "best 10% of slots within the surge"
        span = f"{min(days)}" if min(days) == max(days) else f"{min(days)}-{max(days)}"
        return f"{span} days", "to reach the best 10% of slots"
    if kind == "constraints":
        return f"{sum(values['violations'].values())}", "rule violations across all policies"
    if kind == "move_cost":
        lowest = min(v["net"] for v in values.values())
        return f"{lowest:+,.0f} h", "lowest net labour across 2-20 min per move"
    if kind == "out_of_sample":
        return (
            f"{values['out_of_sample']['net_labour_hours']:+,.0f} h",
            f"net out-of-sample, vs {values['round1_in_sample']['net_labour_hours']:+,.0f} h "
            "for the Round 1 in-sample settings",
        )
    if kind == "gap":
        main = values["runs"]["theta=0.5"]
        return (
            f"{main['final_gap_pct']:.1f}%",
            f"above the exact optimum after {main['nights_until_no_moves']} nights",
        )
    return "", ""


def verdict(passed: bool | None) -> str:
    return "INFO" if passed is None else ("PASS" if passed else "FAIL")


def load_scenarios(path: Path = SCENARIOS_FILE) -> dict:
    return yaml.safe_load(path.read_text())


def run_scenarios(
    workload: Workload,
    only: list[str] | None = None,
    jobs: int = 1,
    progress: Callable[[str], None] = lambda message: None,
    path: Path = SCENARIOS_FILE,
    extra_kinds: dict[str, Callable[[Context, dict], dict]] | None = None,
) -> dict:
    """Run the scenarios in the YAML file (or the ids in only) and return their records."""
    plan = load_scenarios(path)
    kinds = {**KINDS, **(extra_kinds or {})}
    ctx = Context(
        workload,
        plan["seeds"],
        plan["minutes_per_move"],
        jobs,
        progress,
        params=config.PlannerParams(**plan["planner"]),
        round1_params=config.PlannerParams(**plan["round1_planner"]),
    )
    records = []
    for spec in plan["scenarios"]:
        if only and spec["id"] not in only:
            continue
        progress(f"{spec['id']} {spec['title']} ...")
        result = kinds[spec["kind"]](ctx, spec)
        result["headline"], result["headline_note"] = headline(spec["kind"], result["values"])
        progress(f"{spec['id']} {verdict(result['passed'])}: {result['result']}")
        records.append(result)
    return {
        "seeds": plan["seeds"],
        "minutes_per_move": plan["minutes_per_move"],
        "planner": plan["planner"],
        "walking_speed_mps": config.WALKING_SPEED_MPS,
        "scenarios": records,
    }
