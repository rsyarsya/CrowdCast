# Deployment CrowdCast

Untuk hosting proyek akhir di **Azure DTETI** (satu VM Standard_B2ls_v2, disk 32 GiB, worker dari laptop), ikuti **[azure-portal.md](azure-portal.md)**. Dokumen ini merangkum arsitektur dan versi Azure CLI untuk subscription lain yang lebih longgar (misalnya Azure for Students), termasuk menjalankan worker di VM.

Satu VM Azure menjalankan dashboard dan backend dengan Docker Compose, semuanya di satu domain:

```
                     Azure VM (Docker Compose)
Internet  HTTPS  +---------------------------------------------------+
--------------->  | Caddy (80/443, sertifikat Let's Encrypt otomatis) |
                  |   /api, /docs -> api: FastAPI (1 proses)          |
                  |                    -> db: PostgreSQL 17           |
                  |   lainnya     -> frontend: Next.js -> api         |
                  |   worker (CPU, profile "worker") -> api           |
                  +---------------------------------------------------+
```

- **frontend** memakai `frontend/Dockerfile` (Next.js standalone). Alamat publik `https://SITE_DOMAIN` di-build ke dashboard; request dari server Next.js langsung ke `http://api:8000` lewat `API_INTERNAL_URL`. Karena satu domain, browser tidak butuh CORS. `/health` milik dashboard, `/health/ready` milik API.
- **api** memakai `backend/Dockerfile` (tanpa PyTorch/OpenCV, sekitar 200 MB). Wajib **satu proses dan satu replika**: status live, frame video, dan event SSE disimpan di memori proses.
- **worker** memakai `backend/Dockerfile.worker` (PyTorch CPU + YOLO `yolo11s.pt` sudah ada di image). Worker bicara ke API lewat jaringan internal Docker, jadi tidak lewat internet dan tidak memegang kredensial database. Worker hanya dijalankan bila profile `worker` aktif.
- Worker juga tetap bisa dijalankan dari laptop ber-GPU ke API cloud (lihat bagian terakhir). Jangan jalankan dua worker untuk kamera yang sama.

## 1. Membuat VM di Azure

Ukuran yang disarankan: **Standard_D4s_v5** (4 vCPU, 16 GB) bila worker ikut berjalan di VM; **Standard_B2s** cukup bila hanya API. Ubuntu 24.04 LTS, disk 64 GB.

VM dibuat di **resource group yang diberikan dosen/admin** pada subscription praktikum. Akun kita minimal butuh peran *Contributor* pada resource group itu; bila muncul `AuthorizationFailed`, minta peran tersebut ke admin. Region VM mengikuti region resource group.

Dengan Azure CLI (atau lewat Portal dengan isian yang sama). Ganti nilai `RG` dengan nama resource group yang diberikan:

```sh
az login
az account set --subscription "<nama atau id subscription praktikum>"
RG="<resource-group-dari-dosen>"
az group show --name "$RG" --query location -o tsv     # region, misalnya southeastasia

az vm create --resource-group "$RG" --name crowdcast-vm \
  --image Ubuntu2404 --size Standard_D4s_v5 --os-disk-size-gb 64 \
  --admin-username azureuser --generate-ssh-keys \
  --public-ip-sku Standard --public-ip-address-dns-name crowdcast-api \
  --tags project=crowdcast
az vm open-port --resource-group "$RG" --name crowdcast-vm --port 80,443 --priority 900
```

Bila resource group dipakai bersama tim lain, beri nama VM dan label DNS yang unik (misalnya `crowdcast-kelompok3`). Bila ukuran VM ditolak karena kuota (`QuotaExceeded` atau `SkuNotAvailable`), cek yang tersedia dengan `az vm list-skus --location <region> --resource-type virtualMachines -o table` lalu pilih ukuran 4 vCPU lain, atau `Standard_B2s` dengan worker dari laptop.

`--public-ip-address-dns-name` memberi domain gratis `crowdcast-api.<region>.cloudapp.azure.com` yang bisa langsung dipakai sebagai `SITE_DOMAIN`. Bila memakai domain sendiri, buat DNS A record ke IP publik VM. Port 22 (SSH) sebaiknya dibatasi ke IP kampus/rumah di Network Security Group.

