"""Build the multi-night dataset and derive crowd status thresholds.

Run from the backend folder:
    .\\.venv\\Scripts\\python.exe experiments\\phase3_dataset.py extract
    .\\.venv\\Scripts\\python.exe experiments\\phase3_dataset.py build

Every video in data/videos is one night. Its start time is the date in the file
name (kabukicho_night_2026-08-25_720p.mp4) plus --start-time, which matches the
clock overlay of the recordings (18:00 JST).

`extract` : detects people in 30-minute chunks of each video and saves the boxes
            to outputs/phase3/detections/<config>/<video>/chunk_KK.csv.gz.
            Finished chunks are skipped, so a crash only loses one chunk and
            running it again resumes. `--videos` and `--chunk` limit the work.
`build`   : runs CountingPipeline over the saved detections of every night (no
            GPU), writes the per-minute dataset with a `night` column, derives
            thresholds from percentiles over all nights, and compares status
            flicker with and without margin and dwell time.
"""

from __future__ import annotations

import argparse
import gzip
import re
import sys
import time
from datetime import datetime
from pathlib import Path

import pandas as pd

BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))
sys.path.insert(0, str(BACKEND_DIR / "experiments"))

from app.services.vision.classifier import (  # noqa: E402
    HysteresisClassifier,
    StatusThresholds,
    thresholds_from_percentiles,
)
from app.services.vision.clock import frame_timestamp  # noqa: E402
from app.services.vision.pipeline import CountingPipeline  # noqa: E402
from app.services.vision.roi import Roi  # noqa: E402
from app.services.vision.types import Box  # noqa: E402

OUT_DIR = BACKEND_DIR / "experiments" / "outputs" / "phase3"
DET_ROOT = OUT_DIR / "detections"
ROI_DIR = BACKEND_DIR / "experiments" / "configs" / "roi"
VIDEO_DIR = BACKEND_DIR / "data" / "videos"
CHUNK_MINUTES = 30


def config_tag(args: argparse.Namespace) -> str:
    return f"{Path(args.model).stem}_{args.imgsz}_{args.tiles}_conf{args.conf:g}"


def det_dir(video: Path, args: argparse.Namespace) -> Path:
    return DET_ROOT / config_tag(args) / video.stem


def video_start(video: Path, start_time: str) -> datetime:
    found = re.search(r"\d{4}-\d{2}-\d{2}", video.stem)
    if found is None:
        raise SystemExit(f"No date in the file name {video.name}")
    return datetime.fromisoformat(f"{found.group()}T{start_time}")


def selected_videos(args: argparse.Namespace) -> list[Path]:
    videos = sorted(VIDEO_DIR.glob("*.mp4"))
    if args.videos:
        videos = [v for v in videos if any(key in v.name for key in args.videos)]
    if not videos:
        raise SystemExit(f"No matching videos in {VIDEO_DIR}")
    return videos


def video_info(path: Path) -> tuple[float, int, int, int]:
    import cv2

    cap = cv2.VideoCapture(str(path))
    info = (
        cap.get(cv2.CAP_PROP_FPS) or 30,
        int(cap.get(cv2.CAP_PROP_FRAME_COUNT)),
        int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)),
        int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)),
    )
    cap.release()
    return info


