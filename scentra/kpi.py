from dataclasses import asdict, dataclass, field

from scentra import config


@dataclass
class RunResult:
    """Outcome of one simulated test year."""

    policy: str
    seed: int
    rho: float
    theta: float
    budget: int
    scan_drop: float
    total_metres: float
    orders: int
    lines: int
    moves: int
    days: int
    violations: int = 0
    emergency_moves: int = 0
    blocked_picks: int = 0
    monthly_metres: dict[str, float] = field(default_factory=dict)
    monthly_orders: dict[str, int] = field(default_factory=dict)
    daily_metres: list[float] = field(default_factory=list, repr=False)
    daily_orders: list[int] = field(default_factory=list, repr=False)

    @property
    def km(self) -> float:
        return self.total_metres / 1000

    @property
    def metres_per_order(self) -> float:
        return self.total_metres / self.orders

    @property
    def metres_per_line(self) -> float:
        return self.total_metres / self.lines

    @property
    def monthly_metres_per_order(self) -> dict[str, float]:
        return {m: d / self.monthly_orders[m] for m, d in self.monthly_metres.items()}

    def window_metres_per_order(self, first_day: int, last_day: int) -> float:
        """Walking per order over picking days first_day..last_day-1 (zero-based)."""
        metres = sum(self.daily_metres[first_day:last_day])
        orders = sum(self.daily_orders[first_day:last_day])
        return metres / orders if orders else float("nan")

    def to_dict(self, include_daily: bool = False) -> dict:
        record = asdict(self)
        if not include_daily:
            record.pop("daily_metres")
            record.pop("daily_orders")
        record.update(
            km=self.km,
            metres_per_order=self.metres_per_order,
            metres_per_line=self.metres_per_line,
            monthly_metres_per_order=self.monthly_metres_per_order,
        )
        return record


def walking_hours_saved(baseline: RunResult, result: RunResult) -> float:
    """Hours of walking avoided versus the baseline at the assumed walking speed."""
    return (baseline.total_metres - result.total_metres) / config.WALKING_SPEED_MPS / 3600


def net_labour_hours(baseline: RunResult, result: RunResult, minutes_per_move: float) -> float:
    """Walking hours saved minus the hours spent making moves."""
    return walking_hours_saved(baseline, result) - result.moves * minutes_per_move / 60
