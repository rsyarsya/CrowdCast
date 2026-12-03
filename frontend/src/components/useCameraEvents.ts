"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { apiBaseUrl } from "@/lib/config";
import type { CrowdStatus } from "@/lib/monitoring";

/** `live` event of GET /api/v1/cameras/{camera_id}/events */
export interface LiveReading {
  people_count: number;
  crowd_status: CrowdStatus;
  /** ISO 8601 timestamp with timezone offset. */
  timestamp: string;
}

const RETRY_DELAYS_MS = [2_000, 4_000, 8_000, 16_000, 30_000];
/** Without a live event for this long the worker is treated as stopped. */
export const LIVE_TIMEOUT_MS = 15_000;
/** Records and predictions of one minute arrive together; refresh once. */
export const REFRESH_DELAY_MS = 1_000;

function subscribeVisibility(onChange: () => void) {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}

const isPageVisible = () => document.visibilityState !== "hidden";

/**
 * Follows the server-sent events of a camera while the page is visible.
 *
 * Returns the latest `live` reading, or null when none arrived recently.
 * `record` and `prediction` events, and every reconnect (events may have been
 * missed), call `onUpdate` so the page can reload its stored data. Each
 * connection uses a fresh ticket, and failures retry with backoff.
 */
export function useCameraEvents(
  cameraId: string,
  enabled: boolean,
  onUpdate: () => void,
): LiveReading | null {
  const visible = useSyncExternalStore(subscribeVisibility, isPageVisible, () => true);
  const active = enabled && visible;
  const [live, setLive] = useState<{ camera: string; reading: LiveReading } | null>(null);
  const [connection, setConnection] = useState(0);
  const failures = useRef(0);
  const opened = useRef(false);
  const onUpdateRef = useRef(onUpdate);

  useEffect(() => {
    onUpdateRef.current = onUpdate;
  }, [onUpdate]);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    let source: EventSource | undefined;
    let retryTimer: number | undefined;
    let refreshTimer: number | undefined;
    let staleTimer: number | undefined;

    const refreshSoon = () => {
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => onUpdateRef.current(), REFRESH_DELAY_MS);
    };
    const fail = () => {
      source?.close();
      if (controller.signal.aborted || retryTimer !== undefined) return;
      const delay = RETRY_DELAYS_MS[Math.min(failures.current, RETRY_DELAYS_MS.length - 1)];
      failures.current += 1;
      retryTimer = window.setTimeout(() => setConnection((value) => value + 1), delay);
    };
    const onLive = (event: Event) => {
      const data = JSON.parse((event as MessageEvent<string>).data) as LiveReading & {
        is_stale?: boolean;
      };
      window.clearTimeout(staleTimer);
      if (data.is_stale) {
        setLive(null);
        return;
      }
      const { people_count, crowd_status, timestamp } = data;
      setLive({ camera: cameraId, reading: { people_count, crowd_status, timestamp } });
      staleTimer = window.setTimeout(() => setLive(null), LIVE_TIMEOUT_MS);
    };

    async function connect() {
      try {
        const camera = encodeURIComponent(cameraId);
        const response = await fetch(`/dashboard/stream-ticket?camera=${camera}`, {
          method: "POST",
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        // An expired session is handled by the next page load, not retried here.
        if (response.status === 401 || response.redirected) return;
        if (!response.ok) throw new Error("Ticket unavailable");
        const { ticket } = (await response.json()) as { ticket: string };
        if (controller.signal.aborted) return;

        source = new EventSource(
          `${apiBaseUrl()}/api/v1/cameras/${camera}/events?ticket=${encodeURIComponent(ticket)}`,
        );
        source.onopen = () => {
          failures.current = 0;
          if (opened.current) refreshSoon();
          opened.current = true;
        };
        // The ticket is only valid when connecting, so reconnect with a new one.
        source.onerror = fail;
        source.addEventListener("live", onLive);
        source.addEventListener("record", refreshSoon);
        source.addEventListener("prediction", refreshSoon);
      } catch {
        if (!controller.signal.aborted) fail();
      }
    }
    void connect();

    return () => {
      controller.abort();
      source?.close();
      window.clearTimeout(retryTimer);
      window.clearTimeout(refreshTimer);
      window.clearTimeout(staleTimer);
    };
  }, [active, cameraId, connection]);

  return active && live?.camera === cameraId ? live.reading : null;
}
