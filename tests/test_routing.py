import numpy as np
import pytest

from scentra.layout import Warehouse
from scentra.routing import route_distance, route_distances, route_path


def slot(aisle: int, bay: int, offset: int = 0) -> int:
    return aisle * 240 + bay * 8 + offset


def test_single_pick_uses_far_aisle_return_leg():
    distance = route_distance(np.array([slot(9, 0)]))
    assert distance == pytest.approx((2 + 0 + 2 + 6) + 2 * (0.6 + 1.0))
    assert distance == pytest.approx(13.2)


def test_two_aisles_traverse_both_fully():
    distance = route_distance(np.array([slot(9, 3), slot(10, 20)]))
    assert distance == pytest.approx(14 + 2 * 38)


def test_three_aisles_return_from_farthest_pick_of_last_aisle():
    slots = np.array([slot(0, 5), slot(1, 0), slot(2, 3), slot(2, 10)])
    distance = route_distance(slots)
    assert distance == pytest.approx((38 + 8 + 30 + 6) + 2 * 38 + 2 * (10.5 * 1.2 + 1.0))
    assert distance == pytest.approx(185.2)


def test_repeat_picks_in_one_aisle_do_not_add_distance():
    one = route_distance(np.array([slot(4, 2)]))
    many = route_distance(np.array([slot(4, 2), slot(4, 2, 5), slot(4, 2, 7)]))
    assert one == pytest.approx(many)


def test_distance_is_independent_of_pick_order():
    slots = np.array([slot(3, 4), slot(15, 9), slot(7, 29), slot(11, 1)])
    assert route_distance(slots) == pytest.approx(route_distance(slots[::-1]))


@pytest.mark.parametrize(
    "warehouse",
    [Warehouse(), Warehouse(aisles=5, bays=8, levels=3, sides=1, dispatch="left")],
)
def test_batch_routing_matches_single_order_routing(warehouse):
    rng = np.random.default_rng(4)
    sizes = rng.integers(1, 25, size=400)
    slots = rng.integers(0, warehouse.n_slots, size=sizes.sum())
    starts = np.concatenate(([0], np.cumsum(sizes)[:-1]))
    batch = route_distances(slots, starts, warehouse)
    single = [
        route_distance(slots[s : s + n], warehouse) for s, n in zip(starts, sizes, strict=True)
    ]
    assert batch == pytest.approx(single)


def test_dispatch_on_the_left_changes_the_horizontal_leg():
    w = Warehouse(aisles=5, bays=10, levels=1, sides=1, dispatch="left")
    distance = route_distance(np.array([w.slot_at(4, 0, 0, 0)]), w)
    assert distance == pytest.approx((16 + 0 + 16 + 6) + 2 * (0.6 + 1.0))


def test_route_path_length_equals_route_distance():
    slots = np.array([slot(0, 5), slot(1, 0), slot(2, 3), slot(2, 10), slot(12, 7)])
    points = np.array(route_path(slots))
    length = np.abs(np.diff(points, axis=0)).sum()
    assert length == pytest.approx(route_distance(slots))
