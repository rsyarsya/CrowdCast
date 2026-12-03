# Deploy CrowdCast ke Azure DTETI lewat Portal

Panduan ini men-deploy dashboard Next.js, API FastAPI, PostgreSQL, dan HTTPS ke **satu VM kelompok** di Azure DTETI, cukup lewat Azure Portal dan SSH. Vision worker berjalan dari laptop ber-GPU dan mengirim data ke VM.

Hasil akhirnya satu alamat HTTPS:

| URL | Isi |
|---|---|
| `https://<domain>/` | Dashboard (login, monitoring, video live) |
| `https://<domain>/docs` | Swagger API |
| `https://<domain>/api/v1/...` | API yang dipanggil dashboard dan worker |
| `https://<domain>/health/ready` | Cek API + database |

`<domain>` adalah nama DNS gratis dari Azure, misalnya `crowdcast-iup2.indonesiacentral.cloudapp.azure.com`.

```
Laptop (GPU)                         VM Azure DTETI (Standard_B2ls_v2)
python -m app.worker  --HTTPS-->  Caddy (443, sertifikat Let's Encrypt otomatis)
                                    |-- /api, /docs --> api (FastAPI) --> db (PostgreSQL)
Browser --------------HTTPS------>  |-- lainnya     --> frontend (Next.js) --> api
```

## Ketentuan hosting DTETI

Resource di luar ketentuan ini dimatikan asisten tanpa pemberitahuan:

| Ketentuan | Nilai yang dipakai di panduan ini |
|---|---|
| Jumlah VM | **Satu** VM per kelompok, di resource group kelompok |
| Nama VM | `(reguler/iup)-kelompok-(nomor)`, misalnya `iup-kelompok-2` |
| Ukuran | **Standard_B2ls_v2** (2 vCPU, 4 GiB RAM) |
| OS | Ubuntu Server LTS |
| Disk | 1 OS disk **Standard SSD (LRS)**, maksimal **32 GiB**, tanpa data disk |
| Jaringan | 1 Public IP Standard + NSG standar. Tanpa NAT Gateway, Load Balancer, Application Gateway, atau Azure Firewall |
| Waktu nyala | Mulai **H-1** sebelum presentasi; asisten mematikan VM setelah penilaian |

Akibatnya untuk CrowdCast:

