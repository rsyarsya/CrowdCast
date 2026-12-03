"use client";

import Link from "next/link";
import { type ComponentProps, useRef, useState } from "react";

import { type MjpegStream, useMjpegStream } from "./useMjpegStream";
import styles from "./VideoPanel.module.css";

interface VideoPanelProps {
  cameraId: string;
  location: string;
  /** Play the live stream from the backend. Off in mock mode. */
  stream?: boolean;
}

interface ViewfinderProps {
  video: MjpegStream | null;
  mount: ComponentProps<"div">["ref"];
  /** Whether this viewfinder holds the video now. */
  active: boolean;
  idleText: string;
}

function StreamMessage({ video }: { video: MjpegStream }) {
  if (video.status === "live") return null;
  const retryButton = (
    <button type="button" className={styles.control} onClick={video.retry}>
      Coba lagi
    </button>
  );

  return (
    <div className={styles.overlay}>
      {video.status === "connecting" && <p role="status">Menghubungkan ke kamera…</p>}
      {video.status === "retrying" && (
        <>
          <p role="status">Koneksi terputus. Menghubungkan ulang…</p>
          {retryButton}
        </>
      )}
      {video.status === "unavailable" && (
        <>
          <p role="status">Siaran belum tersedia. Pastikan worker kamera berjalan.</p>
          {retryButton}
        </>
      )}
      {video.status === "expired" && (
        <>
          <p role="status">Sesi berakhir.</p>
          <Link className={styles.control} href="/login?expired=1">Masuk kembali</Link>
        </>
      )}
    </div>
  );
}

function Viewfinder({ video, mount, active, idleText }: ViewfinderProps) {
  if (!video) {
    return (
      <div className={styles.viewport}>
        <p>Pratinjau belum tersedia</p>
      </div>
    );
  }
  if (!active) {
    return (
      <div className={styles.viewport}>
        <p>{idleText}</p>
      </div>
    );
  }

  const live = video.status === "live";
  return (
    <div className={`${styles.viewport} ${styles.streaming}`}>
      <div ref={mount} className={styles.frame} />
      {live && !video.isStale && (
        <span className={styles.badge}>
          <span className={styles.dot} aria-hidden="true" />
          LIVE
        </span>
      )}
      {live && video.isStale && (
        <span className={`${styles.badge} ${styles.offline}`}
          title="Worker kamera berhenti mengirim gambar; ini gambar terakhir.">
          OFFLINE
        </span>
      )}
      <StreamMessage video={video} />
    </div>
  );
}

export default function VideoPanel({ cameraId, location, stream = false }: VideoPanelProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const expand = useRef<HTMLButtonElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const { video, mount } = useMjpegStream(cameraId, stream, `Siaran langsung ${location}`);
  const shown = stream ? video : null;

  return (
    <>
      <section className={styles.panel} aria-labelledby="preview-heading">
        <div className={styles.header}>
          <h2 className={styles.heading} id="preview-heading">Pratinjau kamera</h2>
          <button ref={expand} type="button" className={styles.control} aria-haspopup="dialog"
            onClick={() => {
              dialog.current?.showModal();
              setFullscreen(true);
            }}>
            <span className={styles.expandIcon} aria-hidden="true" />
            Layar penuh
          </button>
        </div>
        <Viewfinder video={shown} mount={mount} active={!fullscreen} idleText="Ditampilkan di layar penuh" />
        <p className={styles.caption}>{location} · {cameraId}</p>
      </section>
      <dialog ref={dialog} className={styles.dialog} aria-labelledby="camera-dialog-title"
        onClose={() => {
          setFullscreen(false);
          expand.current?.focus();
        }}>
        <div className={styles.dialogContent}>
          <div className={styles.header}>
            <div>
              <h2 className={styles.heading} id="camera-dialog-title">{location}</h2>
              <p className={styles.caption}>{cameraId}</p>
            </div>
            <button type="button" className={styles.control} onClick={() => dialog.current?.close()}>
              Keluar dari layar penuh
            </button>
          </div>
          <Viewfinder video={shown} mount={mount} active={fullscreen} idleText="" />
        </div>
      </dialog>
    </>
  );
}
