"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import type { TrendPoint } from "@/lib/monitoring/types";

import styles from "./DensityTrend.module.css";

type Hours = 1 | 24;
type HistoryResult = { key: string; points: TrendPoint[] | null };

const HOUR_MS = 3_600_000;
const DATE_TIME = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta",
});

export default function DensityTrend({ cameraId, end }: { cameraId: string; end: string }) {
  const router = useRouter();
  const [opened, setOpened] = useState(false);
  const [hours, setHours] = useState<Hours>(1);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<HistoryResult>();
  const key = `${cameraId}:${hours}:${end}:${retry}`;
  const current = result?.key === key ? result : undefined;

  useEffect(() => {
    if (!opened) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ camera: cameraId, hours: String(hours), end });

    async function fetchHistory() {
      try {
        const response = await fetch(`/dashboard/trend?${query}`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (response.status === 401 || response.redirected) {
          router.replace("/login?expired=1");
          return;
        }
        if (!response.ok) throw new Error("History unavailable");
        const points: TrendPoint[] = await response.json();
        if (!controller.signal.aborted) setResult({ key, points });
      } catch {
        if (!controller.signal.aborted) setResult({ key, points: null });
      }
    }
    void fetchHistory();
    return () => controller.abort();
  }, [cameraId, end, hours, key, opened, router]);

  return (
    <details className={styles.trend} onToggle={(event) => {
      if (event.currentTarget.open) setOpened(true);
    }}>
      <summary className={styles.summary}>Tren kepadatan</summary>
      <div className={styles.body}>
        <div className={styles.header}>
          <p className={styles.meta}>Hingga {DATE_TIME.format(new Date(end))} WIB</p>
          <div className={styles.period} role="group" aria-label="Rentang waktu">
            <button type="button" aria-pressed={hours === 1} onClick={() => setHours(1)}>1 jam</button>
            <button type="button" aria-pressed={hours === 24} onClick={() => setHours(24)}>24 jam</button>
          </div>
        </div>
        {!current && <p className={styles.message} role="status">Memuat tren kepadatan…</p>}
        {current?.points === null && (
          <div className={styles.message}>
            <p role="alert">Tren kepadatan gagal dimuat.</p>
            <button type="button" className={styles.retry} onClick={() => setRetry((value) => value + 1)}>
              Coba lagi
            </button>
          </div>
        )}
        {current?.points?.length === 0 && (
          <p className={styles.message}>Belum ada pengukuran dalam rentang ini.</p>
        )}
        {!!current?.points?.length && <HistoryChart points={current.points} hours={hours} end={end} />}
      </div>
    </details>
  );
}

function HistoryChart({ points, hours, end }: { points: TrendPoint[]; hours: Hours; end: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const peak = Math.max(...points.map((point) => point.peak));
  const bucketMinutes = hours === 1 ? 5 : 15;

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    const draw = () => {
      const { width, height } = canvas.getBoundingClientRect();
      if (!width || !height) return;
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      context.setTransform(scale, 0, 0, scale, 0, 0);

      const theme = getComputedStyle(canvas);
      const accent = theme.getPropertyValue("--accent");
      const border = theme.getPropertyValue("--border");
      const muted = theme.getPropertyValue("--muted");
      const from = Date.parse(end) - hours * HOUR_MS;
      const left = Math.max(38, String(peak).length * 8 + 15);
      const right = width - 10;
      const bottom = height - 27;
      const axisStep = Math.max(1, Math.ceil(peak / 3));
      const x = (time: number) => left + (Math.max(time, from) - from) / (hours * HOUR_MS) * (right - left);
      const y = (count: number) => bottom - count / (3 * axisStep) * (bottom - 29);

      context.font = '12px "Segoe UI", system-ui, sans-serif';
      context.fillStyle = muted;
      context.fillText("Orang", 0, 14);
      context.strokeStyle = border;
      for (let tick = 0; tick <= 3; tick += 1) {
        const value = tick * axisStep;
        context.beginPath();
        context.moveTo(left, y(value));
        context.lineTo(right, y(value));
        context.stroke();
        context.fillText(String(value), 0, y(value) + 4);
      }

      const ticks = width < 460 ? [0, 1] : [0, 1 / 3, 2 / 3, 1];
      const tickTime = new Intl.DateTimeFormat("id-ID", {
        ...(hours === 24 && { day: "numeric", month: "short" }),
        hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta",
      });
      for (const fraction of ticks) {
        const time = from + fraction * hours * HOUR_MS;
        context.textAlign = fraction === 0 ? "left" : fraction === 1 ? "right" : "center";
        context.fillText(tickTime.format(new Date(time)), x(time), height - 6);
      }

      context.strokeStyle = accent;
      context.fillStyle = accent;
      context.lineWidth = 1.8;
      context.lineJoin = "round";
      context.beginPath();
      let previousTime = Number.NEGATIVE_INFINITY;
      for (const { timestamp, count } of points) {
        const time = Date.parse(timestamp);
        // Leave gaps visible when there is a break in recorded samples.
        if (time - previousTime > bucketMinutes * 60_000) context.moveTo(x(time), y(count));
        else context.lineTo(x(time), y(count));
        previousTime = time;
      }
      context.stroke();
      for (const { timestamp, count } of points) {
        context.beginPath();
        context.arc(x(Date.parse(timestamp)), y(count), points.length > 80 ? 1.25 : 2.6, 0, Math.PI * 2);
        context.fill();
      }
    };

    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    draw();
    return () => observer.disconnect();
  }, [bucketMinutes, end, hours, peak, points]);

  return (
    <>
      <canvas ref={canvasRef} className={styles.chart} role="img"
        aria-label={`Rata-rata jumlah orang per ${bucketMinutes} menit, selama ${hours} jam hingga ${DATE_TIME.format(new Date(end))} WIB. Puncak ${peak} orang.`} />
      <p className={styles.meta}>Rata-rata per {bucketMinutes} menit · Puncak {peak} orang</p>
    </>
  );
}
