import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

import { logoutAction } from "@/app/login/actions";
import type { CurrentUser } from "@/lib/auth";

import styles from "./DashboardShell.module.css";

interface DashboardShellProps {
  children: ReactNode;
  /** Controls shown beside the page title, such as the camera selector. */
  actions?: ReactNode;
  /** Logged-in user; omitted in mock mode or when it could not be loaded. */
  user?: Pick<CurrentUser, "name" | "role"> | null;
}

const ROLE_LABEL: Record<CurrentUser["role"], string> = {
  operator: "Operator",
  admin: "Administrator",
};

/**
 * DashboardShell provides the header (title, nav, and session) and renders
 * children below it. Pure props-in; no data fetching.
 */
export default function DashboardShell({ children, actions, user }: DashboardShellProps) {
  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <div className={styles.bar}>
          <Image
            src="/brand/crowdcast-logo-graphite.png"
            alt="CrowdCast"
            width={162}
            height={54}
            className={styles.logo}
          />
          <nav className={styles.nav} aria-label="Navigasi utama">
            <Link className={styles.link} href="/dashboard" aria-current="page">
              Dashboard
            </Link>
          </nav>
          {user && (
            <div className={styles.session}>
              <span className={styles.user}>
                {user.name} · {ROLE_LABEL[user.role]}
              </span>
              <form action={logoutAction}>
                <button className={styles.logout} type="submit">
                  Keluar
                </button>
              </form>
            </div>
          )}
        </div>
      </header>
      <main className={styles.content}>
        <div className={styles.titleRow}>
          <h1 className={styles.title}>Pemantauan keramaian</h1>
          {actions}
        </div>
        {children}
      </main>
    </div>
  );
}
