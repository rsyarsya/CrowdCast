# Menjalankan Komponen AI CrowdCast

Panduan ini untuk demo, pengujian ulang, dan pelatihan ulang. Hasil evaluasinya ada di [Evaluasi Komponen AI](evaluation.html).

Semua perintah dijalankan dari folder `backend` di PowerShell.

## Persiapan

1. Ikuti bagian **Setup** dan **Setup AI** di `backend/README.md`: venv, PyTorch CUDA, `requirements-ai.txt`, dan `WORKER_API_KEY` di `.env`.
2. Letakkan file di `backend/data/` (folder ini diabaikan Git):

   | Isi | Lokasi |
   |---|---|
   | Rekaman per malam | `data/videos/kabukicho_night_<YYYY-MM-DD>_720p.mp4` |
   | Bobot YOLO (diunduh otomatis bila belum ada) | `data/models/yolo11s.pt` |
   | Model forecast | `data/models/forecast/CAM-02.json` |

3. Jalankan database dari root repository (`docker compose up -d db`), lalu migrasi dan API dari folder `backend`:

   ```powershell
   .\.venv\Scripts\python.exe -m alembic upgrade head
   .\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
   ```

## Demo Live

### 1. Daftarkan kamera dan isi riwayat

Langkah ini cukup sekali, atau diulang setelah ROI atau threshold berubah.

```powershell
.\.venv\Scripts\python.exe -m app.scripts.register_camera --code CAM-02 --name "Kabukicho" --location "Kabukicho, Shinjuku" --source data/videos/kabukicho_night_2026-08-27_720p.mp4 --roi experiments/configs/roi/kabukicho.json --normal 6 --ramai 14
.\.venv\Scripts\python.exe -m app.scripts.backfill_records --camera CAM-02 --csv experiments/outputs/phase3/kabukicho_minutes.csv --night 2026-08-27 --replace
```

- `--night` mengambil satu malam dari dataset lima malam.
- Waktunya digeser agar riwayat berakhir tepat sebelum sekarang.
- `--replace` menghapus **seluruh** record kamera lebih dulu.

### 2. Jalankan worker

```powershell
.\.venv\Scripts\python.exe -m app.worker --camera CAM-02 --start-minute 300
```

Default worker sudah memakai konfigurasi terpilih: `yolo11s.pt`, imgsz 1280, conf 0,10, tanpa tile, deteksi 2 kali per detik.

| Opsi | Kegunaan |
|---|---|
| `--start-minute 300` | Mulai dari menit ke-300 video, yaitu pukul 23:00 JST, jam ramai |
| `--no-loop` | Berhenti saat video habis (default: diulang) |
| `--forecast-model PATH` | Pakai file model lain |
| `--no-forecast` | Tanpa prediksi |
| `--scene-start 2026-08-27T18:00:00+09:00` | Jam frame pertama video. Hanya dibutuhkan model berfitur jam (profile, `*_time`). Ridge yang dipakai sekarang tidak membutuhkannya |

Worker butuh sekitar 2,5 GB RAM dan GPU. Hentikan dengan Ctrl+C; record menit terakhir tetap dikirim.

### 3. Periksa hasil

Lewat Swagger di `http://localhost:8000/docs`:

- `GET /api/v1/cameras/CAM-02/live`: hitungan dan status saat ini.
- `GET /api/v1/cameras/CAM-02/predictions/latest`: prediksi 5/15/30 menit, dengan `is_simulation: false`.
- Stream video: buka `/api/v1/cameras/CAM-02/stream?ticket=<ticket>` di browser. Tiket didapat dari `POST /api/v1/cameras/CAM-02/ticket`.

### 4. Ukur akurasi prediksi live

Prediksi baru bisa dinilai setelah `target_time`-nya lewat. Biarkan worker berjalan minimal 1 jam, lalu jalankan:

```powershell
.\.venv\Scripts\python.exe -m app.scripts.evaluate_predictions --camera CAM-02 --hours 2
```

Hasil yang sama tersedia lewat `GET /api/v1/cameras/CAM-02/predictions/accuracy?hours=2`, untuk semua pengguna yang login. Isinya MAE, RMSE, bias, dan status benar per horizon.

## Membangun Ulang Dataset

Langkah ini diperlukan bila ada video malam baru, ROI berubah, atau konfigurasi detector berubah.

