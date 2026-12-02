import type { Prediction } from "@/lib/monitoring";

import styles from "./PredictionCard.module.css";

interface PredictionCardProps {
  /** Latest prediction per horizon; empty when none is available yet. */
  predictions: Prediction[];
}

/**
 * PredictionCard lists the predicted crowd per horizon (5/15/30 minutes).
 * Values flagged `is_simulation` are not model output, so the card shows a
 * visible "simulasi" label for them. Pure props-in; no data fetching.
 */
export default function PredictionCard({ predictions }: PredictionCardProps) {
  const allSimulated = predictions.length > 0 && predictions.every((p) => p.is_simulation);

  return (
    <section className={styles.card} aria-labelledby="prediction-heading">
      <div className={styles.header}>
        <h2 className={styles.label} id="prediction-heading">Prediksi keramaian</h2>
        {allSimulated && <span className={styles.badge}>simulasi</span>}
      </div>
      {predictions.length === 0 ? (
        <p className={styles.empty}>Belum ada prediksi.</p>
      ) : (
        <ul className={styles.list}>
          {predictions.map((p) => (
            <li
              key={p.horizon_minutes}
              className={styles.row}
              aria-label={`Prediksi ${p.horizon_minutes} menit: ${p.predicted_count} orang, ${p.predicted_status}${!allSimulated && p.is_simulation ? ", simulasi" : ""}`}
            >
              <span className={styles.key}>+{p.horizon_minutes} menit</span>
              <div className={styles.measurement}>
                <span className={styles.value}>{p.predicted_count}</span>{" "}
                <span className={styles.unit}>orang</span>
              </div>
              <span className={styles.status} data-status={p.predicted_status}>
                {p.predicted_status}
              </span>
              {!allSimulated && p.is_simulation && (
                <span className={styles.badge}>simulasi</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
