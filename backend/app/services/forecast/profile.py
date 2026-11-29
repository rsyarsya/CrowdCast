"""Forecast from the typical crowd at each time of night, learned from past nights.

The profile is the mean count per clock-time bin over the training nights. The
adjusted version also carries over part of how far the last minutes are above
or below the profile ("tonight is busier than usual"); how much is carried over
is fitted per horizon. Fitting needs numpy; predicting is plain Python.
"""

from __future__ import annotations

import json
from collections.abc import Sequence
from datetime import datetime, timedelta
from pathlib import Path

from app.services.forecast.base import HORIZONS, check_history, require_time

MINUTES_PER_DAY = 1440


class ProfileForecaster:
    def __init__(
        self,
        bin_minutes: int,
        profile: list[float | None],
        alpha: dict[int, float],
        window: int = 5,
    ) -> None:
        if len(profile) != MINUTES_PER_DAY // bin_minutes:
            raise ValueError("The profile needs one value per bin of the day")
        self.bin_minutes = bin_minutes
        self.profile = profile
        self.alpha = alpha
        self.window = window
        self.min_history = window
        adjusted = any(a != 0 for a in alpha.values())
        self.name = f"profile_{bin_minutes}m" + ("_adjusted" if adjusted else "")

    def level(self, at: datetime) -> float | None:
        return self.profile[(at.hour * 60 + at.minute) // self.bin_minutes]

    def predict(self, history: Sequence[float], at: datetime | None = None) -> dict[int, float]:
        check_history(history, self.min_history)
        at = require_time(at, self.name)
        recent = sum(history[-self.window :]) / self.window
        now = self.level(at)
        anomaly = 0.0 if now is None else recent - now
        out = {}
        for h in HORIZONS:
            future = self.level(at + timedelta(minutes=h))
            # Outside the hours seen in training, fall back to the recent mean.
            out[h] = recent if future is None else max(0.0, future + self.alpha[h] * anomaly)
        return out

    @classmethod
    def fit(
        cls,
        segments: Sequence[tuple[Sequence[float], Sequence[datetime]]],
        bin_minutes: int = 10,
        window: int = 5,
        adjust: bool = True,
    ) -> ProfileForecaster:
        """`segments`: gap-free (counts, times) pairs, one per training night."""
        import numpy as np

        if MINUTES_PER_DAY % bin_minutes:
            raise ValueError("bin_minutes must divide a day")
        sums = np.zeros(MINUTES_PER_DAY // bin_minutes)
        counts = np.zeros_like(sums)
        for values, times in segments:
            for v, t in zip(values, times):
                b = (t.hour * 60 + t.minute) // bin_minutes
                sums[b] += v
                counts[b] += 1
        profile = [float(s / c) if c else None for s, c in zip(sums, counts)]
        model = cls(bin_minutes, profile, {h: 0.0 for h in HORIZONS}, window)
        if not adjust:
            return model

        alpha = {}
        for h in HORIZONS:
            xs, ys = [], []
            for values, times in segments:
                for i in range(window - 1, len(values) - h):
                    now, future = model.level(times[i]), model.level(times[i + h])
                    if now is None or future is None:
                        continue
                    xs.append(sum(values[i - window + 1 : i + 1]) / window - now)
                    ys.append(values[i + h] - future)
            x, y = np.asarray(xs), np.asarray(ys)
            alpha[h] = float(np.clip((x @ y) / (x @ x), 0.0, 1.0)) if len(x) and x @ x > 0 else 0.0
        return cls(bin_minutes, profile, alpha, window)

    def to_dict(self) -> dict:
        return {
            "type": "profile",
            "bin_minutes": self.bin_minutes,
            "window": self.window,
            "profile": self.profile,
            "alpha": {str(h): self.alpha[h] for h in HORIZONS},
        }

    @classmethod
    def from_dict(cls, data: dict) -> ProfileForecaster:
        return cls(
            int(data["bin_minutes"]),
            [None if v is None else float(v) for v in data["profile"]],
            {int(h): float(a) for h, a in data["alpha"].items()},
            int(data["window"]),
        )

    def save(self, path: Path) -> None:
        path.write_text(json.dumps(self.to_dict()), encoding="utf-8")
