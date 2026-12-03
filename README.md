<p align="center"><img src="docs/images/crowdcast-logo.png" width="300" alt="CrowdCast"></p>

<h3 align="center">Seberapa padat area kamera sekarang, dan bagaimana kondisi setengah jam ke depan?</h3>

CrowdCast membantu operator membaca rekaman atau siaran kamera sebagai jumlah orang, status **Sepi, Normal, atau Ramai**, dan prediksi 5, 15, serta 30 menit ke depan. Operator dapat membandingkan pratinjau kamera dengan tren pengukuran dari area yang sama.

<p align="center"><a href="https://crowdcast-reguler3.australiaeast.cloudapp.azure.com/">Buka aplikasi</a> · <a href="https://rsyarsya.github.io/CrowdCast/">Dokumentasi proyek</a> · <a href="#tampilan">Screenshot</a> · <a href="#cara-kerja">Cara kerja</a> · <a href="#pengembangan-lokal">Pengembangan lokal</a></p>

## Tampilan

![Dashboard CrowdCast di Azure dengan ringkasan kepadatan, prediksi dan tren CAM-02](docs/images/dashboard-azure.png)

Dashboard Azure, 3 Desember 2026. Kamera Kabukicho berstatus **OFFLINE** saat gambar diambil. Angka 11 orang dan prediksi di layar berasal dari pengukuran tersimpan. Periksa **Terakhir diukur** sebelum memakai angka tersebut untuk keputusan saat ini.

| Beranda versi final di repositori | Login pada deployment Azure |
| --- | --- |
| ![Beranda dengan ilustrasi pemindaian lobi](docs/images/beranda-final.png) | ![Form masuk CrowdCast](docs/images/login-final.png) |

## Cara kerja

![Diagram alur pemrosesan video CrowdCast](docs/images/week-04-video-processing-flow.png)

1. Worker di laptop membaca video, menjalankan YOLO, dan menghitung orang dalam area pengamatan kamera. Penghalusan selama lima detik mengurangi perubahan hitungan antar-frame.
2. Worker mengirim frame, bacaan live, dan record per menit ke FastAPI di Azure. PostgreSQL menyimpan riwayat dan prediksi. Ridge menggunakan 30 menit riwayat berurutan untuk memperkirakan jumlah orang.
3. Dashboard Next.js menerima video MJPEG dan pembaruan melalui Server-Sent Events. Operator dapat memilih kamera yang tersedia, melihat status dan prediksi, serta membuka **Tren kepadatan** untuk rentang 1 atau 24 jam.

Administrator juga dapat mengelola kamera dan pengguna melalui API. Rincian endpoint tersedia di [dokumentasi API](https://crowdcast-reguler3.australiaeast.cloudapp.azure.com/docs).

## Hasil evaluasi

Pada 42 frame berlabel manual dari kamera Kabukicho, rata-rata kesalahan absolut hitungan adalah **1,71 orang** dan status cocok pada **83,3% frame**. Pada uji worker selama 2,5 jam dengan pemutaran rekaman, kesalahan absolut rata-rata prediksi untuk 5, 15, dan 30 menit masing-masing **2,31**, **2,65**, dan **2,76 orang**. Sudut kamera dan area pengamatan menentukan cara membaca angka tersebut. [Metode, data uji, dan batasan](docs/ai/evaluation.md)

## Pengembangan lokal

1. Siapkan PostgreSQL dari root repositori dengan `docker compose up -d db`. Ikuti [setup backend](backend/README.md) untuk dependensi Python, migrasi, akun lokal, dan API.
2. Ikuti [setup frontend](frontend/README.md) untuk menjalankan Next.js. Hubungkan ke API lokal dan buka `/dashboard` untuk masuk.
3. Untuk data bergerak, jalankan worker sesuai [panduan AI](docs/ai/running.md). Untuk showcase departemen, lihat [panduan Azure DTETI](deploy/azure-portal.md).

## Pengujian

Di folder `frontend`, jalankan `npm ci`, `npm test`, `npm run typecheck`, `npm run lint`, dan `npm run build`. Backend menggunakan pytest. [Workflow CI](.github/workflows/main.yml) juga memeriksa struktur repo dan membangun image API.

Tes koneksi frontend memeriksa penerimaan bacaan setelah sambungan pulih. Satu skenario memakai `it.fails` untuk merekam masalah yang teramati saat pengujian lokal: setelah koneksi putus dan tersambung ulang, angka live lama dapat tetap terlihat sampai event baru diterima.

## Tim

Senior Project Teknologi Informasi, DTETI, Fakultas Teknik, Universitas Gadjah Mada.

| Anggota | NIM |
| --- | --- |
| Rasyadwa Arsya Irnantyanto | 24/534714/TK/59283 |
| Raditya Azhar Ananta | 24/539913/TK/59881 |
| Ghaisan Rifqi Kamiel | 24/540091/TK/59899 |
