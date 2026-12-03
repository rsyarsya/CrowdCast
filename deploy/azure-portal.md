# Deploy CrowdCast ke Azure lewat Portal

Panduan ini men-deploy **seluruh CrowdCast** (dashboard Next.js, API FastAPI, PostgreSQL, HTTPS, dan vision worker) ke satu VM di resource group praktikum, cukup lewat Azure Portal dan SSH. Tidak perlu Azure CLI.

Hasil akhirnya satu alamat HTTPS:

| URL | Isi |
|---|---|
| `https://<domain>/` | Dashboard (login, monitoring, video live) |
| `https://<domain>/docs` | Swagger API |
| `https://<domain>/api/v1/...` | API yang dipanggil dashboard dan worker |
| `https://<domain>/health/ready` | Cek API + database |

`<domain>` adalah nama DNS gratis dari Azure, misalnya `crowdcast-ugm.indonesiacentral.cloudapp.azure.com`.

```
Browser --HTTPS--> Caddy (port 443, sertifikat Let's Encrypt otomatis)
                     |-- /api, /docs  --> api (FastAPI) --> db (PostgreSQL)
                     |-- lainnya      --> frontend (Next.js) --> api (jaringan internal)
                   worker (opsional) --> api (jaringan internal)
```

## 0. Persiapan

- Akun Azure kampus dengan akses ke subscription **DTETI-LabIT** dan resource group **Resource_Group_1-3**.
- Di laptop: repository CrowdCast, file video kamera (`backend/data/videos/...mp4`), model forecast (`backend/data/models/forecast/CAM-02.json`), dan PowerShell.
- Resource lain di resource group (misalnya `iup-kelompok-2`) milik orang lain: **jangan diubah atau dihapus**, dan jangan hapus resource group-nya.

### Pilih ukuran VM

| Ukuran | Yang berjalan di VM | Catatan |
|---|---|---|
| **Standard_D4s_v5** (4 vCPU, 16 GB) | Semua, termasuk worker | Laptop tidak perlu menyala saat demo. Biaya sekitar 4 kali B2s. |
| **Standard_B2s** (2 vCPU, 4 GB) | Dashboard, API, database, HTTPS | Worker dijalankan dari laptop ber-GPU (langkah 9B). Paling hemat. |

Risiko memakai D4s_v5:

- **Kredit subscription lab dipakai bersama.** VM yang lupa dimatikan terus memotong kredit yang juga dipakai praktikum lain. Matikan VM (langkah 11) setiap selesai demo atau pengujian.
- **Kuota dan policy.** Region Indonesia Central atau policy kampus bisa menolak ukuran ini. Pilih ukuran 4 vCPU / 16 GB lain (D4as_v5, D4s_v6), atau turun ke B2s.
- **Deteksi lebih lambat dari laptop.** Tanpa GPU, YOLO hanya sekitar 0,5 sampai 1 deteksi per detik. Video tetap real-time dan hitungan tetap memakai model yang sama, hanya sampel deteksinya lebih jarang.

Perkiraan biaya per bulan tampil di kolom *Cost/month* saat memilih ukuran. Ukuran bisa diganti kapan saja lewat menu **Size** di VM tanpa install ulang.

## 1. Buat VM

Portal: **Virtual machines** > **Create** > **Azure virtual machine**.

**Basics**

| Isian | Nilai |
|---|---|
| Subscription | `DTETI-LabIT` |
| Resource group | `Resource_Group_1-3` |
| Virtual machine name | `crowdcast-vm` |
| Region | **(Asia Pacific) Indonesia Central** |
| Availability options | No infrastructure redundancy required |
| Image | **Ubuntu Server 24.04 LTS - x64 Gen2** |
| Size | Sesuai pilihan di atas (*See all sizes*) |
| Authentication type | SSH public key |
| Username | `azureuser` |
| SSH public key source | **Generate new key pair** |
| Key pair name | `crowdcast-vm_key` |
| Public inbound ports | Allow selected ports: **SSH (22), HTTP (80), HTTPS (443)** |

**Disks**: OS disk size **64 GiB**, OS disk type **Standard SSD**.

**Networking**: virtual network boleh `vnet-indonesiacentral-1` yang sudah ada. Public IP *(new)*. NIC network security group *Basic* dengan port 22, 80, 443. Centang **Delete public IP and NIC when VM is deleted**.

**Management**: biarkan *Auto-shutdown* mati (kalau aktif, dashboard ikut mati di jam itu).

