"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

import type { Camera } from "@/lib/monitoring/types";

import styles from "./CameraSelect.module.css";

interface CameraSelectProps {
  cameras: Camera[];
  /** Camera shown on the dashboard now. */
  value: string;
}

/** Switches the whole dashboard to another camera through `?camera=`. */
export default function CameraSelect({ cameras, value }: CameraSelectProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const options = cameras.filter((camera) => camera.is_active || camera.camera_id === value);
  // Keep an unknown camera from the URL selectable so the user can switch away from it.
  if (!options.some((camera) => camera.camera_id === value)) {
    options.unshift({ camera_id: value, name: value, location: "", is_active: false });
  }
  if (options.length <= 1) return null;

  return (
    <label className={styles.field}>
      <span className={styles.label}>Kamera</span>
      <select className={styles.select} value={value} disabled={pending} aria-busy={pending}
        onChange={(event) => {
          const camera = encodeURIComponent(event.target.value);
          startTransition(() => router.push(`/dashboard?camera=${camera}`));
        }}>
        {options.map((camera) => (
          <option key={camera.camera_id} value={camera.camera_id}>
            {camera.name === camera.camera_id ? camera.name : `${camera.name} · ${camera.camera_id}`}
          </option>
        ))}
      </select>
    </label>
  );
}
