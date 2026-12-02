import Image from "next/image";

import LobbyScan from "./LobbyScan";
import LoginForm from "./LoginForm";
import styles from "./page.module.css";

interface LoginPageProps {
  searchParams: Promise<{ next?: string; expired?: string }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const { next, expired } = await searchParams;
  const notice = expired ? "Sesi berakhir. Silakan masuk kembali." : undefined;

  return (
    <main className={styles.page}>
      <div className={styles.access}>
        <div className={styles.stage} aria-hidden="true">
          <LobbyScan />
        </div>
        <section className={styles.card} aria-labelledby="login-title">
          <Image
            src="/brand/crowdcast-logo-graphite.png"
            alt="CrowdCast"
            width={216}
            height={72}
            className={styles.logo}
          />
          <h1 id="login-title" className={styles.title}>Masuk</h1>
          <p className={styles.subtitle}>Akses pemantauan keramaian CrowdCast.</p>
          <LoginForm next={next} notice={notice} />
        </section>
      </div>
    </main>
  );
}
