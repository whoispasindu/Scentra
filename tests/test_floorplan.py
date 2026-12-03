from collections import deque

import numpy as np
import pytest

from scentra import config, policies
from scentra.custom import StressOptions, run_custom
from scentra.floorplan import FloorPlan, layout_from_dict
from scentra.layout import Warehouse, occupancy
from scentra.planner import heal
from scentra.routing import route_distances
from scentra.twin import Twin
from scentra.workload import build_workload

CORRIDOR = ("#.#", "#.#", "#.#", ".D.")


def aisle_block(width: int, height: int, docks: tuple[int, ...]) -> list[list[str]]:
    """Double-sided racks between vertical aisles, cross aisles top and bottom, dispatch below."""
    grid = [["." for _ in range(width)] for _ in range(height)]
    for r in range(1, height - 2):
        for c in range(width):
            if c % 3 != 0:
                grid[r][c] = "#"
    grid[height - 1] = ["X"] * width
    for c in docks:
        grid[height - 1][c] = "D"
    return grid


def plan(grid: list[list[str]], **kwargs) -> FloorPlan:
    return FloorPlan(rows=tuple("".join(row) for row in grid), **kwargs)


def l_shape() -> FloorPlan:
    grid = aisle_block(31, 30, (15,))
    for r in range(0, 14):
        for c in range(16, 31):
            grid[r][c] = "X"
    for c in range(16, 31):
        grid[14][c] = "."
    return plan(grid)


def u_shape() -> FloorPlan:
    grid = aisle_block(34, 28, (3, 30))
    for r in range(0, 16):
        for c in range(13, 21):
            grid[r][c] = "X"
    for c in range(13, 21):
        grid[16][c] = "."
    return plan(grid, cell_size=1.5, levels=3)


def islands() -> FloorPlan:
    grid = [["." for _ in range(40)] for _ in range(26)]
    for top, left in ((2, 2), (2, 22), (14, 6), (14, 26)):
        for r in range(top, top + 8):
            for c in range(left, left + 12):
                if (c - left) % 4 in (1, 2):
                    grid[r][c] = "#"
    for r, c in ((11, 10), (11, 30), (5, 18), (20, 20)):
        grid[r][c] = "X"
    grid[25] = ["X"] * 40
    grid[25][20] = "D"
    return plan(grid, cell_size=0.8, levels=6)


def cross_dock() -> FloorPlan:
    grid = aisle_block(28, 24, (5, 22))
    grid[0] = ["X"] * 28
    grid[0][14] = "D"
    grid[1] = ["."] * 28
    return plan(grid, cell_size=2.5, levels=2)


def tiny() -> FloorPlan:
    return FloorPlan(rows=("#.#",) * 30 + (".D.",), levels=7)


def large() -> FloorPlan:
    return plan(aisle_block(118, 70, (30, 88)), cell_size=1.2, levels=4)


SHAPES = {
    "L": l_shape,
    "U": u_shape,
    "islands": islands,
    "cross-dock": cross_dock,
    "tiny": tiny,
}


def reference_steps(floor: FloorPlan, start: tuple[int, int]) -> dict[tuple[int, int], int]:
    seen = {start: 0}
    queue = deque([start])
    while queue:
        r, c = queue.popleft()
        for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            nr, nc = r + dr, c + dc
            if 0 <= nr < floor.height and 0 <= nc < floor.width and (nr, nc) not in seen:
                if floor.rows[nr][nc] in ".D":
                    seen[(nr, nc)] = seen[(r, c)] + 1
                    queue.append((nr, nc))
    return seen


def test_rejects_bad_plans():
    with pytest.raises(ValueError, match="same number of cells"):
        FloorPlan(rows=("#.D", "#."))
    with pytest.raises(ValueError, match="unknown cell codes"):
        FloorPlan(rows=("#.D", "#.Q"))
    with pytest.raises(ValueError, match="dispatch"):
        FloorPlan(rows=("#..", "#.."))
    with pytest.raises(ValueError, match="rack"):
        FloorPlan(rows=("...", "..D"))
    with pytest.raises(ValueError, match="levels"):
        FloorPlan(rows=("#.D",), levels=0)


def test_rack_walled_in_cannot_be_reached():
    walled = FloorPlan(rows=("XXX..", "X#X..", "XXX.D"))
    with pytest.raises(ValueError, match="cannot be reached"):
        _ = walled.geometry