Pasang Docker di VM:

```sh
ssh azureuser@crowdcast-api.<region>.cloudapp.azure.com
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER && exit   # login ulang agar grup docker aktif
```

## 2. Menjalankan dashboard, API, database, dan Caddy

```sh
git clone https://github.com/rsyarsya/CrowdCast.git && cd CrowdCast/deploy
cp .env.example .env
python3 -c "import secrets; print(secrets.token_hex(32))"   # ulangi untuk tiap secret
nano .env
docker compose up -d --build
```

Isi minimal `.env`: `SITE_DOMAIN`, `POSTGRES_PASSWORD`, `SECRET_KEY`, `WORKER_API_KEY`, dan akun admin pertama. `BACKEND_CORS_ORIGINS` hanya perlu diisi bila ada dashboard lain di domain berbeda. Bila `SITE_DOMAIN` diganti, build ulang dashboard (`docker compose up -d --build frontend`). Biarkan `COMPOSE_PROFILES` kosong dulu.

Container API menjalankan `alembic upgrade head` setiap start (matikan dengan `MIGRATE_ON_START=false`). Caddy meminta sertifikat begitu DNS mengarah ke VM; lihat `docker compose logs caddy` bila HTTPS belum aktif. Buat administrator pertama:

```sh
docker compose exec api python -m app.scripts.seed --admin-only
```

Periksa `https://<SITE_DOMAIN>/health/ready`, `https://<SITE_DOMAIN>/docs`, dan dashboard di `https://<SITE_DOMAIN>/`.

## 3. Kamera, video, dan model forecast

Worker membaca file dari `deploy/data/` di VM (di-mount read-only ke `/app/data`):

```
deploy/data/
  videos/kabukicho_night_2026-08-27_720p.mp4
  models/forecast/CAM-02.json
```

Salin dari laptop (PowerShell, dari folder `backend/`):

```powershell
ssh azureuser@<SITE_DOMAIN> "mkdir -p CrowdCast/deploy/data/videos CrowdCast/deploy/data/models/forecast"
scp data/videos/kabukicho_night_2026-08-27_720p.mp4 azureuser@<SITE_DOMAIN>:CrowdCast/deploy/data/videos/
scp data/models/forecast/CAM-02.json azureuser@<SITE_DOMAIN>:CrowdCast/deploy/data/models/forecast/
```

Daftarkan kamera dengan `source` relatif terhadap `/app` (sama seperti di laptop):

```sh
docker compose cp ../backend/experiments/configs/roi/kabukicho.json api:/tmp/roi.json
docker compose exec api python -m app.scripts.register_camera --code CAM-02 \
  --name "Kabukicho" --location "Kabukicho, Shinjuku" \
  --source data/videos/kabukicho_night_2026-08-27_720p.mp4 \
  --roi /tmp/roi.json --normal 6 --ramai 14
```

Riwayat awal dari CSV (opsional, CSV ada di laptop yang menjalankan eksperimen):

```sh
docker compose cp kabukicho_minutes.csv api:/tmp/minutes.csv
docker compose exec api python -m app.scripts.backfill_records --camera CAM-02 --csv /tmp/minutes.csv
```

## 4. Mengaktifkan worker

Di `deploy/.env`:

```
COMPOSE_PROFILES="worker"
WORKER_CAMERA="CAM-02"
WORKER_ARGS="--detect-fps 1 --stream-fps 5"
```

Lalu `docker compose up -d --build` (build image worker pertama kali sekitar 5 menit). Pantau dengan `docker compose logs -f worker`: setiap 30 detik worker mencatat jumlah frame, deteksi, dan record yang terkirim. `WORKER_ARGS` meneruskan flag apa pun ke `python -m app.worker`, misalnya `--start-minute 0`, `--no-forecast`, atau `--scene-start 2026-08-27T18:00:00+09:00`.

