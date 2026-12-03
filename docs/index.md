---
layout: project
title: CrowdCast · Pemantauan dan prediksi kerumunan
description: Dokumentasi final Senior Project CrowdCast, dari cara membaca dashboard hingga evaluasi deteksi dan prediksi.
---

# Membaca kepadatan kerumunan dari kamera

CrowdCast membantu operator melihat berapa orang yang berada di area kamera, bagaimana kepadatannya berubah, dan berapa orang yang diperkirakan hadir dalam setengah jam ke depan. Proyek ini menggabungkan visi komputer, komunikasi jaringan, dan layanan cloud pada Azure DTETI.

[Buka aplikasi CrowdCast](https://crowdcast-reguler3.australiaeast.cloudapp.azure.com/) · [Lihat kode sumber](https://github.com/rsyarsya/CrowdCast)

<figure><img src="images/dashboard-azure.png" alt="Dashboard CAM-02 menampilkan jumlah orang, status, waktu pengukuran, prediksi, dan tren"><figcaption>Dashboard Azure pada 3 Desember 2026. CAM-02 berstatus offline saat tangkapan layar diambil. Ringkasan dan prediksi menunjukkan hasil tersimpan untuk Kabukicho, Shinjuku.</figcaption></figure>

## Panduan operator

1. Buka aplikasi dan masuk dengan akun yang diberikan tim. Pilih kamera yang tersedia.
2. Baca **Jumlah orang**, **Status kepadatan**, dan **Terakhir diukur** bersama-sama. Pratinjau menampilkan video saat worker mengirim frame. Saat kamera offline, perhatikan waktu pengukuran terakhir.
3. Buka **Tren kepadatan** untuk melihat riwayat satu atau 24 jam. Satu record merangkum satu menit pengamatan.
4. Gunakan kartu **Prediksi keramaian** untuk membandingkan horizon 5, 15, dan 30 menit. Prediksi pertama memerlukan 30 menit riwayat berurutan.

**Catatan verifikasi, 3 Desember 2026.** Pada tiga pemeriksaan tanpa refresh pukul 20.41–20.43 WIB, CAM-02 tetap menampilkan pengukuran terakhir pukul 19.28 WIB. Login, ringkasan, prediksi tersimpan, dan grafik tren dapat dibuka. Pembaruan live di Azure masih perlu diamati saat kamera mengirim data baru.

## Dari video ke dashboard

Worker di laptop membaca kamera atau rekaman, mendeteksi orang dengan YOLO, lalu menghitung orang yang titik kakinya berada dalam poligon area pengamatan. Median lima detik membantu menstabilkan hitungan. Pada kamera evaluasi Kabukicho, status Normal mulai dari 6 orang dan Ramai dari 14 orang. Status live berpindah setelah kondisi baru bertahan 30 detik.

![Diagram alur pemrosesan video](images/week-04-video-processing-flow.png)

Worker mengirim hasil ke FastAPI di VM Azure. PostgreSQL menyimpan record dan prediksi. Caddy meneruskan permintaan HTTPS ke dashboard Next.js dan API. Browser menerima video melalui MJPEG dan pembaruan angka melalui Server-Sent Events. [Arsitektur dan panduan deployment](https://github.com/rsyarsya/CrowdCast/blob/main/deploy/README.md)

## Seberapa akurat hasilnya?

Pada **42 frame** berlabel manual dari Kabukicho, selisih absolut hitungan rata-rata **1,71 orang**. Status hasil sistem cocok dengan label pada **83,3% frame**. Orang yang saling menutupi masih dapat terlewat.

Model Ridge membaca 30 record menit terakhir. Pada pengujian worker selama 2,5 jam dengan rekaman yang diputar ulang, kesalahan absolut rata-rata mencapai **2,31 orang** untuk horizon 5 menit, **2,65** untuk 15 menit, dan **2,76** untuk 30 menit. Hasil ini berlaku untuk kamera dan kondisi yang diuji. [Metode dan hasil evaluasi lengkap](ai/evaluation.html)

## Dokumentasi teknis

- [Setup dashboard lokal](https://github.com/rsyarsya/CrowdCast/blob/main/frontend/README.md) dan [setup backend](https://github.com/rsyarsya/CrowdCast/blob/main/backend/README.md)
- [Menjalankan worker, memutar rekaman, dan mengevaluasi model](ai/running.html)
- [Referensi endpoint API](https://crowdcast-reguler3.australiaeast.cloudapp.azure.com/docs)
- [Panduan VM Azure DTETI](https://github.com/rsyarsya/CrowdCast/blob/main/deploy/azure-portal.md)
- [Arsip eksplorasi desain](design/visual-direction.html) dan [progres prototipe](progress/week-06.html)

## Tim CrowdCast

Senior Project Teknologi Informasi, Departemen Teknik Elektro dan Teknologi Informasi, Fakultas Teknik, Universitas Gadjah Mada.

- Rasyadwa Arsya Irnantyanto — 24/534714/TK/59283
- Raditya Azhar Ananta — 24/539913/TK/59881
- Ghaisan Rifqi Kamiel — 24/540091/TK/59899