def extract(args: argparse.Namespace) -> None:
    from phase1_detect import load_model

    model = None
    for video in selected_videos(args):
        fps, total, _, _ = video_info(video)
        chunk_frames = int(CHUNK_MINUTES * 60 * fps)
        n_chunks = -(-total // chunk_frames)
        if args.list:
            print(f"{video.name}: {n_chunks} chunks")
            continue
        for chunk in [args.chunk] if args.chunk is not None else range(n_chunks):
            out = det_dir(video, args) / f"chunk_{chunk:02d}.csv.gz"
            if out.exists():
                continue
            model = model or load_model(args.model)
            extract_chunk(model, video, fps, total, chunk, chunk_frames, out, args)


def extract_chunk(model, video: Path, fps: float, total: int, chunk: int, chunk_frames: int, out: Path, args) -> None:
    import cv2
    from phase1_detect import run_detector

    first, last = chunk * chunk_frames, min(total, (chunk + 1) * chunk_frames)
    step = max(1, round(fps / args.rate))
    cap = cv2.VideoCapture(str(video))
    cap.set(cv2.CAP_PROP_POS_FRAMES, first)
    rows, index, n, start = [], first, 0, time.perf_counter()
    while index < last:
        ok, frame = cap.read()
        if not ok:
            break
        dets = run_detector(model, frame, args.imgsz, args.conf, args.tiles, args)
        rows.append(f"{index},-1,-1,-1,-1,-1")  # marks a processed frame, also when empty
        rows.extend(f"{index},{d[0]:.1f},{d[1]:.1f},{d[2]:.1f},{d[3]:.1f},{d[4]:.3f}" for d in dets)
        n += 1
        for _ in range(step - 1):
            if not cap.grab():
                break
        index += step
    cap.release()

    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix(".tmp")
    with gzip.open(tmp, "wt", encoding="utf-8") as f:
        f.write("frame,x1,y1,x2,y2,score\n" + "\n".join(rows) + "\n")
    tmp.replace(out)  # only complete files get the final name
    print(f"{video.stem} chunk {chunk}: {n} samples in {time.perf_counter() - start:.0f}s", flush=True)


def load_samples(directory: Path) -> list[tuple[int, list[Box]]]:
    files = sorted(directory.glob("chunk_*.csv.gz"))
    if not files:
        raise SystemExit(f"No detections in {directory}. Run extract first.")
    df = pd.concat(pd.read_csv(f) for f in files).sort_values("frame", kind="stable")
    samples = []
    for frame, group in df.groupby("frame", sort=True):
        boxes = [Box(r.x1, r.y1, r.x2, r.y2, r.score) for r in group.itertuples() if r.score >= 0]
        samples.append((int(frame), boxes))
    return samples


def run(samples, fps, w, h, roi, th, dwell_s, window_s, start):
    pipe = CountingPipeline(th, roi=roi, smoothing_window_s=window_s, interval_s=60, status_dwell_s=dwell_s)
    live, records = [], []
    for index, boxes in samples:
        ts = frame_timestamp(index, fps, "dataset", video_start=start)
        state, record = pipe.process(ts, boxes, w, h)
        live.append((ts, state.raw_count, state.smoothed_count, state.crowd_status))
        if record:
            records.append(record)
    if (record := pipe.flush()) is not None:
        records.append(record)
    live_df = pd.DataFrame(live, columns=["timestamp", "raw", "smoothed", "status"])
    minutes = pd.DataFrame([(r.start, r.people_count, r.n_samples) for r in records],
                           columns=["timestamp", "people_count", "n_samples"])
    return live_df, minutes


def run_nights(nights, roi, th, dwell_s, window_s) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Each night gets its own pipeline so smoothing never spans two recordings."""
    lives, minutes = [], []
    for night, (samples, fps, w, h, start) in nights.items():
        live, minute = run(samples, fps, w, h, roi, th, dwell_s, window_s, start)
        lives.append(live.assign(night=night))
        minutes.append(minute.assign(night=night))
    return pd.concat(lives, ignore_index=True), pd.concat(minutes, ignore_index=True)


def changes(series: pd.Series) -> int:
    return int((series != series.shift()).sum() - 1)


def changes_per_night(df: pd.DataFrame, column: str) -> int:
    return sum(changes(group[column]) for _, group in df.groupby("night"))


def hysteresis_per_night(minutes: pd.DataFrame, th: StatusThresholds) -> pd.Series:
    statuses = []
    for _, group in minutes.groupby("night", sort=False):
        clf = HysteresisClassifier(th)
        statuses.extend(clf.update(c) for c in group.people_count)
    return pd.Series(statuses, index=minutes.index)


def build(args: argparse.Namespace) -> None:
    roi = Roi.from_json((ROI_DIR / f"{args.camera}.json").read_text())
    nights = {}
    for video in selected_videos(args):
        fps, _, w, h = video_info(video)
        start = video_start(video, args.start_time)
        samples = load_samples(det_dir(video, args))
        nights[start.date().isoformat()] = (samples, fps, w, h, start)
        print(f"{video.name}: {len(samples)} samples, {len(samples) / args.rate / 3600:.1f} h from {start}")

    # Thresholds only depend on the per-minute counts, not on the classifier settings.
    _, minutes = run_nights(nights, roi, StatusThresholds(1, 2), 0, args.window)
    th = thresholds_from_percentiles(minutes.people_count.tolist(), args.low_pct, args.high_pct, args.margin)
    print(f"Per-minute counts: min={minutes.people_count.min()} median={minutes.people_count.median():g} "
          f"max={minutes.people_count.max()}")
    print(f"Thresholds from p{args.low_pct:g}/p{args.high_pct:g}: Normal from {th.normal_from:g}, "
          f"Ramai from {th.ramai_from:g}, margin {th.margin:g}")

    variants = {
        f"margin {th.margin:g}, no dwell": (th, 0),
        f"margin {th.margin:g} + dwell {args.dwell:g}s": (th, args.dwell),
        f"margin 2 + dwell {args.dwell:g}s (rejected)": (
            StatusThresholds(th.normal_from, th.ramai_from, min(2, th.normal_from - 1, th.ramai_from - th.normal_from - 1)),
            args.dwell,
        ),
    }
    rows = []
    for name, (variant, dwell) in variants.items():
        live, _ = run_nights(nights, roi, variant, dwell, args.window)
        hours = len(live) / args.rate / 3600
        rows.append({
            "variant": name,
            "live_changes": changes_per_night(live, "status"),
            "live_changes_per_hour": changes_per_night(live, "status") / hours,
            "minute_changes": changes_per_night(
                minutes.assign(status=hysteresis_per_night(minutes, variant)), "status"
            ),
            **{f"share_{s}": (live.status == s).mean() for s in ("Sepi", "Normal", "Ramai")},
        })
    report = pd.DataFrame(rows)

    minutes["crowd_status"] = hysteresis_per_night(minutes, th)
    minutes.insert(0, "camera_id", args.camera)
    minutes = minutes[["camera_id", "night", "timestamp", "people_count", "n_samples", "crowd_status"]]
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    minutes.to_csv(OUT_DIR / f"{args.camera}_minutes.csv", index=False)
    report.to_csv(OUT_DIR / f"{args.camera}_flicker.csv", index=False, float_format="%.3f")
    plot(minutes, nights, th, OUT_DIR / f"{args.camera}_nights.png", args)
    print(minutes.groupby("night").people_count.agg(["count", "mean", "median", "max"]).to_string())
    print(report.to_string(index=False, float_format=lambda v: f"{v:.2f}"))
    print(f"Saved per-minute dataset ({len(minutes)} rows), report, and plot to {OUT_DIR}")


def plot(minutes, nights, th, path, args) -> None:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    fig, ax = plt.subplots(figsize=(14, 6))
    top = max(minutes.people_count.max(), th.ramai_from) * 1.1
    ax.axhspan(0, th.normal_from, color="#9ad1d4", alpha=0.25, label="Sepi")
    ax.axhspan(th.normal_from, th.ramai_from, color="#b39ddb", alpha=0.25, label="Normal")
    ax.axhspan(th.ramai_from, top, color="#f48fb1", alpha=0.25, label="Ramai")
    for night, group in minutes.groupby("night"):
        start = nights[night][4]
        hours = (pd.to_datetime(group.timestamp) - pd.Timestamp(start)).dt.total_seconds() / 3600
        ax.plot(hours, group.people_count.rolling(10, min_periods=1).mean(), lw=1.2, label=night)
    ticks = range(0, 13)
    ax.set_xticks(list(ticks), [f"{(18 + t) % 24:02d}:00" for t in ticks])
    ax.set_ylim(0, top)
    ax.set_ylabel("jumlah orang (rata-rata 10 menit)")
    ax.legend(loc="upper right", ncol=4, fontsize=8)
    ax.set_title(f"{args.camera}: {len(nights)} malam, threshold p{args.low_pct:g}/p{args.high_pct:g} = "
                 f"{th.normal_from:g}/{th.ramai_from:g}, config {config_tag(args)}")
    fig.tight_layout()
    fig.savefig(path, dpi=120)
    plt.close(fig)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="cmd", required=True)
    ext = sub.add_parser("extract")
    ext.add_argument("--chunk", type=int, help="Only this chunk of each video")
    ext.add_argument("--list", action="store_true", help="Print the number of chunks per video and exit")
    ext.add_argument("--overlap", type=float, default=0.2)
    ext.add_argument("--full-imgsz", type=int, default=960)

    bld = sub.add_parser("build")
    bld.add_argument("--camera", default="kabukicho")
    bld.add_argument("--window", type=float, default=5, help="Rolling median window in seconds")
    bld.add_argument("--low-pct", type=float, default=25)
    bld.add_argument("--high-pct", type=float, default=75)
    bld.add_argument("--margin", type=float, default=0)
    bld.add_argument("--dwell", type=float, default=30)
    bld.add_argument("--start-time", default="18:00:00+09:00", help="Recording start time of every night")

    for p in (ext, bld):
        p.add_argument("--videos", nargs="+", help="Only videos whose name contains one of these, e.g. 08-25")
        p.add_argument("--rate", type=float, default=1, help="Detection samples per second")
        p.add_argument("--model", default="yolo11s.pt")
        p.add_argument("--imgsz", type=int, default=1280)
        p.add_argument("--tiles", default="none")
        p.add_argument("--conf", type=float, default=0.10)
    args = parser.parse_args()
    extract(args) if args.cmd == "extract" else build(args)


if __name__ == "__main__":
    main()
