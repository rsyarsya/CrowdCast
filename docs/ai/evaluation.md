# Evaluasi Komponen AI CrowdCast

Dokumen ini merangkum cara komponen AI CrowdCast diuji, angka yang didapat, dan batasannya. Panduan menjalankan dan melatih ulang ada di [Menjalankan Komponen AI](running.html).

## Ringkasan

| Komponen | Metode | Hasil utama |
|---|---|---|
| Deteksi orang | YOLO pretrained, dibandingkan dengan label | Mall Dataset: MAE 3,63 orang per frame (sekitar 31 orang per frame). Kamera Kabukicho: MAE 1,71 |
| Hitungan dalam ROI | 42 frame Kabukicho dihitung manual | MAE 1,71, bias −1,43, precision 84,2%, recall 80,8% |
| Status Sepi/Normal/Ramai | Threshold persentil 25/75 dari 5 malam | Normal ≥ 6, Ramai ≥ 14; status cocok dengan label pada 83,3% frame |
| Prediksi 5/15/30 menit | Ridge 30 lag, dilatih 3 malam, diuji pada malam lain | MAE uji 1,82 / 2,06 / 2,06 orang; status benar 75 sampai 79%. Live 2,5 jam: MAE 2,31 / 2,65 / 2,76 |

Semua model memakai bobot pretrained (COCO). Tidak ada fine-tuning detector, karena data berlabel yang tersedia hanya cukup untuk evaluasi.

## Alur Pemrosesan

1. **Deteksi.** YOLO mendeteksi orang pada frame video 2 kali per detik.
2. **ROI.** Orang dihitung bila titik kaki (tengah bawah kotak, dibatasi ke tepi frame) ada di dalam poligon ROI.
3. **Penghalusan.** Hitungan dihaluskan dengan median bergulir 5 detik.
4. **Record per menit.** Setiap 60 detik, rata-rata hitungan halus menjadi `people_count`.
5. **Status.** Status ditentukan dari threshold. Status live baru berpindah setelah kondisi baru bertahan 30 detik.
6. **Prediksi.** Setiap record menit selesai, model forecast membaca 30 menit terakhir dan memprediksi 5, 15, dan 30 menit ke depan.

## Data

