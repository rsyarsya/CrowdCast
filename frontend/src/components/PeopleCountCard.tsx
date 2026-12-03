import styles from "./PeopleCountCard.module.css";

interface PeopleCountCardProps {
  people_count: number;
}

/**
 * PeopleCountCard renders the current people count prominently. Pure props-in;
 * no data fetching.
 */
export default function PeopleCountCard({ people_count }: PeopleCountCardProps) {
  return (
    <div className={styles.card}>
      <span className={styles.label}>Jumlah orang</span>
      <div className={styles.measurement}>
        <span className={styles.count}>{people_count}</span>{" "}
        <span className={styles.unit}>orang</span>
      </div>
    </div>
  );
}
