"use client";

import { useEffect, useRef } from "react";

import { createLobbyPoints, drawLobby } from "./lobby-scene";
import styles from "./page.module.css";

const SCAN_DURATION_MS = 4_800;

export default function LobbyScan() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    const points = createLobbyPoints();
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    const initialTime = performance.now();
    let progress = reducedMotion.matches ? 1 : 0;
    let frame = 0;

    function paint() {
      if (canvas && context) drawLobby(canvas, context, points, progress);
    }

    function animate(now: number) {
      progress = Math.min(1, (now - initialTime) / SCAN_DURATION_MS);
      paint();
      if (progress < 1) frame = requestAnimationFrame(animate);
    }

    function applyMotionPreference() {
      if (!reducedMotion.matches) return;
      cancelAnimationFrame(frame);
      progress = 1;
      paint();
    }

    const observer = new ResizeObserver(paint);
    observer.observe(canvas);
    reducedMotion.addEventListener("change", applyMotionPreference);
    paint();
    if (!reducedMotion.matches) frame = requestAnimationFrame(animate);

    return () => {
      observer.disconnect();
      reducedMotion.removeEventListener("change", applyMotionPreference);
      cancelAnimationFrame(frame);
    };
  }, []);

  return <canvas ref={canvasRef} className={styles.model} aria-hidden="true" />;
}
