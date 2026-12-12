# Panduan Menjalankan Frontend (`apps/web`) di Device Lain

Panduan ini mencakup cara menjalankan aplikasi Frontend HRIS Absensi pada **komputer/laptop baru** maupun mengaksesnya dari **HP / perangkat lain** dalam jaringan Wi-Fi yang sama.

---

## 1. Install & Jalankan di Komputer / Laptop Baru

### Prasyarat
- **Node.js `>= 20.10`**
- **pnpm `11.x`** (`corepack enable` lalu `corepack prepare pnpm@11.6.0 --activate`, atau `npm i -g pnpm`)

### Langkah-langkah
1. **Clone repository & install dependensi:**
   ```sh
   git clone https://github.com/Fahril33/HRIS.git
   cd HRIS
   pnpm install
   ```

2. **Build package shared (`@hris/shared`):**
   ```sh
   pnpm build:shared
   ```

3. **Siapkan environment (`apps/web/.env`):**
   ```sh
   cp apps/web/.env.example apps/web/.env
   ```
   Pastikan isi minimalnya mengarah ke server backend (`hris-attendance-api`):
   ```env
   NEXT_PUBLIC_API_BASE_URL=/api/v1
   NEXT_PUBLIC_APP_NAME=HRIS Absensi
   NEXT_PUBLIC_DEFAULT_LOCALE=id-ID
   API_ORIGIN=http://localhost:8080
   ```
   *(Jika backend Go berjalan di komputer/server lain, ubah `API_ORIGIN` menjadi `http://<IP_SERVER_BE>:8080`.)*

4. **Jalankan Frontend:**
   - **Mode Development:**
     ```sh
     pnpm dev:web
     ```
   Buka `http://localhost:3000` untuk development. Biarkan `APP_ORIGIN` tidak diatur
   saat berganti antara localhost dan IP LAN; jika diatur, nilainya harus sama
   persis dengan origin yang dibuka browser. Restart FE setelah mengubah `.env`.

   - **Mode Production (memerlukan ingress HTTPS):**
     Atur environment server Next.js berikut sebelum menjalankan produksi:
     ```env
     APP_ORIGIN=https://hris.example.com
     API_ORIGIN=http://localhost:8080
     NEXT_PUBLIC_API_BASE_URL=/api/v1
     ```
     Ganti domain sesuai alamat publik. Setelah build/start, buka domain HTTPS
     melalui reverse proxy ke port 3000. Produksi HTTP langsung di localhost
     bukan konfigurasi login yang didukung karena cookie wajib `Secure`.

     ```sh
     pnpm --filter @hris/web build
     pnpm --filter @hris/web start
     ```
   Jika Turbopack terhalang sandbox saat membuat proses/port internal, gunakan:
   ```sh
   pnpm --filter @hris/web exec next build --webpack
   ```

---

## 2. Akses dari HP / Device Lain di Wi-Fi yang Sama

`apps/web` menjalankan `next dev --hostname 0.0.0.0`, sehingga otomatis bisa diakses dari jaringan lokal dan seluruh request `/api/v1/*` diteruskan oleh Route Handler BFF Next.js ke `API_ORIGIN` pada komputer host. Token disimpan
pada cookie HttpOnly di origin FE; HP tidak perlu mengakses port 8080 secara langsung.

1. Pastikan komputer host dan HP terhubung ke **Wi-Fi yang sama**.
2. Cek IP lokal komputer host (macOS):
   ```sh
   ipconfig getifaddr en0
   ```
   *(Contoh hasil: `192.168.1.15`)*
3. Buka di browser HP:
   ```text
   http://192.168.1.15:3000
   ```

> **Catatan Kamera Selfie & GPS di Browser HP:**  
> Browser mobile modern memblokir akses **Kamera** dan **GPS** pada alamat `http://` selain `localhost`. Untuk menguji halaman `/m/absen` langsung dari HP, gunakan salah satu opsi berikut:
> - **Opsi A (Direkomendasikan — HTTPS Tunnel):** jalankan `ngrok http 3000` atau `cloudflared tunnel --url http://localhost:3000` di komputer host, lalu buka URL `https://...` tersebut di HP.
> - **Opsi B (Chrome Android Lokal):** buka `chrome://flags/#unsafely-treat-insecure-origin-as-secure`, masukkan `http://192.168.1.15:3000`, ubah menjadi **Enabled**, lalu relaunch Chrome.


## 3. Menjalankan Backend Lokal Tanpa `make`

Pastikan Docker Desktop/OrbStack aktif dan Go yang kompatibel dengan `go.mod`
tersedia. `.env` backend harus sudah dikonfigurasi; jangan menimpanya jika sudah ada.
Dari root HRIS:

```sh
cd hris-attendance-api
set -a
source .env
set +a
docker compose up -d
docker compose ps
```

Setelah PostgreSQL, Redis, dan storage berstatus healthy, jalankan migrasi yang
belum diterapkan (pesan `no change` berarti migrasi sudah lengkap):

```sh
docker compose run --rm migrate -path=/migrations -database="$MIGRATE_DATABASE_URL" up
CGO_ENABLED=0 GOTOOLCHAIN=local go run ./cmd/api
```

Periksa di terminal lain: `curl http://localhost:8080/api/v1/healthz`.
Perintah ini tidak memakai `make`; `CGO_ENABLED=0` menghindari kebutuhan compiler C
untuk API ini. Untuk restart, tekan Ctrl+C, muat ulang `.env`, lalu jalankan Go lagi.

## 4. Troubleshooting Auth dan Deployment

| Kondisi | Makna / tindakan |
|---|---|
| `401` pada `/auth/refresh` saat belum login | Bootstrap tidak menemukan sesi cookie yang valid; login untuk membuat sesi baru. |
| `403` dengan pesan asal permintaan tidak diizinkan | BFF menolak Origin. Periksa scheme, hostname, port, APP_ORIGIN, dan restart FE. Development mendukung localhost/IP LAN walau Next bind ke 0.0.0.0. |
| `403 ACCOUNT_PENDING_APPROVAL` / `ACCOUNT_INACTIVE` | Penolakan akun dari Go; periksa persetujuan atau status akun. |
| `503` konfigurasi keamanan belum lengkap | Produksi belum memiliki APP_ORIGIN HTTPS yang benar. |
| `401`/`403` berulang setelah login | Masih ada masalah; periksa body respons, cookie, origin yang digunakan, dan log server. |
| `502 UPSTREAM_UNAVAILABLE` | Next.js tidak dapat memproses respons Go; cek API_ORIGIN dan apakah BE hidup. |

Jangan berpindah antara localhost, 127.0.0.1, IP LAN, dan domain tunnel dalam satu
pengujian sesi: cookie terikat hostname. Login lagi pada alamat yang baru.
Untuk tunnel yang mengubah Host, atur APP_ORIGIN ke origin HTTPS tunnel persis.
Jangan menerapkan bypass CSRF atau menyalin token ke localStorage.

Pada produksi, blokir akses langsung ke Next.js/Go selain melalui ingress;
nonaktifkan cache CDN untuk `/api/*`. Atur TRUSTED_CLIENT_IP_HEADER hanya jika
proxy menimpa header IP klien yang tepercaya. Rincian dan batas pengamanan:
[Arsitektur Frontend bagian 6](FRONTEND_ARCHITECTURE.md#6-pengamanan-credential-febe-2026-12-12).