| Data | Isi | Dipakai untuk |
|---|---|---|
| [Mall Dataset](https://personal.ie.cuhk.edu.hk/~ccloy/downloads_mall_dataset.html) | 2000 frame mal dalam ruangan, posisi kepala tiap orang dilabeli | Memilih model dan ukuran input awal |
| Rekaman publik kamera jalan Kabukicho, Shinjuku | 5 malam (21, 22, 24, 25, 27 Agustus 2026), masing-masing 18:00 sampai 05:55 JST, 720p | Hitungan, threshold, dan forecast |
| Label manual Kabukicho | 42 frame dari malam 25 Agustus, tiap orang dalam ROI diklik (`backend/experiments/labels/kabukicho_counts.json`) | Mengukur hitungan pada kamera nyata |

Kelima malam berasal dari kamera dan sudut yang sama, jadi satu ROI (`backend/experiments/configs/roi/kabukicho.json`) dipakai untuk semuanya. Catatan kondisi:

- 21 Agustus adalah malam Jumat.
- 22 Agustus adalah malam Sabtu dan sempat hujan.
- Pada 25 Agustus ada food truck di area ROI.

Video, dataset, dan bobot model tidak disimpan di Git.

## 1. Deteksi Orang

### Mall Dataset

Pada dataset ini, orang dihitung bila titik tengah atas kotak deteksi (perkiraan kepala) jatuh di dalam ROI dataset. Hasil pada 2000 frame:

| Model | imgsz | Tile | conf | MAE | Bias | FPS |
|---|---|---|---|---|---|---|
| yolo11n | 960 | 2x2 | 0,15 | **3,63** | −3,11 | 6,3 |
| yolo11n | 1280 | tidak | 0,15 | 4,81 | −4,61 | 10,4 |
| yolo11n | 640 | 2x2 | 0,15 | 4,85 | −4,65 | 9,2 |
| yolo11s | 640 | 2x2 | 0,15 | 4,98 | −4,79 | 7,1 |
| yolo11n | 960 | tidak | 0,15 | 7,23 | −7,22 | 23,2 |
| yolo11n | 960 | tidak | 0,25 | 10,36 | −10,36 | 46,9 |
| yolov8n | 960 | tidak | 0,25 | 10,96 | −10,96 | 31,0 |
| yolo11s | 960 | tidak | 0,25 | 10,96 | −10,96 | 33,7 |
| yolo11n | 640 | tidak | 0,25 | 13,59 | −13,59 | 30,9 |

FPS diukur di RTX 2050 4 GB. Temuan:

- Semua konfigurasi kurang hitung (bias negatif), karena orang di Mall kecil dan sering terhalang.
- Resolusi input yang lebih besar, tiling 2x2, dan conf yang rendah sama-sama mengurangi undercount.
- Median bergulir hampir tidak mengubah MAE (3,49 sampai 3,82 untuk jendela 0 sampai 3 detik). Gunanya meredam lonjakan sesaat, bukan memperbaiki bias.

### Kamera Kabukicho

Pemilihan akhir dilakukan pada kamera yang benar-benar dipakai, dengan 42 frame berlabel (lihat bagian 2). Ada 32 konfigurasi yang dibandingkan. Lima teratas:

| Model | imgsz | Tile | conf | ms/frame | MAE | Bias | Status cocok* |
|---|---|---|---|---|---|---|---|
| **yolo11s** | **1280** | **tidak** | **0,10** | **49** | **1,71** | −1,43 | 76,2% |
| yolo11n | 960 | 2x2 | 0,10 | 86 | 1,81 | −1,43 | 78,6% |
| yolo11s | 960 | 2x2 | 0,10 | 144 | 1,81 | −1,52 | 76,2% |
| yolo11s | 1280 | 2x2 | 0,10 | 255 | 1,86 | −1,43 | 83,3% |
| yolo11n | 1280 | tidak | 0,10 | 23 | 2,05 | −1,86 | 81,0% |

\* Status cocok di tabel ini memakai threshold lama, 4/12.

**Konfigurasi terpilih: `yolo11s.pt`, imgsz 1280, tanpa tile, conf 0,10.**

- Konfigurasi ini paling akurat dan hampir dua kali lebih cepat dari konfigurasi lama (yolo11n 960 2x2, conf 0,15, MAE 2,14).
- Di Kabukicho orang tampak lebih besar daripada di Mall, jadi tiling tidak lagi memberi keuntungan.

## 2. Hitungan dalam ROI

Cara mengukur:

1. Sebanyak 42 frame diambil berstrata dari menit Sepi, Normal, dan Ramai.
2. Setiap orang di dalam ROI diklik manual.
3. Klik dicocokkan dengan kotak deteksi (kotak diperbesar 15%) untuk menghitung precision dan recall per orang.

Skrip: `backend/experiments/count_eval.py`.

| Ukuran | Nilai |
|---|---|
| Orang dalam ROI (label / pipeline) | 398 / 338 |
| MAE / RMSE | 1,71 / 2,23 orang |
| Bias | −1,43 orang (sekitar 15% kurang) |
| Precision / recall per orang | 84,2% / 80,8% |
| Status cocok (threshold 6/14) | 83,3% |

| Status menurut label | Frame | MAE | Bias | Status cocok |
|---|---|---|---|---|
| Sepi | 16 | 0,88 | −0,62 | 100% |
| Normal | 13 | 2,00 | −1,54 | 76,9% |
| Ramai | 13 | 2,46 | −2,31 | 69,2% |

![Hitungan pipeline terhadap label manual](images/count-scatter.png)

Error membesar saat ramai, karena orang lebih sering saling menutupi dan berkelompok di tepi ROI. Kesalahan status terbanyak terjadi di dekat batas Normal/Ramai: hitungan pipeline sedikit di bawah 14 sementara label 14 sampai 18. Frame dengan error terbesar disimpan lokal di `backend/experiments/outputs/count_eval/`. File itu tidak disalin ke dokumen karena wajah orang terlihat jelas.

## 3. Status Sepi/Normal/Ramai

Threshold ditentukan dari data, bukan ditebak:

- Persentil 25 dan 75 dari hitungan per menit pada kelima malam (3575 menit).
- Hasilnya **Normal mulai 6 orang** dan **Ramai mulai 14 orang**.
- Sebaran status: Sepi 23,5%, Normal 49,2%, Ramai 27,3%.

| Malam | Rata-rata | Maks | Menit Ramai | Menit Sepi |
|---|---|---|---|---|
| 21 Agustus (Jumat) | 12,8 | 24 | 339 | 47 |
| 22 Agustus (Sabtu, hujan) | 13,6 | 24 | 369 | 29 |
| 24 Agustus | 8,0 | 19 | 79 | 266 |
| 25 Agustus | 8,5 | 21 | 129 | 251 |
| 27 Agustus | 7,9 | 18 | 59 | 247 |

![Hitungan per menit lima malam](images/kabukicho-nights.png)

Malam Jumat dan Sabtu tetap ramai setelah tengah malam. Malam lain turun ke Sepi mulai sekitar pukul 01:00.

**Kestabilan status live.** Tanpa penahan, status berganti terlalu sering karena hitungan naik-turun di sekitar threshold. Dengan dwell 30 detik, status baru berlaku hanya bila bertahan 30 detik.

| Varian | Pergantian status per jam |
|---|---|
| Tanpa dwell | 181,6 |
| Dwell 30 detik (dipakai) | 8,0 |
| Margin 2 orang + dwell 30 detik | 4,6 |

Varian margin tidak dipakai karena menggeser sebaran status. Hitungan 13 bisa tetap tampil Ramai lama setelah turun dari 14, sehingga status tidak lagi sesuai dengan threshold yang terlihat pengguna.

## 4. Prediksi 5, 15, dan 30 Menit

### Pembagian data

Data dibagi per malam, tidak diacak per menit, agar model diuji pada malam yang belum pernah dilihatnya:

| Bagian | Malam | Kegunaan |
|---|---|---|
| Latih | 21, 22, 24 Agustus | Melatih model |
| Validasi | 25 Agustus | Memilih model dan parameternya |
| Uji | 27 Agustus | Angka akhir, tidak dipakai untuk memilih |

Setiap sampel berisi 30 menit terakhir sebagai input dan hitungan 5, 15, serta 30 menit kemudian sebagai target. Sampel tidak pernah melintasi dua malam.

### Kandidat

| Keluarga | Penjelasan |
|---|---|
| naive | Prediksi = hitungan menit terakhir |
| moving average 5/10/15/30 | Rata-rata N menit terakhir |
| profile 10m/30m | Rata-rata malam latih pada jam yang sama. Versi *adjusted* ikut membawa selisih kondisi sekarang terhadap rata-rata itu |
| ridge (alpha 1 sampai 1000) | Regresi linear 30 lag dengan regularisasi. Versi `_time` menambah jam (sin/cos) |
| GRU | GRU 16 unit, 5 seed dirata-ratakan. Versi `_time` menambah jam di tiap langkah |

### Hasil

MAE dalam satuan orang, diurutkan menurut validasi. Kolom "Status" adalah status benar pada horizon 5/15/30 menit.

| Model | Val MAE rata-rata | Uji MAE 5 | Uji MAE 15 | Uji MAE 30 | Uji status 5/15/30 |
|---|---|---|---|---|---|
| gru_time | 2,01 | 1,88 | 2,10 | 2,11 | 79% / 75% / 73% |
| ridge1000_time | 2,07 | 1,83 | 2,06 | 2,05 | 79% / 75% / 74% |
| gru | 2,08 | 1,83 | 2,07 | 2,07 | 80% / 78% / 75% |
| **ridge1000 (dipakai)** | **2,11** | **1,82** | **2,06** | **2,06** | **79% / 75% / 75%** |
| moving_average_10 | 2,16 | 1,89 | 2,20 | 2,26 | 79% / 75% / 72% |
| profile_10m_adjusted | 2,18 | 2,05 | 2,27 | 2,43 | 71% / 68% / 67% |
| moving_average_5 | 2,23 | 1,89 | 2,22 | 2,30 | 78% / 73% / 71% |
| naive | 2,45 | 2,23 | 2,50 | 2,60 | 73% / 71% / 67% |
| profile_10m | 3,41 | 3,93 | 3,91 | 3,90 | 39% / 39% / 40% |

Hasil lengkap ada di `backend/experiments/outputs/phase5/forecast_report.csv`.

![Prediksi ridge dan naive pada malam uji](images/forecast-test.png)

### Model terpilih: ridge alpha 1000 tanpa fitur jam

- **Selisihnya kecil.** GRU dengan fitur jam memang terbaik di validasi, tapi selisihnya hanya 0,1 orang. Di data uji, ridge malah sedikit lebih baik. Selisih sekecil ini masih di dalam variasi antar-malam.
- **Lebih sederhana dijalankan.** Ridge hanya 30 koefisien dalam file JSON. Model ini tidak butuh PyTorch saat prediksi dan tidak butuh jam video.
- **Aman tanpa jam asli.** Model berfitur jam salah membaca waktu bila worker memutar ulang video tanpa `--scene-start`. Ridge tanpa jam tidak punya masalah ini.

Profil jam murni gagal karena rata-rata per jam terangkat oleh malam Jumat dan Sabtu, sementara malam validasi dan uji adalah malam biasa. Versi *adjusted* memperbaikinya, tetapi tetap kalah dari model yang membaca riwayat terbaru.

Semua model, termasuk ridge, cenderung menghasilkan garis yang halus. Lonjakan singkat dan tak terduga (misalnya rombongan lewat) tidak bisa diprediksi dan menjadi sumber error terbesar.

### Evaluasi live

Prediksi yang disimpan worker dibandingkan dengan record aktual pada `target_time`. Caranya ada dua, dengan hasil yang sama:

- endpoint `GET /api/v1/cameras/{camera_id}/predictions/accuracy`;
- skrip `app.scripts.evaluate_predictions`.

Pada 29 November 2026 worker dijalankan 2,5 jam (19:42 sampai 22:11 WIB) dengan detector dan model ridge terpilih. Worker memutar rekaman malam 27 Agustus mulai pukul 23:00 JST, jadi data yang dilihat berasal dari jam 23:00 sampai 01:30 video.

- **Riwayat awal:** riwayat lama di database dibuang otomatis karena jedanya lebih dari 5 menit. Prediksi pertama muncul setelah 30 menit data live terkumpul.
- **Laju deteksi:** RAM laptop sedang sempit, sehingga deteksi berjalan 1,9 kali per detik (target 2).
- **Data:** 149 record per menit tanpa celah, rata-rata 8,0 orang.

| Model | Horizon | Sampel | MAE | RMSE | Bias | Status benar |
|---|---|---|---|---|---|---|
| **ridge (live)** | 5 menit | 116 | **2,31** | 2,85 | +0,47 | 79,3% |
| **ridge (live)** | 15 menit | 106 | **2,65** | 3,19 | +0,73 | 72,6% |
| **ridge (live)** | 30 menit | 91 | **2,76** | 3,34 | +1,09 | 68,1% |
| moving average 10 | 5 / 15 / 30 menit | 115 / 105 / 90 | 2,37 / 2,81 / 2,93 | | +0,37 / +0,96 / +1,49 | |
| naive | 5 / 15 / 30 menit | 115 / 105 / 90 | 2,69 / 3,02 / 3,68 | | +0,18 / +0,81 / +1,63 | |

Baris moving average dan naive dihitung dari record live yang sama sebagai pembanding. Sel yang kosong tidak dihitung.

- **Ridge tetap paling baik** di ketiga horizon, sama seperti di evaluasi offline.
- **MAE live lebih tinggi daripada offline** (1,82 / 2,06 / 2,06 orang). Rentang 23:00 sampai 01:30 adalah saat keramaian turun tajam, sementara offline dihitung atas satu malam penuh. Hitungan live juga berasal dari deteksi ulang, bukan dari dataset yang sama.
- **Bias positif yang membesar di horizon panjang** artinya model terlambat mengikuti penurunan. Model belum tahu bahwa malam biasa sepi setelah tengah malam.

## Kartu Model

### Detector

| | |
|---|---|
| Model | Ultralytics `yolo11s.pt`, pretrained COCO, hanya kelas `person` |
| Input | Frame penuh, imgsz 1280, conf 0,10, tanpa tiling |
| Kecepatan | 49 ms/frame di RTX 2050 4 GB. Worker mendeteksi 2 kali per detik |
| Akurasi | MAE 1,71 orang per frame di Kabukicho, recall 80,8%, precision 84,2% |
| Batasan | Cenderung kurang hitung saat ramai dan untuk orang yang tertutup sebagian. Belum diuji untuk siang hari, hujan deras, atau sudut kamera lain |

### Forecaster

| | |
|---|---|
| Model | Regresi ridge (alpha 1000), input 30 menit terakhir, output 5/15/30 menit |
| File | `backend/data/models/forecast/CAM-02.json` (tidak di-commit) |
| Data latih | 3 malam Kabukicho (2145 menit). Validasi 1 malam, uji 1 malam |
| Akurasi uji | MAE 1,82 / 2,06 / 2,06 orang. Status benar 79% / 75% / 75% |
| Fallback | Bila file model tidak ada, dipakai moving average 10 menit |
| Batasan | Hanya cocok untuk kamera dan ROI ini. Tidak tahu hari dalam minggu atau cuaca. Perlu 30 menit riwayat tanpa celah |