def test_separate_areas_are_rejected():
    split = FloorPlan(rows=("#.X.#", "#.X.#", ".DX.D"))
    with pytest.raises(ValueError, match="cut off"):
        _ = split.network


def test_hand_worked_corridor():
    floor = FloorPlan(rows=CORRIDOR, levels=2)
    assert floor.n_slots == 12
    assert floor.label(0) == "R01-C01-L1"
    assert floor.label(3) == "R01-C03-L2"
    top_left, low_left = 0, 8
    assert floor.geometry.cost[top_left] == pytest.approx(6.0)
    assert floor.geometry.cost[low_left] == pytest.approx(2.0)
    assert floor.route_distance(np.array([top_left])) == pytest.approx(6.0)
    assert floor.route_distance(np.array([top_left, 2])) == pytest.approx(6.0)
    assert floor.route_distance(np.array([top_left, low_left])) == pytest.approx(1 + 4 + 3)


def test_cell_size_scales_every_distance():
    one = FloorPlan(rows=CORRIDOR)
    half = FloorPlan(rows=CORRIDOR, cell_size=0.5)
    picks = np.array([0, 8, 4])
    assert half.route_distance(picks) == pytest.approx(one.route_distance(picks) / 2)
    assert np.allclose(half.geometry.cost * 2, one.geometry.cost, atol=0.05)


@pytest.mark.parametrize("name", sorted(SHAPES))
def test_distances_are_exact_shortest_paths(name):
    floor = SHAPES[name]()
    network = floor.network
    between = network.between_steps.astype(int)
    assert np.array_equal(between, between.T)
    rng = np.random.default_rng(0)
    for a in rng.choice(len(network.access_cells), size=min(6, len(network.access_cells))):
        reference = reference_steps(floor, tuple(int(v) for v in network.access_cells[a]))
        expected = [reference[tuple(int(v) for v in cell)] for cell in network.access_cells]
        assert list(between[a]) == expected
    sample = rng.choice(len(between), size=(200, 3))
    i, j, k = sample.T
    assert np.all(between[i, k] <= between[i, j] + between[j, k])


