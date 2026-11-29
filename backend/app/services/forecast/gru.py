"""Small GRU network that reads the last `lags` minutes and predicts all horizons at once.

With `time_features`, every step also gets the clock time as sin and cos.
Needs torch (requirements-ai.txt). Counts are normalized with the mean and
standard deviation of the TRAINING data only, so no information from the
validation or test period leaks into the model.
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime, timedelta
from pathlib import Path

import numpy as np
import torch
from torch import nn

from app.services.forecast.base import HORIZONS, check_history, require_time, time_of_day


class _GruNet(nn.Module):
    def __init__(self, hidden: int, inputs: int = 1) -> None:
        super().__init__()
        self.gru = nn.GRU(input_size=inputs, hidden_size=hidden, batch_first=True)
        self.head = nn.Linear(hidden, len(HORIZONS))

    def forward(self, x: torch.Tensor) -> torch.Tensor:  # x: (batch, lags, inputs)
        _, last_hidden = self.gru(x)
        return self.head(last_hidden[-1])


def step_times(at: datetime, lags: int) -> np.ndarray:
    """sin/cos clock time of each minute in the window ending at `at`: (lags, 2)."""
    return np.array([time_of_day(at - timedelta(minutes=lags - 1 - i)) for i in range(lags)])


class GruForecaster:
    def __init__(
        self, net: _GruNet, lags: int, mean: float, std: float, hidden: int, time_features: bool = False
    ) -> None:
        self.net = net.eval()
        self.lags = lags
        self.min_history = lags
        self.mean = mean
        self.std = std
        self.hidden = hidden
        self.time_features = time_features
        self.name = f"gru_h{hidden}_lag{lags}" + ("_time" if time_features else "")

    def _inputs(self, windows: np.ndarray, times: np.ndarray | None) -> torch.Tensor:
        x = ((windows - self.mean) / self.std)[..., None]
        if self.time_features:
            if times is None:
                raise ValueError(f"{self.name} needs the clock time of each window")
            x = np.concatenate([x, times], axis=-1)
        return torch.tensor(x, dtype=torch.float32)

    def predict(self, history: Sequence[float], at: datetime | None = None) -> dict[int, float]:
        check_history(history, self.min_history)
        times = step_times(require_time(at, self.name), self.lags)[None] if self.time_features else None
        out = self.predict_many(np.asarray(history[-self.lags :], dtype=float)[None], times)[0]
        return {h: float(v) for h, v in zip(HORIZONS, out)}

    def predict_many(self, windows: np.ndarray, times: np.ndarray | None = None) -> np.ndarray:
        """Batch prediction: windows (n, lags), times (n, lags, 2) -> (n, len(HORIZONS))."""
        self.net.eval()
        with torch.no_grad():
            return (self.net(self._inputs(windows, times)) * self.std + self.mean).numpy()

    @classmethod
    def fit(
        cls,
        X_train: np.ndarray,
        y_train: np.ndarray,
        X_val: np.ndarray,
        y_val: np.ndarray,
        mean: float,
        std: float,
        hidden: int = 16,
        epochs: int = 300,
        lr: float = 0.01,
        patience: int = 30,
        seed: int = 0,
        T_train: np.ndarray | None = None,
        T_val: np.ndarray | None = None,
    ) -> GruForecaster:
        """Train with early stopping: keep the weights with the lowest validation loss.

        Passing T_train and T_val, the (n, lags, 2) clock times, turns on time features.
        """
        torch.manual_seed(seed)
        time_features = T_train is not None
        net = _GruNet(hidden, 3 if time_features else 1)
        shell = cls(net, X_train.shape[1], mean, std, hidden, time_features)
        opt = torch.optim.Adam(net.parameters(), lr=lr)
        loss_fn = nn.L1Loss()  # MAE, the metric we report

        xt, yt = shell._inputs(X_train, T_train), torch.tensor((y_train - mean) / std, dtype=torch.float32)
        xv, yv = shell._inputs(X_val, T_val), torch.tensor((y_val - mean) / std, dtype=torch.float32)
        best, best_state, waited = float("inf"), None, 0
        for _ in range(epochs):
            net.train()
            opt.zero_grad()
            loss_fn(net(xt), yt).backward()
            opt.step()
            net.eval()
            with torch.no_grad():
                val_loss = loss_fn(net(xv), yv).item()
            if val_loss < best - 1e-5:
                best, waited = val_loss, 0
                best_state = {k: v.clone() for k, v in net.state_dict().items()}
            else:
                waited += 1
                if waited >= patience:
                    break
        net.load_state_dict(best_state)
        return cls(net, X_train.shape[1], mean, std, hidden, time_features)

    def save(self, path: Path) -> None:
        torch.save(
            {
                "type": "gru",
                "state_dict": self.net.state_dict(),
                "lags": self.lags,
                "mean": self.mean,
                "std": self.std,
                "hidden": self.hidden,
                "time_features": self.time_features,
            },
            path,
        )

    @classmethod
    def load(cls, path: Path) -> GruForecaster:
        data = torch.load(path, map_location="cpu", weights_only=True)
        time_features = bool(data.get("time_features", False))
        net = _GruNet(data["hidden"], 3 if time_features else 1)
        net.load_state_dict(data["state_dict"])
        return cls(net, data["lags"], data["mean"], data["std"], data["hidden"], time_features)
