"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";

import CameraInfo from "@/components/CameraInfo";
import CrowdStatusCard from "@/components/CrowdStatusCard";
import PeopleCountCard from "@/components/PeopleCountCard";
import type { CrowdStatus } from "@/lib/monitoring";

import { useCameraEvents } from "./useCameraEvents";

interface LiveSummaryProps {
  camera_id: string;
  location: string;
  /** Latest stored record, shown until a live reading arrives. */
  people_count: number;
  crowd_status: CrowdStatus;
  timestamp: string;
  /** Follow the camera's server-sent events (off in mock mode). */
  live: boolean;
  metricsClassName?: string;
}

/**
 * Density summary that follows the vision worker: live readings replace the
 * stored record while they keep arriving, and new records or predictions
 * reload the page data (predictions, trend) without a manual refresh.
 */
export default function LiveSummary({
  camera_id,
  location,
  people_count,
  crowd_status,
  timestamp,
  live,
  metricsClassName,
}: LiveSummaryProps) {
  const router = useRouter();
  const refresh = useCallback(() => router.refresh(), [router]);
  const reading = useCameraEvents(camera_id, live, refresh);
  const current = reading ?? { people_count, crowd_status, timestamp };

  return (
    <>
      <div className={metricsClassName}>
        <PeopleCountCard people_count={current.people_count} />
        <CrowdStatusCard crowd_status={current.crowd_status} />
      </div>
      <CameraInfo camera_id={camera_id} location={location} timestamp={current.timestamp} />
    </>
  );
}
