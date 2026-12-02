import styles from "./CameraInfo.module.css";

interface CameraInfoProps {
  camera_id: string;
  location: string;
  /** ISO 8601 timestamp with timezone offset. */
  timestamp: string;
}

/**
 * CameraInfo shows the camera identity and a human-readable observation time.
 * Pure props-in; no data fetching.
 */
export default function CameraInfo({
  camera_id,
  location,
  timestamp,
}: CameraInfoProps) {
  const readableTimestamp = new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Jakarta",
  }).format(new Date(timestamp));

  return (
    <dl className={styles.details}>
      <div className={styles.row}>
        <dt className={styles.key}>Lokasi</dt>
        <dd className={styles.value}>{location}</dd>
      </div>
      <div className={styles.row}>
        <dt className={styles.key}>ID kamera</dt>
        <dd className={styles.value}>{camera_id}</dd>
      </div>
      <div className={styles.row}>
        <dt className={styles.key}>Terakhir diukur</dt>
        <dd className={styles.value}>
          <time dateTime={timestamp}>{readableTimestamp} WIB</time>
        </dd>
      </div>
    </dl>
  );
}