Klik **Review + create** > **Create**. Muncul jendela *Generate new key pair*: klik **Download private key and create resource** dan simpan file ke `C:\Users\<user>\.ssh\crowdcast-vm_key.pem`. **Kunci hanya bisa diunduh sekali** dan tidak boleh dibagikan.

Jika muncul error:

| Error | Artinya | Tindakan |
|---|---|---|
| `AuthorizationFailed` | Akun belum punya hak membuat resource | Minta peran *Contributor* pada resource group ke dosen/admin |
| `RequestDisallowedByPolicy` | Ukuran, region, atau resource dilarang policy | Ganti ukuran atau region sesuai pesan error |
| `QuotaExceeded`, `SkuNotAvailable` | Kuota vCPU habis atau ukuran tidak tersedia | Pilih ukuran lain atau B2s |

## 2. Beri nama domain

1. Setelah deployment selesai, klik **Go to resource**. Di Overview, klik link **Public IP address**.
2. Menu **Configuration**: isi **DNS name label** dengan nama unik huruf kecil, misalnya `crowdcast-ugm`, lalu **Save**.
3. Catat domain lengkap yang muncul: `crowdcast-ugm.indonesiacentral.cloudapp.azure.com`. Di bawah ini disebut `<domain>`.
4. Di menu yang sama, pastikan **Assignment** bernilai **Static** agar IP tidak berubah saat VM dimatikan.

## 3. Masuk ke VM lewat SSH

Di laptop (PowerShell):

```powershell
ssh -i "$HOME\.ssh\crowdcast-vm_key.pem" azureuser@<domain>
```

Jika muncul `UNPROTECTED PRIVATE KEY FILE`, rapikan izin file lalu ulangi:

```powershell
icacls "$HOME\.ssh\crowdcast-vm_key.pem" /inheritance:r /grant:r "$($env:USERNAME):R"
```

Semua perintah `sh` di langkah 4 sampai 8 dijalankan **di VM** (prompt `azureuser@crowdcast-vm`).

## 4. Pasang Docker

```sh
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
exit
```

SSH masuk lagi agar grup `docker` aktif, lalu cek dengan `docker compose version`.

Khusus **B2s** (RAM 4 GB), tambahkan swap 2 GB supaya build dashboard tidak kehabisan memori:

```sh
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## 5. Ambil kode dan isi konfigurasi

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
| `SITE_DOMAIN` | `<domain>` dari langkah 2, tanpa `https://` |
| `POSTGRES_PASSWORD`, `SECRET_KEY`, `WORKER_API_KEY` | Tiga string acak dari perintah `secrets` di atas, masing-masing berbeda |
| `DEFAULT_CAMERA_ID` | Kamera yang dibuka dashboard pertama kali, `CAM-02` |
| `FIRST_SUPERUSER_EMAIL`, `FIRST_SUPERUSER_PASSWORD` | Akun admin dashboard |
| `COMPOSE_PROFILES` | Biarkan `""` dulu; worker dinyalakan di langkah 9 |

Simpan `WORKER_API_KEY` juga di tempat aman; dipakai lagi bila worker dijalankan dari laptop.

## 6. Jalankan dashboard, API, database, dan HTTPS

```sh
docker compose up -d --build
docker compose ps
```

Build pertama sekitar 5 sampai 10 menit. Tunggu sampai `api` dan `frontend` berstatus `healthy`. Lalu buat akun admin:

```sh
docker compose exec api python -m app.scripts.seed --admin-only
```

Buka di browser:

- `https://<domain>/health/ready` harus menampilkan `{"status":"ready"...}`.
- `https://<domain>/docs` menampilkan Swagger.
- `https://<domain>/` menampilkan dashboard; login dengan akun admin.

Bila HTTPS belum aktif, lihat `docker compose logs caddy`. Penyebab umum: DNS name label belum disimpan, atau port 80/443 belum terbuka di NSG.

## 7. Upload video dan model forecast

Di VM, siapkan folder:

```sh
mkdir -p ~/CrowdCast/deploy/data/videos ~/CrowdCast/deploy/data/models/forecast
```

Di laptop (PowerShell, dari folder `backend/` repository):

```powershell
scp -i "$HOME\.ssh\crowdcast-vm_key.pem" data/videos/kabukicho_night_2026-08-27_720p.mp4 azureuser@<domain>:CrowdCast/deploy/data/videos/
scp -i "$HOME\.ssh\crowdcast-vm_key.pem" data/models/forecast/CAM-02.json azureuser@<domain>:CrowdCast/deploy/data/models/forecast/
```