1. **(Opsional) Gambar ulang ROI.** Beberapa menit video ditumpuk agar jalur orang terlihat. Klik sudut area lantai, lalu Enter untuk menyimpan.

   ```powershell
   .\.venv\Scripts\python.exe experiments\roi_tool.py --camera kabukicho --minutes 0 300 390 600
   ```

2. **Deteksi** pada setiap video di `data/videos`. Pekerjaan ini butuh GPU, sekitar 2 menit per potongan 30 menit, atau kurang lebih 50 menit per malam di RTX 2050. Potongan yang sudah selesai dilewati, jadi perintah bisa diulang setelah gagal.

   ```powershell
   .\.venv\Scripts\python.exe experiments\phase3_dataset.py extract
   .\.venv\Scripts\python.exe experiments\phase3_dataset.py extract --videos 08-28
   ```

3. **Dataset per menit dan threshold.** Langkah ini tanpa GPU. Hasilnya `outputs/phase3/kabukicho_minutes.csv`, threshold persentil 25/75, dan grafik `kabukicho_nights.png`.

   ```powershell
   .\.venv\Scripts\python.exe experiments\phase3_dataset.py build
   ```

4. Daftarkan ulang kamera dengan threshold baru, lalu jalankan backfill (bagian Demo Live, langkah 1).

## Melatih Ulang Model Forecast

```powershell
.\.venv\Scripts\python.exe experiments\phase5_forecast.py --normal 6 --ramai 14
```

- `--train`, `--val`, dan `--test` berisi daftar malam. Defaultnya latih 21, 22, 24; validasi 25; uji 27.
- Tabel validasi dan uji dicetak di layar.
- Model terbaik di validasi disimpan ke `data/models/forecast/CAM-02.json` (atau `.pt` untuk GRU). File lama dihapus.
- `--choose` menyimpan kandidat lain. Model yang sekarang dipakai dibuat dengan:

  ```powershell
  .\.venv\Scripts\python.exe experiments\phase5_forecast.py --normal 6 --ramai 14 --choose linear_ridge1000
  ```

- `--no-gru` melewati GRU agar lebih cepat.

Hasil lengkap ada di `outputs/phase5/forecast_report.csv`, dan grafik malam uji di `forecast_test.png`. Worker memuat model baru saat dijalankan ulang.

## Mengukur Ulang Hitungan

Lakukan ini setelah ROI atau detector berubah, atau untuk kamera baru.

```powershell
.\.venv\Scripts\python.exe experiments\count_eval.py sample --frames 42
.\.venv\Scripts\python.exe experiments\count_eval.py label
.\.venv\Scripts\python.exe experiments\count_eval.py evaluate --normal-from 6 --ramai-from 14
.\.venv\Scripts\python.exe experiments\count_eval.py sweep
```

| Perintah | Kegunaan |
|---|---|
| `sample` | Mengambil frame berstrata dari menit Sepi, Normal, dan Ramai |
| `label` | Membuka tiap frame. Klik kiri di kaki tiap orang dalam ROI. Klik kanan membatalkan klik terakhir. Enter lanjut, `b` mundur, Esc simpan dan keluar |
| `evaluate` | Membandingkan label dengan deteksi tersimpan, lalu menulis ringkasan dan grafik ke `outputs/count_eval/` |
| `sweep` | Membandingkan kombinasi model, imgsz, tile, dan conf pada frame berlabel |

Label tersimpan di `experiments/labels/kabukicho_counts.json` dan masuk Git.

## Masalah Umum

| Gejala | Penyebab dan solusi |
|---|---|
| Log worker "No forecast model ... using a 10-minute moving average" | File `data/models/forecast/CAM-02.json` tidak ada. Jalankan pelatihan ulang |
| Prediksi tidak muncul | Worker butuh 30 menit riwayat tanpa celah. Jalankan backfill atau tunggu 30 menit |
| Prediksi model berfitur jam (profile, `*_time`) janggal saat replay | Tanpa `--scene-start`, model membaca jam saat ini, bukan jam di video. Tambahkan `--scene-start` |
| Ingest gagal dengan 500 | Migrasi database belum terbaru. Jalankan `alembic upgrade head` |
| Worker lambat atau kehabisan memori | Tutup aplikasi berat. Sebagai alternatif, coba `--weights yolo11n.pt` (lebih cepat, MAE 2,05) |
