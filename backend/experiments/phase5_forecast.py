"""Compare crowd forecasters (5, 15, 30 minutes ahead) on the multi-night dataset.

Run from the backend folder after `phase3_dataset.py build`:
    .\\.venv\\Scripts\\python.exe experiments\\phase5_forecast.py --normal 4 --ramai 12

The data is split by night: models learn from the --train nights, the --val
night chooses the model and its settings, and the --test night, which no model
has seen, gives the final numbers. Windows never cross from one night into the
next. The model with the lowest mean validation MAE is saved to
data/models/forecast/<camera>.json or .pt for the vision worker, unless
--choose names another candidate (for example a simpler model that is about
as accurate).

Time-aware models (profile, *_time) also get the local clock time of the
scene, so they can learn that some hours of the night are busier than others.
"""

from __future__ import annotations

import argparse
import sys
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

import numpy as np
import pandas as pd

BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

from app.services.forecast.base import HORIZONS, time_of_day  # noqa: E402
from app.services.forecast.baselines import MovingAverageForecaster, NaiveForecaster  # noqa: E402
from app.services.forecast.linear import LinearLagForecaster  # noqa: E402
from app.services.forecast.metrics import score  # noqa: E402
from app.services.forecast.profile import ProfileForecaster  # noqa: E402
from app.services.vision.classifier import StatusThresholds, classify  # noqa: E402

DATASET = BACKEND_DIR / "experiments" / "outputs" / "phase3" / "kabukicho_minutes.csv"
OUT_DIR = BACKEND_DIR / "experiments" / "outputs" / "phase5"
MODELS_DIR = BACKEND_DIR / "data" / "models" / "forecast"
LAGS = 30


@dataclass
class Night:
    values: np.ndarray
    times: list[datetime]


@dataclass
class Windows:
    X: np.ndarray  # (n, LAGS) counts
    y: np.ndarray  # (n, len(HORIZONS)) targets
    at: list[datetime]  # time of the last observed minute
    T: np.ndarray  # (n, LAGS, 2) clock time of every input minute
    night: list[str]
    index: np.ndarray  # position of the last observed minute in its night


def load_nights(path: Path) -> dict[str, Night]:
    df = pd.read_csv(path)
    nights = {}
    for name, group in df.groupby("night", sort=True):
        times = [datetime.fromisoformat(t) for t in group.timestamp]
        steps = {(b - a).total_seconds() for a, b in zip(times, times[1:])}
        if steps - {60.0}:
            raise SystemExit(f"Night {name} has gaps or duplicate minutes")
        nights[str(name)] = Night(group.people_count.to_numpy(dtype=float), times)
    return nights


def windows(nights: dict[str, Night], names: list[str]) -> Windows:
    X, y, at, T, night, index = [], [], [], [], [], []
    for name in names:
        n = nights[name]
        clock = np.array([time_of_day(t) for t in n.times])
        for i in range(LAGS - 1, len(n.values) - max(HORIZONS)):
            X.append(n.values[i - LAGS + 1 : i + 1])
            y.append([n.values[i + h] for h in HORIZONS])
            at.append(n.times[i])
            T.append(clock[i - LAGS + 1 : i + 1])
            night.append(name)
            index.append(i)
    return Windows(np.array(X), np.array(y), at, np.array(T), night, np.array(index))


def predict_all(model, w: Windows) -> np.ndarray:
    if hasattr(model, "predict_many"):
        return model.predict_many(w.X, w.T if model.time_features else None)
    return np.array([[model.predict(list(row), at)[h] for h in HORIZONS] for row, at in zip(w.X, w.at)])


def evaluate(pred: np.ndarray, y: np.ndarray, th: StatusThresholds) -> dict[str, float]:
    pred = np.clip(np.rint(pred), 0, None)
    row = {}
    for k, h in enumerate(HORIZONS):
        p, a = pred[:, k].tolist(), y[:, k].tolist()
        s = score(p, a, [classify(v, th) for v in p], [classify(v, th) for v in a])
        row[f"mae_{h}"] = s.mae
        row[f"rmse_{h}"] = s.rmse
        row[f"status_acc_{h}"] = s.status_accuracy
    row["mae_mean"] = np.mean([row[f"mae_{h}"] for h in HORIZONS])
    return row


