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
   - **Mode Production (opsional):**
     ```sh
     pnpm --filter @hris/web build
     pnpm --filter @hris/web start
     ```
   Buka `http://localhost:3000`.

---

## 2. Akses dari HP / Device Lain di Wi-Fi yang Sama

`apps/web` menjalankan `next dev --hostname 0.0.0.0`, sehingga otomatis bisa diakses dari jaringan lokal dan seluruh request `/api/v1/*` diteruskan oleh Next.js proxy ke `API_ORIGIN` pada komputer host.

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