@pytest.mark.parametrize("name", sorted(SHAPES))
def test_routes_are_consistent(name):
    floor = SHAPES[name]()
    rng = np.random.default_rng(1)
    sizes = rng.integers(1, 40, size=60)
    slots = rng.integers(0, floor.n_slots, size=int(sizes.sum()))
    starts = np.concatenate(([0], np.cumsum(sizes)[:-1]))
    together = route_distances(slots, starts, floor)
    ends = np.append(starts, len(slots))
    one_by_one = [
        floor.route_distance(slots[a:b]) for a, b in zip(ends[:-1], ends[1:], strict=True)
    ]
    assert np.allclose(together, one_by_one)
    network = floor.network
    for a, b, metres in zip(ends[:-1], ends[1:], together, strict=True):
        picks = slots[a:b]
        reach = network.to_dock[network.access[picks // floor.levels]]
        assert metres >= 2 * reach.max() - 1e-9
        if (floor.grid == "D").sum() == 1:
            assert metres <= 2 * reach.sum() + 1e-9
        assert floor.route_distance(picks[::-1]) == pytest.approx(metres)
        assert floor.route_distance(np.concatenate([picks, picks])) == pytest.approx(metres)


def test_slot_order_follows_walking_distance():
    floor = l_shape()
    g = floor.geometry
    reach = floor.network.to_dock[floor.network.access[g.bay]]
    assert np.all(np.diff(reach[g.order]) >= 0)
    assert np.array_equal(g.order[g.rank], np.arange(floor.n_slots))


@pytest.mark.parametrize("name", sorted(SHAPES))
def test_planner_obeys_its_rules_on_any_shape(name):
    floor = SHAPES[name]()
    rng = np.random.default_rng(2)
    n_skus = min(floor.n_slots - 3, 300)
    slot_of = rng.permutation(floor.n_slots)[:n_skus]
    trail = rng.gamma(0.6, 4.0, size=n_skus)
    before = slot_of.copy()
    theta, budget = 1.0, 10
    moves = heal(slot_of, trail, budget, theta, floor, retarget=True)
    assert 0 < sum(m.cost for m in moves) <= budget
    assert len(set(slot_of.tolist())) == n_skus
    cost = floor.geometry.cost
    moved = [m.sku for m in moves] + [m.partner for m in moves if m.partner >= 0]
    assert len(moved) == len(set(moved))
    for m in moves:
        assert before[m.sku] == m.from_slot and slot_of[m.sku] == m.to_slot
        assert cost[m.to_slot] < cost[m.from_slot] - config.MIN_GAIN_DISTANCE
        if m.partner >= 0:
            assert trail[m.sku] > (1 + theta) * trail[m.partner]
            assert slot_of[m.partner] == m.from_slot


def tuned() -> config.PlannerParams:
    return config.PlannerParams(rho=0.05, theta=1.0, budget=10, retarget=True)


@pytest.mark.parametrize("name", sorted(SHAPES))
def test_scentra_walks_less_than_static_on_any_shape(name, small_lines):
    floor = SHAPES[name]()
    result = run_custom(small_lines, floor, tuned(), seed=1)
    rows = {row["policy"]: row for row in result.summary()}
    assert rows["scentra"]["metres_per_order"] < rows["static"]["metres_per_order"]
    test_days = len(result.results["scentra"].monthly_metres_per_order) * 31
    assert 0 < rows["scentra"]["moves"] <= tuned().budget * test_days
    assert result.tonight
    assert all(row["to_location"].startswith("R") for row in result.tonight)
    again = run_custom(small_lines, floor, tuned(), seed=1)
    assert again.summary() == result.summary()


def test_twin_keeps_one_product_per_slot(small_lines):
    floor = u_shape()
    workload = build_workload(small_lines, "2024-03-01")
    twin = Twin(workload, policies.SCENTRA, 3, tuned(), warehouse=floor)
    twin.run()
    placed = twin.slot_of[twin.slot_of >= 0]
    assert len(np.unique(placed)) == len(placed)
    assert placed.max() < floor.n_slots
    assert (occupancy(twin.slot_of, floor.n_slots) >= 0).sum() == len(placed)


def test_blocked_bays_stress_runs_on_a_floor_plan(small_lines):
    result = run_custom(
        small_lines, l_shape(), tuned(), seed=1, stress=StressOptions(block_days=10)
    )
    assert any("10 bays nearest dispatch" in w for w in result.warnings)
    assert result.results["scentra"].orders > 0


def test_large_plan_builds_and_routes():
    floor = large()
    assert floor.n_slots > 20_000
    summary = floor.summary()
    assert summary["dispatch_cells"] == 2
    assert summary["farthest_rack_m"] > summary["nearest_rack_m"]
    rng = np.random.default_rng(4)
    sizes = rng.integers(1, 30, size=200)
    slots = rng.integers(0, floor.n_slots, size=int(sizes.sum()))
    metres = route_distances(slots, np.concatenate(([0], np.cumsum(sizes)[:-1])), floor)
    assert np.all(metres > 0)


def test_site_location_codes_name_the_slots():
    codes = tuple(f"Z{n:03d}" for n in range(12))
    floor = FloorPlan(rows=CORRIDOR, levels=2, labels=codes)
    assert floor.label(0) == "Z000"
    assert floor.label(11) == "Z011"
    assert layout_from_dict(floor.to_dict()) == floor
    with pytest.raises(ValueError, match="give one per slot"):
        FloorPlan(rows=CORRIDOR, levels=2, labels=codes[:5])
    with pytest.raises(ValueError, match="used twice"):
        FloorPlan(rows=CORRIDOR, levels=2, labels=codes[:11] + ("Z000",))


def test_move_list_uses_site_codes(small_lines):
    floor = l_shape()
    named = FloorPlan(
        rows=floor.rows,
        levels=floor.levels,
        labels=tuple(f"LOC{n}" for n in range(floor.n_slots)),
    )
    result = run_custom(small_lines, named, tuned(), seed=1)
    assert result.tonight
    assert all(row["from_location"].startswith("LOC") for row in result.tonight)
    plain = run_custom(small_lines, floor, tuned(), seed=1)
    assert result.summary() == plain.summary()


def test_settings_round_trip():
    floor = u_shape()
    again = layout_from_dict(floor.to_dict())
    assert again == floor
    assert isinstance(layout_from_dict(Warehouse().to_dict()), Warehouse)
