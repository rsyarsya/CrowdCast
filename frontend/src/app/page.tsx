import Image from "next/image";
import Link from "next/link";

import LobbyScan from "./login/LobbyScan";
import styles from "./home.module.css";

export default function Home() {
  return (
    <main className={styles.page}>
      <div className={styles.hero}>
        <section className={styles.intro}>
          <Image src="/brand/crowdcast-logo-graphite.png" alt="CrowdCast"
            width={240} height={80} preload className={styles.logo} />
          <h1>Pantau kepadatan kerumunan.</h1>
          <p>Lihat jumlah orang dari kamera, telusuri riwayat kepadatan, dan pantau prediksi hingga 30 menit ke depan.</p>
          <Link className={styles.action} href="/dashboard">Buka dashboard</Link>
        </section>
        <figure className={styles.scene}>
          <LobbyScan />
          <figcaption>Ilustrasi pemindaian lobi</figcaption>
        </figure>
      </div>
    </main>
  );
}
