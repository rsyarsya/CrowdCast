"use client";

import { useRef } from "react";

import styles from "./VideoPanel.module.css";

interface VideoPanelProps {
  cameraId: string;
  location: string;
}

function Viewfinder() {
  return (
    <div className={styles.viewport}>
      <p>Pratinjau belum tersedia</p>
    </div>
  );
}

export default function VideoPanel({ cameraId, location }: VideoPanelProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const expand = useRef<HTMLButtonElement>(null);

  return (
    <>
      <section className={styles.panel} aria-labelledby="preview-heading">
        <div className={styles.header}>
          <h2 className={styles.heading} id="preview-heading">Pratinjau kamera</h2>
          <button ref={expand} type="button" className={styles.control} aria-haspopup="dialog"
            onClick={() => dialog.current?.showModal()}>
            <span className={styles.expandIcon} aria-hidden="true" />
            Layar penuh
          </button>
        </div>
        <Viewfinder />
        <p className={styles.caption}>{location} · {cameraId}</p>
      </section>
      <dialog ref={dialog} className={styles.dialog} aria-labelledby="camera-dialog-title"
        onClose={() => expand.current?.focus()}>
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
          <Viewfinder />
        </div>
      </dialog>
    </>
  );
}
