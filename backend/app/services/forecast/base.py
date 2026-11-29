"""Common interface of the crowd forecasters.

A forecaster looks at the per-minute people counts of one camera (oldest
first, one value per minute, no gaps) and predicts the count `h` minutes after
the last observed minute, for every horizon in HORIZONS. `at` is the local time
of the scene at the last observed minute; only time-aware models need it.
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from datetime import datetime
from typing import Protocol

HORIZONS: tuple[int, ...] = (5, 15, 30)


class Forecaster(Protocol):
    name: str
    min_history: int

    def predict(self, history: Sequence[float], at: datetime | None = None) -> dict[int, float]: ...


def time_of_day(at: datetime) -> tuple[float, float]:
    """Clock time on a circle, so 23:59 and 00:00 are neighbours."""
    angle = 2 * math.pi * (at.hour * 60 + at.minute) / 1440
    return math.sin(angle), math.cos(angle)


def require_time(at: datetime | None, name: str) -> datetime:
    if at is None:
        raise ValueError(f"{name} needs the time of the last observed minute")
    return at


def check_history(history: Sequence[float], min_history: int) -> None:
    if len(history) < min_history:
        raise ValueError(f"Need at least {min_history} minutes of history, got {len(history)}")