- **Worker tidak dijalankan di VM.** YOLO butuh CPU besar; di 2 vCPU burstable deteksi sangat lambat dan merebut CPU dari API. Worker berjalan dari laptop (langkah 9), jadi laptop harus menyala dan online selama demo live.
- **Deploy sungguhan baru bisa dilakukan H-1.** Latih dulu seluruh langkah di tempat lain (lihat [Gladi sebelum H-1](#gladi-sebelum-h-1)) supaya di hari H-1 tinggal mengulang.
- Disk 32 GiB cukup: semua image dan database sekitar 3 GB, dan video tidak perlu diunggah karena worker membaca video di laptop.

## 0. Persiapan

- Akun Azure kampus dengan akses ke subscription **DTETI-LabIT** dan resource group kelompok.
- Nomor kelompok dan jenis kelas (reguler/iup) untuk nama VM.
- Di laptop: repository CrowdCast dengan `backend/.venv` yang sudah bisa menjalankan worker, video kamera di `backend/data/videos/`, model forecast di `backend/data/models/forecast/CAM-02.json`, dan CSV riwayat `backend/experiments/outputs/phase3/kabukicho_minutes.csv`.
- Resource milik kelompok lain di resource group yang sama: **jangan diubah atau dihapus**, dan jangan hapus resource group-nya. Bila masih ada VM lama milik kelompok sendiri, hapus atau pakai ulang, karena hanya boleh satu VM per kelompok.

## 1. Buat kunci SSH di laptop

Buat kunci sendiri, jangan pakai *Generate new key pair* di Portal: unduhan private key dari Portal bisa gagal (misalnya diblokir Brave Shields) dan kunci itu tidak bisa diunduh ulang. Di PowerShell:

```powershell
ssh-keygen -t ed25519 -f "$HOME\.ssh\crowdcast-vm_key" -C reguler-kelompok-<nomor>
Get-Content "$HOME\.ssh\crowdcast-vm_key.pub"
```

Salin satu baris yang diawali `ssh-ed25519` (public key). File `crowdcast-vm_key` tanpa `.pub` adalah private key: jangan dibagikan. Teman sekelompok yang butuh SSH cukup mengirim public key mereka untuk ditambahkan ke `~/.ssh/authorized_keys` di VM. Bila private key hilang, buka VM di Portal > **Help** > **Reset password** > *Reset SSH public key*.

## 2. Buat VM (H-1)

Portal: **Virtual machines** > **Create** > **Azure virtual machine**.

**Basics**

| Isian | Nilai |
|---|---|
| Subscription | `DTETI-LabIT` |
| Resource group | Resource group kelompok, misalnya `Resource_Group_1-3` |
| Virtual machine name | `iup-kelompok-<nomor>` (atau `reguler-kelompok-<nomor>`) |
| Region | **(Asia Pacific) Indonesia Central** |
| Availability options | No infrastructure redundancy required |
| Image | **Ubuntu Server 24.04 LTS - x64 Gen2** |
| Size | **Standard_B2ls_v2** (cari lewat *See all sizes*) |
| Authentication type | SSH public key |
| Username | `azureuser` |
| SSH public key source | **Use existing public key** |
| Public key | Tempel public key dari langkah 1 |
| Public inbound ports | Allow selected ports: **SSH (22), HTTP (80), HTTPS (443)** |

**Disks**: OS disk size **32 GiB** (atau *Image default* 30 GiB), OS disk type **Standard SSD (locally-redundant storage)**. Jangan tambah data disk.

**Networking**: virtual network boleh yang sudah ada di resource group. Public IP *(new)* dengan SKU Standard. NIC network security group *Basic* dengan port 22, 80, 443. Centang **Delete public IP and NIC when VM is deleted**. Jangan pilih opsi load balancing.

**Management**: biarkan *Auto-shutdown* mati.

Klik **Review + create**, pastikan ringkasan sesuai tabel ketentuan, lalu **Create**. Bila form sempat ter-reset (misalnya setelah kembali dari jendela lain), cek ulang region, ukuran, disk, dan jaringan sebelum **Create**.

Jika muncul error:

| Error | Artinya | Tindakan |
|---|---|---|
| `AuthorizationFailed` | Akun belum punya hak membuat resource | Minta peran *Contributor* pada resource group ke asisten |
| `RequestDisallowedByPolicy` | Isian di luar policy | Cocokkan lagi dengan tabel ketentuan |
| `QuotaExceeded`, `SkuNotAvailable` | Kuota habis atau ukuran tidak tersedia | Laporkan ke asisten; jangan ganti ke ukuran lain |

## 3. Beri nama domain

1. Setelah deployment selesai, klik **Go to resource**. Di Overview, klik link **Public IP address**.
2. Menu **Configuration**: isi **DNS name label** dengan nama unik huruf kecil, misalnya `crowdcast-iup2`, lalu **Save**.
3. Catat domain lengkapnya: `crowdcast-iup2.indonesiacentral.cloudapp.azure.com`. Di bawah ini disebut `<domain>`.
4. Di menu yang sama, pastikan **Assignment** bernilai **Static** agar IP tidak berubah saat VM dimatikan dan dinyalakan lagi.

## 4. Masuk ke VM lewat SSH

Di laptop (PowerShell):

```powershell
ssh -i "$HOME\.ssh\crowdcast-vm_key" azureuser@<domain>
```

Jika muncul `UNPROTECTED PRIVATE KEY FILE`, rapikan izin file lalu ulangi:

```powershell
icacls "$HOME\.ssh\crowdcast-vm_key" /inheritance:r /grant:r "$($env:USERNAME):R"
```

Perintah `sh` di langkah 5 sampai 8 dijalankan **di VM** (prompt `azureuser@reguler-kelompok-<nomor>`).

## 5. Pasang Docker dan swap

```sh
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
exit
```

Swap 2 GB wajib di RAM 4 GiB supaya build dashboard tidak berhenti dengan `Killed`. SSH masuk lagi agar grup `docker` aktif, lalu cek dengan `docker compose version`.

## 6. Ambil kode dan isi konfigurasi

```sh
git clone https://github.com/rsyarsya/CrowdCast.git
cd CrowdCast/deploy
cp .env.example .env
for i in 1 2 3; do python3 -c "import secrets; print(secrets.token_hex(32))"; done
nano .env
```

Isi `.env` (simpan di nano dengan `Ctrl+O`, `Enter`, keluar dengan `Ctrl+X`):

| Variabel | Nilai |
|---|---|
| `SITE_DOMAIN` | `<domain>` dari langkah 3, tanpa `https://` |
| `POSTGRES_PASSWORD`, `SECRET_KEY`, `WORKER_API_KEY` | Tiga string acak dari perintah `secrets` di atas, masing-masing berbeda |
| `DEFAULT_CAMERA_ID` | `CAM-02` |
| `FIRST_SUPERUSER_EMAIL`, `FIRST_SUPERUSER_PASSWORD` | Akun admin dashboard |
| `COMPOSE_PROFILES` | Biarkan `""` (worker tidak berjalan di VM) |

Salin `WORKER_API_KEY` ke tempat aman; nilai yang sama dipakai worker di laptop.

## 7. Jalankan dashboard, API, database, dan HTTPS

```sh
docker compose up -d --build
docker compose ps
```

Build pertama di B2ls_v2 sekitar 10 sampai 15 menit. Tunggu sampai `api` dan `frontend` berstatus `healthy`, lalu buat akun admin:

```sh
docker compose exec api python -m app.scripts.seed --admin-only
```

Buka di browser:

- `https://<domain>/health/ready` menampilkan `{"status":"ready","database":"ok"}`.
- `https://<domain>/docs` menampilkan Swagger.
- `https://<domain>/` menampilkan dashboard; login dengan akun admin.

Bila HTTPS belum aktif, lihat `docker compose logs caddy`. Penyebab umum: DNS name label belum disimpan, atau port 80/443 belum terbuka di NSG.

## 8. Daftarkan kamera dan isi riwayat

Di VM, dari `~/CrowdCast/deploy`:

```sh
docker compose cp ../backend/experiments/configs/roi/kabukicho.json api:/tmp/roi.json
docker compose exec api python -m app.scripts.register_camera --code CAM-02 \
  --name "Kabukicho" --location "Kabukicho, Shinjuku" \
  --source data/videos/kabukicho_night_2026-08-27_720p.mp4 \
  --roi /tmp/roi.json --normal 6 --ramai 14
```

`--source` adalah path video **di laptop** (relatif terhadap `backend/`), karena worker yang membacanya.

Supaya grafik riwayat dan prediksi langsung terisi saat demo, unggah riwayat satu malam dari laptop (PowerShell, dari folder `backend/`):

```powershell
scp -i "$HOME\.ssh\crowdcast-vm_key" experiments/outputs/phase3/kabukicho_minutes.csv azureuser@<domain>:
```

Lalu di VM:

```sh
docker compose cp ~/kabukicho_minutes.csv api:/tmp/minutes.csv
docker compose exec api python -m app.scripts.backfill_records --camera CAM-02 --csv /tmp/minutes.csv
```

## 9. Jalankan worker dari laptop

Di laptop, isi `backend/.env` dengan `WORKER_API_KEY` yang sama dengan VM. Lalu dari folder `backend/` (PowerShell):

```powershell
.\.venv\Scripts\python.exe -m app.worker --camera CAM-02 --api https://<domain> --stream-fps 5
```

Setiap 30 detik worker mencatat baris seperti `read 27 fps, detect 2.0/s, sent ... frames, 0 errors`. `--stream-fps 5` membatasi upload video sekitar 0,5 MB/s; naikkan ke 10 bila koneksi kuat. Bila `errors` terus naik, cek koneksi internet laptop dan `WORKER_API_KEY`.

## 10. Cek akhir

1. Buka `https://<domain>/` dari perangkat lain (misalnya HP dengan data seluler), login, pilih kamera **CAM-02**.
2. Video live tampil dengan kotak deteksi, angka orang dan status (Sepi/Normal/Ramai) berubah.
3. Grafik riwayat terisi dari CSV, dan prediksi 5/15/30 menit muncul.

## Gladi sebelum H-1

VM DTETI hanya boleh menyala mulai H-1, jadi latih seluruh langkah lebih dulu di salah satu tempat ini:

- **Azure for Students** (kredit $100 per akun, klaim dengan email `365.ugm.ac.id`): ikuti panduan ini persis, dengan ukuran dan disk yang sama, di subscription pribadi. Hapus VM setelah gladi agar kredit tidak habis.
- **Docker di laptop**: jalankan stack dengan domain `localhost` (`SITE_DOMAIN="localhost"`, buka `https://localhost`; Caddy memakai sertifikat lokal, jadi browser akan memberi peringatan).

Catat lama tiap langkah. Pada H-1 seluruh langkah 1 sampai 10 biasanya selesai dalam sekitar satu jam.

## Operasional

| Kebutuhan | Cara |
|---|---|
| Log | `docker compose logs -f api` (atau `frontend`, `caddy`) |
| Update versi | `git pull` lalu `docker compose up -d --build` |
| Backup database ke laptop | Di VM: `docker compose exec db pg_dump -U crowdcast crowdcast > ~/backup.sql`. Di laptop: `scp -i "$HOME\.ssh\crowdcast-vm_key" azureuser@<domain>:backup.sql .` |
| Setelah penilaian | Asisten mematikan VM. Data tetap ada selama VM tidak dihapus. |

## Masalah umum

| Gejala | Penyebab dan solusi |
|---|---|
| Browser menolak sertifikat atau situs tidak terbuka | Cek `docker compose logs caddy`. Pastikan DNS name label tersimpan dan port 80/443 terbuka di NSG. |
| `502 Bad Gateway` | Container belum siap atau mati. Cek `docker compose ps` dan log container itu. |
| Dashboard terbuka tapi login atau data gagal | `SITE_DOMAIN` salah. Perbaiki `.env`, lalu `docker compose up -d --build frontend api caddy` (alamat API ikut di-build ke dashboard). |
| Video tidak muncul, angka "stale" | Worker di laptop tidak berjalan atau tidak terhubung. Cek terminal worker. |
| Worker gagal dengan `401` | `WORKER_API_KEY` di laptop berbeda dengan `.env` di VM. |
| Worker gagal dengan `404` | Kamera belum terdaftar (langkah 8). |
| Build berhenti dengan `Killed` | Memori habis. Pastikan swap aktif (`free -h`), lalu build ulang. |