Di VM tanpa GPU, YOLO `yolo11s` imgsz 1280 butuh sekitar 0,5 sampai 1 detik per deteksi di 4 vCPU. Worker selalu mendeteksi frame terbaru, jadi video tetap real-time walau deteksi lebih jarang. Bila CPU penuh (`docker stats`), turunkan `--stream-fps`, `--detect-fps`, atau `--imgsz 960`.

Untuk kamera kedua, salin blok service `worker` di `docker-compose.yml` dengan nama lain (misalnya `worker-cam03`) dan `--camera` yang berbeda.

## 5. Operasional

Hapus prediksi lebih dari 30 hari setiap malam lewat cron di VM (`crontab -e`):

```
30 2 * * * cd /home/azureuser/CrowdCast/deploy && docker compose exec -T api python -m app.scripts.prune --days 30
```

Log API: `docker compose logs -f api`. Setiap baris memuat `rid=<request id>` yang sama dengan header `X-Request-ID` dan field `request_id` pada error 500.

Update versi: `git pull` lalu `docker compose up -d --build`. Backup database:

```sh
docker compose exec db pg_dump -U crowdcast crowdcast > backup-$(date +%F).sql
```

Matikan VM saat tidak dipakai agar kredit Azure tidak habis: `az vm deallocate -g "$RG" -n crowdcast-vm` (nyalakan lagi dengan `az vm start`). IP dan domain `cloudapp.azure.com` tetap sama karena memakai IP Standard statis.

## Opsi B: Azure Container Apps dan Azure Database for PostgreSQL

Alternatif bila departemen memberi akses PaaS. Worker tidak ikut di sini; jalankan dari laptop.

1. **Database**: buat Azure Database for PostgreSQL Flexible Server (versi 17 atau 16), database `crowdcast`. Izinkan akses dari Container Apps. URL wajib memakai TLS:

   ```
   postgresql+asyncpg://<user>:<password>@<server>.postgres.database.azure.com:5432/crowdcast?ssl=require
   ```

2. **Image**: dari root repository, build dan simpan ke Azure Container Registry:

   ```sh
   az acr build --registry <acr> --image crowdcast-api:<versi> backend
   ```

3. **Container App**: image dari ACR, ingress eksternal ke port 8000, **min dan max replica 1**. Isi environment variable (gunakan *secrets* untuk nilai rahasia): `DATABASE_URL`, `SECRET_KEY`, `WORKER_API_KEY`, `BACKEND_CORS_ORIGINS`, `FIRST_SUPERUSER_EMAIL`, `FIRST_SUPERUSER_PASSWORD`, `FORWARDED_ALLOW_IPS=*`. HTTPS disediakan Azure, jadi Caddy tidak dipakai.
4. Buat admin pertama lewat console container: `python -m app.scripts.seed --admin-only`.

Azure App Service for Containers juga bisa dipakai dengan langkah serupa (`WEBSITES_PORT=8000`, satu instance, Always On aktif).

## Worker dari laptop ber-GPU

Alternatif bila VM tidak menjalankan worker (biarkan `COMPOSE_PROFILES` kosong). Di laptop, `backend/.env` cukup berisi `WORKER_API_KEY` yang sama dengan server:

```powershell
.\.venv\Scripts\python.exe -m app.worker --camera CAM-02 --api https://<SITE_DOMAIN>
```

Atau isi `WORKER_API_URL=https://<SITE_DOMAIN>` di `backend/.env`. Kamera harus sudah terdaftar di database cloud, dan `source` kamera menunjuk ke path video di laptop (atau pakai `--source`).

## Catatan

- Stream MJPEG mengirim sekitar `--stream-fps` frame per detik ke setiap penonton. Bila bandwidth upload terbatas, turunkan `--stream-fps` di worker.
- Event SSE mengirim heartbeat tiap 15 detik agar koneksi tidak diputus proxy. Bila platform tetap memutus koneksi panjang, frontend membuka ulang `EventSource` dengan tiket baru.
- Status live hilang saat API restart dan kembali begitu worker mengirim data lagi. Riwayat, prediksi, dan alert tersimpan di PostgreSQL.
