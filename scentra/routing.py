import numpy as np

from scentra.floorplan import FloorPlan, Layout
from scentra.layout import DEFAULT_WAREHOUSE, Warehouse


def route_distance(slots: np.ndarray, warehouse: Layout = DEFAULT_WAREHOUSE) -> float:
    """Walking distance in metres for one order picking the given slots: S-shape in a
    rectangular warehouse, nearest-next-pick along the aisles of a drawn floor plan."""
    if isinstance(warehouse, FloorPlan):
        return warehouse.route_distance(slots)
    geometry = warehouse.geometry
    aisles = geometry.aisle[slots]
    visited = np.unique(aisles)
    xs = visited * warehouse.aisle_pitch
    x_min, x_max = xs.min(), xs.max()
    x_dispatch = warehouse.x_dispatch
    horizontal = (
        abs(x_dispatch - x_min)
        + (x_max - x_min)
        + abs(x_max - x_dispatch)
        + 2 * warehouse.depot_offset
    )
    count = len(visited)
    if count % 2 == 0:
        vertical = count * warehouse.traverse_length
    else:
        farthest = geometry.y[slots[aisles == visited.max()]].max() + warehouse.cross_aisle / 2
        vertical = (count - 1) * warehouse.traverse_length + 2 * farthest
    return float(horizontal + vertical)


def route_distances(
    slots: np.ndarray, order_starts: np.ndarray, warehouse: Layout = DEFAULT_WAREHOUSE
) -> np.ndarray:
    """Distance for many orders at once; order i picks slots[order_starts[i]:next start]."""
    if isinstance(warehouse, FloorPlan):
        return warehouse.route_distances(slots, order_starts)
    n_orders = len(order_starts)
    if n_orders == 0:
        return np.zeros(0)
    geometry = warehouse.geometry
    lengths = np.diff(np.append(order_starts, len(slots))).astype(np.intp)
    order_of_pick = np.repeat(np.arange(n_orders), lengths)
    pick_aisle = geometry.aisle[slots]
    keys = np.unique(order_of_pick * warehouse.aisles + pick_aisle)
    key_order = keys // warehouse.aisles
    key_aisle = keys % warehouse.aisles
    group_starts = np.flatnonzero(np.r_[True, key_order[1:] != key_order[:-1]])
    visited = np.diff(np.append(group_starts, len(keys)))
    first_aisle = key_aisle[group_starts]
    last_aisle = np.maximum.reduceat(key_aisle, group_starts)
    x_min = first_aisle * warehouse.aisle_pitch
    x_max = last_aisle * warehouse.aisle_pitch
    x_dispatch = warehouse.x_dispatch
    horizontal = (
        np.abs(x_dispatch - x_min)
        + (x_max - x_min)
        + np.abs(x_max - x_dispatch)
        + 2 * warehouse.depot_offset
    )
    in_last_aisle = pick_aisle == last_aisle[order_of_pick]
    farthest = np.full(n_orders, -np.inf)
    np.maximum.at(farthest, order_of_pick[in_last_aisle], geometry.y[slots[in_last_aisle]])
    farthest += warehouse.cross_aisle / 2
    even = visited % 2 == 0
    vertical = np.where(
        even,
        visited * warehouse.traverse_length,
        (visited - 1) * warehouse.traverse_length + 2 * farthest,
    )
    return horizontal + vertical


def route_path(
    slots: np.ndarray, warehouse: Warehouse = DEFAULT_WAREHOUSE
) -> list[tuple[float, float]]:
    """Corner points (x, y) of the S-shape tour; its length equals route_distance."""
    geometry = warehouse.geometry
    aisles = geometry.aisle[slots]
    visited = np.unique(aisles)
    x_dispatch = warehouse.x_dispatch
    front = -warehouse.cross_aisle / 2
    back = warehouse.aisle_length + warehouse.cross_aisle / 2
    dock = (x_dispatch, front - warehouse.depot_offset)
    points = [dock, (x_dispatch, front)]
    for index, aisle in enumerate(visited):
        x = float(aisle * warehouse.aisle_pitch)
        if index == len(visited) - 1 and len(visited) % 2 == 1:
            turn = float(geometry.y[slots[aisles == aisle]].max())
            points += [(x, front), (x, turn), (x, front)]
        elif index % 2 == 0:
            points += [(x, front), (x, back)]
        else:
            points += [(x, back), (x, front)]
    points += [(x_dispatch, front), dock]
    return points