Video sekitar 4 GB; lama upload bergantung pada koneksi. Bila worker berjalan dari laptop (langkah 9B), langkah ini boleh dilewati.

## 8. Daftarkan kamera

Di VM, dari `~/CrowdCast/deploy`:

```sh
docker compose cp ../backend/experiments/configs/roi/kabukicho.json api:/tmp/roi.json
docker compose exec api python -m app.scripts.register_camera --code CAM-02 \
  --name "Kabukicho" --location "Kabukicho, Shinjuku" \
  --source data/videos/kabukicho_night_2026-08-27_720p.mp4 \
  --roi /tmp/roi.json --normal 6 --ramai 14
```

Riwayat awal dari CSV (opsional): salin CSV ke VM dengan `scp`, lalu

```sh
docker compose cp kabukicho_minutes.csv api:/tmp/minutes.csv
docker compose exec api python -m app.scripts.backfill_records --camera CAM-02 --csv /tmp/minutes.csv
```

## 9. Jalankan worker

Pilih **satu** dari dua cara. Jangan jalankan dua worker untuk kamera yang sama.

### 9A. Worker di VM (ukuran D4s_v5)

Ubah `.env` di VM:

```
COMPOSE_PROFILES="worker"
WORKER_CAMERA="CAM-02"
WORKER_ARGS="--detect-fps 1 --stream-fps 5"
```

Lalu:

```sh
docker compose up -d --build
docker compose logs -f worker
```

Setiap 30 detik worker mencatat baris seperti `read 27 fps, detect 0.6/s, sent ... frames, 0 errors`. Bila CPU penuh (`docker stats`), turunkan `--stream-fps` atau tambahkan `--imgsz 960` di `WORKER_ARGS`.

### 9B. Worker dari laptop ber-GPU (ukuran B2s)

Di laptop, isi `backend/.env` dengan `WORKER_API_KEY` yang sama dengan VM, lalu dari folder `backend/`:

```powershell
.\.venv\Scripts\python.exe -m app.worker --camera CAM-02 --api https://<domain>
```

Worker memakai video di `backend/data/videos/` laptop sesuai `source` kamera, dan model forecast di `backend/data/models/forecast/`.

## 10. Cek akhir

1. Buka `https://<domain>/`, login, pilih kamera **CAM-02**.
2. Video live tampil dengan kotak deteksi, angka orang dan status (Sepi/Normal/Ramai) berubah.
3. Setelah sekitar 30 menit worker berjalan, prediksi 5/15/30 menit muncul.

## 11. Operasional dan menghemat kredit

| Kebutuhan | Cara |
|---|---|
| Matikan VM setelah demo | Portal > VM > **Stop**. Biaya compute berhenti; disk dan IP statis tetap tertagih kecil. |
| Nyalakan lagi | Portal > VM > **Start**. Semua container menyala otomatis; domain tetap sama. |
| Log | `docker compose logs -f api` (atau `frontend`, `worker`, `caddy`) |
| Update versi | `git pull` lalu `docker compose up -d --build` |
| Backup database | `docker compose exec db pg_dump -U crowdcast crowdcast > backup-$(date +%F).sql` |
| Hapus prediksi lama tiap malam | `crontab -e`, tambahkan `30 2 * * * cd /home/azureuser/CrowdCast/deploy && docker compose exec -T api python -m app.scripts.prune --days 30` |
| Selesai proyek | Portal > VM > **Delete**, centang OS disk, public IP, dan network interface. Jangan hapus resource group. |

## Masalah umum

| Gejala | Penyebab dan solusi |
|---|---|
| Browser menolak sertifikat atau situs tidak terbuka | Cek `docker compose logs caddy`. Pastikan DNS name label tersimpan dan port 80/443 terbuka di NSG. |
| `502 Bad Gateway` | Container belum siap atau mati. Cek `docker compose ps` dan log container itu. |
| Dashboard terbuka tapi login atau data gagal | `SITE_DOMAIN` salah. Perbaiki `.env`, lalu `docker compose up -d --build frontend api caddy` (alamat API ikut di-build ke dashboard). |
| Video tidak muncul, angka "stale" | Worker tidak berjalan. Cek `docker compose logs worker` atau terminal worker di laptop. |
| Worker restart terus | Kamera belum terdaftar (langkah 8), video tidak ada di `deploy/data/videos`, atau `WORKER_API_KEY` beda dengan API. |
| Build berhenti dengan `Killed` di B2s | Memori habis. Pasang swap (langkah 4) lalu build ulang. |
