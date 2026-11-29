"""Linear regression on the last `lags` minutes, one model per horizon.

With `time_features`, the clock time of the last minute (as sin and cos) is
added to the inputs. Fitting needs numpy (experiments); predicting is plain
Python, so a fitted model saved as JSON runs anywhere.
"""

from __future__ import annotations

import json
from collections.abc import Sequence
from datetime import datetime
from pathlib import Path

from app.services.forecast.base import HORIZONS, check_history, require_time, time_of_day


class LinearLagForecaster:
    def __init__(
        self,
        lags: int,
        coef: dict[int, list[float]],
        intercept: dict[int, float],
        time_features: bool = False,
    ) -> None:
        n_inputs = lags + (2 if time_features else 0)
        if any(len(coef[h]) != n_inputs for h in HORIZONS):
            raise ValueError("Each horizon needs one coefficient per input")
        self.lags = lags
        self.min_history = lags
        self.coef = coef
        self.intercept = intercept
        self.time_features = time_features
        self.name = f"linear_lag{lags}" + ("_time" if time_features else "")

    def predict(self, history: Sequence[float], at: datetime | None = None) -> dict[int, float]:
        check_history(history, self.min_history)
        x = list(history[-self.lags :])
        if self.time_features:
            x.extend(time_of_day(require_time(at, self.name)))
        return {h: self.intercept[h] + sum(w * v for w, v in zip(self.coef[h], x)) for h in HORIZONS}

    @classmethod
    def fit(cls, series: Sequence[float], lags: int = 30, ridge: float = 1.0) -> LinearLagForecaster:
        """Fit on one gap-free series: predict series[i + h] from series[i - lags + 1 : i + 1]."""
        import numpy as np

        values = np.asarray(series, dtype=float)
        last = len(values) - max(HORIZONS)
        if last <= lags:
            raise ValueError("Series is too short for these lags and horizons")
        X = np.stack([values[i - lags + 1 : i + 1] for i in range(lags - 1, last)])
        y = np.stack([[values[i + h] for h in HORIZONS] for i in range(lags - 1, last)])
        return cls.fit_windows(X, y, ridge)

    @classmethod
    def fit_windows(cls, X, y, ridge: float = 1.0, times=None) -> LinearLagForecaster:
        """Ridge regression on prepared windows.

        X: (n, lags) counts, y: (n, len(HORIZONS)) targets, times: optional
        (n, 2) sin/cos of the last minute. Ridge adds `ridge * ||w||^2` to the
        squared error, which keeps the weights small and stable when
        neighbouring minutes are strongly correlated.
        """
        import numpy as np

        lags = X.shape[1]
        if times is not None:
            X = np.hstack([X, times])
        mean_x = X.mean(axis=0)
        Xc = X - mean_x
        coef, intercept = {}, {}
        for k, h in enumerate(HORIZONS):
            mean_y = y[:, k].mean()
            # Solve (Xc^T Xc + ridge I) w = Xc^T (y - mean_y); the intercept is not penalized.
            w = np.linalg.solve(Xc.T @ Xc + ridge * np.eye(X.shape[1]), Xc.T @ (y[:, k] - mean_y))
            coef[h] = w.tolist()
            intercept[h] = float(mean_y - mean_x @ w)
        return cls(lags, coef, intercept, time_features=times is not None)

    def to_dict(self) -> dict:
        return {
            "type": "linear",
            "lags": self.lags,
            "time_features": self.time_features,
            "coef": {str(h): self.coef[h] for h in HORIZONS},
            "intercept": {str(h): self.intercept[h] for h in HORIZONS},
        }

    @classmethod
    def from_dict(cls, data: dict) -> LinearLagForecaster:
        return cls(
            data["lags"],
            {int(h): [float(v) for v in w] for h, w in data["coef"].items()},
            {int(h): float(b) for h, b in data["intercept"].items()},
            bool(data.get("time_features", False)),
        )

    def save(self, path: Path) -> None:
        path.write_text(json.dumps(self.to_dict()), encoding="utf-8")