def family_of(name: str) -> str:
    if name.startswith("gru"):
        return name.split("_seed")[0] + " (mean of seeds)"
    return name


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--dataset", type=Path, default=DATASET)
    parser.add_argument("--train", nargs="+", default=["2026-08-21", "2026-08-22", "2026-08-24"])
    parser.add_argument("--val", nargs="+", default=["2026-08-25"])
    parser.add_argument("--test", nargs="+", default=["2026-08-27"])
    parser.add_argument("--camera-code", default="CAM-02", help="Name of the saved model file")
    parser.add_argument("--normal", type=float, required=True, help="Camera threshold_normal")
    parser.add_argument("--ramai", type=float, required=True, help="Camera threshold_ramai")
    parser.add_argument("--seeds", type=int, default=5, help="GRU training runs averaged in the report")
    parser.add_argument("--no-gru", action="store_true")
    parser.add_argument("--choose", help="Save this candidate instead of the best one, e.g. linear_ridge1000")
    args = parser.parse_args()

    nights = load_nights(args.dataset)
    missing = set(args.train + args.val + args.test) - set(nights)
    if missing:
        raise SystemExit(f"Nights not in the dataset: {sorted(missing)}")
    th = StatusThresholds(args.normal, args.ramai)
    splits = {"train": windows(nights, args.train), "val": windows(nights, args.val), "test": windows(nights, args.test)}
    print(", ".join(f"{k}: {'+'.join(v)}" for k, v in (("train", args.train), ("val", args.val), ("test", args.test))))
    print("windows " + ", ".join(f"{k} {len(w.X)}" for k, w in splits.items()))

    train = splits["train"]
    segments = [(nights[n].values.tolist(), nights[n].times) for n in args.train]
    candidates: dict[str, object] = {"naive": NaiveForecaster()}
    for window in (5, 10, 15, 30):
        candidates[f"moving_average_{window}"] = MovingAverageForecaster(window)
    for bin_minutes in (10, 30):
        candidates[f"profile_{bin_minutes}m"] = ProfileForecaster.fit(segments, bin_minutes, adjust=False)
        candidates[f"profile_{bin_minutes}m_adjusted"] = ProfileForecaster.fit(segments, bin_minutes, adjust=True)
    last_clock = train.T[:, -1, :]
    for ridge in (1.0, 10.0, 100.0, 1000.0):
        candidates[f"linear_ridge{ridge:g}"] = LinearLagForecaster.fit_windows(train.X, train.y, ridge)
        candidates[f"linear_ridge{ridge:g}_time"] = LinearLagForecaster.fit_windows(
            train.X, train.y, ridge, times=last_clock
        )

    gru_runs: dict[str, object] = {}
    if not args.no_gru:
        from app.services.forecast.gru import GruForecaster

        val = splits["val"]
        all_train = np.concatenate([nights[n].values for n in args.train])
        mean, std = float(all_train.mean()), float(all_train.std() or 1.0)
        for seed in range(args.seeds):
            gru_runs[f"gru_seed{seed}"] = GruForecaster.fit(train.X, train.y, val.X, val.y, mean, std, seed=seed)
            gru_runs[f"gru_time_seed{seed}"] = GruForecaster.fit(
                train.X, train.y, val.X, val.y, mean, std, seed=seed, T_train=train.T, T_val=val.T
            )

    models = {**candidates, **gru_runs}
    rows = []
    for name, model in models.items():
        for split in ("val", "test"):
            w = splits[split]
            rows.append({"model": name, "family": family_of(name), "split": split,
                         **evaluate(predict_all(model, w), w.y, th)})
    report = pd.DataFrame(rows)

    summary = report.groupby(["family", "split"], as_index=False).mean(numeric_only=True)
    val_summary = summary[summary.split == "val"].sort_values("mae_mean")
    best_family = val_summary.iloc[0]["family"]
    if best_family.endswith("(mean of seeds)"):
        seeds = report[(report.split == "val") & (report.family == best_family)]
        best_name = seeds.sort_values("mae_mean").iloc[0]["model"]
    else:
        best_name = best_family
    print(f"Best on validation: {best_name}")
    if args.choose:
        if args.choose not in models:
            raise SystemExit(f"Unknown candidate {args.choose}; choose from {', '.join(models)}")
        best_name = args.choose
    best_model = models[best_name]

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    report.to_csv(OUT_DIR / "forecast_report.csv", index=False, float_format="%.3f")
    cols = ["family", "mae_mean"] + [f"mae_{h}" for h in HORIZONS] + [f"status_acc_{h}" for h in HORIZONS]
    fmt = lambda v: f"{v:.2f}"  # noqa: E731
    print("\nValidation (choose):")
    print(val_summary[cols].to_string(index=False, float_format=fmt))
    test = summary[summary.split == "test"].set_index("family").loc[val_summary.family].reset_index()
    print("\nTest (report, same order):")
    print(test[cols].to_string(index=False, float_format=fmt))

    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    for old in MODELS_DIR.glob(f"{args.camera_code}.*"):
        old.unlink()
    path = MODELS_DIR / f"{args.camera_code}{'.pt' if best_name.startswith('gru') else '.json'}"
    if isinstance(best_model, MovingAverageForecaster):
        path.write_text(f'{{"type": "moving_average", "window": {best_model.window}}}', encoding="utf-8")
    elif isinstance(best_model, NaiveForecaster):
        path.write_text('{"type": "naive"}', encoding="utf-8")
    else:
        best_model.save(path)
    print(f"\nSaved {best_name} -> {path}")
    plot(nights, splits["test"], {best_name: best_model, "naive": candidates["naive"]},
         OUT_DIR / "forecast_test.png")


def plot(nights: dict[str, Night], w: Windows, models: dict[str, object], path: Path) -> None:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    night = w.night[0]
    mask = np.array([n == night for n in w.night])
    sub = Windows(w.X[mask], w.y[mask], [a for a, m in zip(w.at, mask) if m], w.T[mask],
                  [night] * int(mask.sum()), w.index[mask])
    n = nights[night]
    fig, axes = plt.subplots(len(HORIZONS), 1, figsize=(13, 8), sharex=True)
    colors = ["#c62828", "#1f77b4"]
    for k, (ax, h) in enumerate(zip(axes, HORIZONS)):
        ax.plot(n.times, n.values, color="0.5", lw=0.8, label="aktual")
        for color, (name, model) in zip(colors, models.items()):
            pred = np.clip(np.rint(predict_all(model, sub)), 0, None)
            ax.plot([n.times[i + h] for i in sub.index], pred[:, k], color=color, lw=1, label=f"{name}, {h} menit")
        ax.set_ylabel("orang")
        ax.legend(loc="upper right", fontsize=8)
    axes[0].set_title(f"Malam test {night}")
    fig.autofmt_xdate()
    fig.tight_layout()
    fig.savefig(path, dpi=120)
    plt.close(fig)


if __name__ == "__main__":
    main()
