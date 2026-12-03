"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { apiBaseUrl } from "@/lib/config";

export type StreamStatus = "connecting" | "live" | "retrying" | "unavailable" | "expired";

export interface MjpegStream {
  status: StreamStatus;
  /** The worker stopped sending, so the visible frame is old. */
  isStale: boolean;
  retry: () => void;
}

type SlotRef = (slot: HTMLElement | null) => (() => void) | undefined;

const RETRY_DELAYS_MS = [2_000, 4_000, 8_000, 16_000, 30_000];
const LIVE_POLL_MS = 10_000;

function subscribeVisibility(onChange: () => void) {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}

const isPageVisible = () => document.visibilityState !== "hidden";

/**
 * Plays the annotated MJPEG stream of a camera in a single `<img>`.
 *
 * The image is created once and moved between slots through `mount`, a ref
 * for one element at a time, so opening the
 * fullscreen dialog keeps the same connection. Each connection uses a fresh
 * ticket, failures retry with backoff, and the stream closes while the page
 * is hidden.
 */
export function useMjpegStream(
  cameraId: string,
  enabled: boolean,
  alt: string,
): { video: MjpegStream; mount: SlotRef } {
  const visible = useSyncExternalStore(subscribeVisibility, isPageVisible, () => true);
  const active = enabled && visible;
  const imageRef = useRef<HTMLImageElement | null>(null);
  const [connection, setConnection] = useState(0);
  const [status, setStatus] = useState<StreamStatus>("connecting");
  const [isStale, setIsStale] = useState(false);
  const failures = useRef(0);

  const image = useCallback(() => {
    imageRef.current ??= document.createElement("img");
    return imageRef.current;
  }, []);

  useEffect(() => {
    image().alt = alt;
  }, [alt, image]);

  useEffect(() => {
    if (!active) return;
    const img = image();
    const controller = new AbortController();
    let timer: number | undefined;

    const fail = () => {
      if (timer !== undefined) return;
      img.removeAttribute("src");
      const delay = RETRY_DELAYS_MS[Math.min(failures.current, RETRY_DELAYS_MS.length - 1)];
      failures.current += 1;
      setStatus(failures.current >= RETRY_DELAYS_MS.length ? "unavailable" : "retrying");
      timer = window.setTimeout(() => setConnection((value) => value + 1), delay);
    };
    const onLoad = () => {
      failures.current = 0;
      setStatus("live");
    };
    img.addEventListener("load", onLoad);
    img.addEventListener("error", fail);

    async function connect() {
      try {
        const camera = encodeURIComponent(cameraId);
        const response = await fetch(`/dashboard/stream-ticket?camera=${camera}`, {
          method: "POST",
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        // Without a session cookie the proxy redirects this request to /login.
        if (response.status === 401 || response.redirected) {
          setStatus("expired");
          return;
        }
        if (!response.ok) throw new Error("Ticket unavailable");
        const { ticket } = (await response.json()) as { ticket: string };
        if (controller.signal.aborted) return;
        setStatus((current) => (current === "live" ? "connecting" : current));
        img.src = `${apiBaseUrl()}/api/v1/cameras/${camera}/stream?ticket=${encodeURIComponent(ticket)}`;
      } catch {
        if (!controller.signal.aborted) fail();
      }
    }
    void connect();

    return () => {
      controller.abort();
      window.clearTimeout(timer);
      img.removeEventListener("load", onLoad);
      img.removeEventListener("error", fail);
      // Removing src (not setting it empty) closes the stream without an error event.
      img.removeAttribute("src");
    };
  }, [active, cameraId, connection, image]);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    let wasStale: boolean | undefined;

    async function poll() {
      let stale: boolean;
      try {
        const camera = encodeURIComponent(cameraId);
        const response = await fetch(`/dashboard/live?camera=${camera}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        stale = !response.ok || ((await response.json()) as { is_stale?: boolean }).is_stale !== false;
      } catch {
        stale = true;
      }
      if (controller.signal.aborted) return;
      setIsStale(stale);
      // The old connection may be dead after the worker or backend recovers.
      if (wasStale && !stale) setConnection((value) => value + 1);
      wasStale = stale;
    }
    void poll();
    const interval = window.setInterval(() => void poll(), LIVE_POLL_MS);
    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, [active, cameraId]);

  const retry = useCallback(() => {
    failures.current = 0;
    setStatus("connecting");
    setConnection((value) => value + 1);
  }, []);

  const mount = useCallback(
    (slot: HTMLElement | null) => {
      if (!slot) return undefined;
      const img = image();
      slot.appendChild(img);
      return () => img.remove();
    },
    [image],
  );

  return { video: { status, isStale, retry }, mount };
}
