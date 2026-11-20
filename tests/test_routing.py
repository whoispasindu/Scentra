import numpy as np
import pytest

from scentra.routing import route_distance


def slot(aisle: int, bay: int, offset: int = 0) -> int:
    return aisle * 240 + bay * 8 + offset


def test_single_pick_uses_far_aisle_return_leg():
    distance = route_distance(np.array([slot(9, 0)]))
    horizontal = 2 + 0 + 2 + 6
    vertical = 2 * (0.6 + 1.0)
    assert distance == pytest.approx(horizontal + vertical)
    assert distance == pytest.approx(13.2)


def test_two_aisles_traverse_both_fully():
    distance = route_distance(np.array([slot(9, 3), slot(10, 20)]))
    assert distance == pytest.approx(14 + 2 * 38)
    assert distance == pytest.approx(90.0)


def test_three_aisles_return_from_farthest_pick_of_last_aisle():
    slots = np.array([slot(0, 5), slot(1, 0), slot(2, 3), slot(2, 10)])
    distance = route_distance(slots)
    horizontal = 38 + 8 + 30 + 6
    vertical = 2 * 38 + 2 * (10.5 * 1.2 + 1.0)
    assert distance == pytest.approx(horizontal + vertical)
    assert distance == pytest.approx(185.2)


def test_repeat_picks_in_one_aisle_do_not_add_distance():
    one = route_distance(np.array([slot(4, 2)]))
    many = route_distance(np.array([slot(4, 2), slot(4, 2, 5), slot(4, 2, 7)]))
    assert one == pytest.approx(many)


def test_distance_is_independent_of_pick_order():
    slots = np.array([slot(3, 4), slot(15, 9), slot(7, 29), slot(11, 1)])
    assert route_distance(slots) == pytest.approx(route_distance(slots[::-1]))
