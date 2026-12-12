# Arsitektur Frontend (`apps/web`)

Dokumen ini menjelaskan struktur folder, penempatan file, pola modular loading, dan cara mengaktifkan fitur Tahap 2 pada frontend Next.js (`apps/web`).

---

## 1. Struktur Folder & Aturan Penempatan File (`apps/web/src/`)

| Direktori | Tanggung Jawab | Aturan |
| :--- | :--- | :--- |
| `core/` | Infrastruktur lintas fitur (`auth/`, `connection/`, `region/`, `ui/`, `pwa/`) | Bebas dari UI spesifik halaman; menyediakan Provider, API client, dan state global |
| `components/ui/` | Komponen UI atomik & reusable (`Button`, `Badge`, `Card`, `DataTable`, `Modal`, `ModuleLoader`, `YnLogo`, dll.) | Wajib diekspor melalui barrel `components/ui/index.ts`; tidak memanggil API secara langsung |
| `layouts/` | Shell aplikasi persisten (`AdminDesktopShell.tsx`, `EmployeeMobileShell.tsx`) dan konfigurasi menu (`adminNavConfig.ts`) | Memegang navigasi, header, dan `<Suspense fallback={<ModuleLoader />}>` di sekitar `<Outlet />` |
| `features/` | Modul domain spesifik (`admin-ops/`, `admin-hr/`, `mobile/`) — komponen, modal, tab panel, formatter, adapter DTO, dan exporter | Setiap fitur dikelompokkan berdasarkan domainnya agar tidak menumpuk di `views/` |
| `views/` | Halaman rute (`admin/`, `mobile/`, `LoginPage.tsx`, `RegisterPage.tsx`) | Hanya merangkai layout halaman & menghubungkan komponen `features/` *(dipindah dari `pages/` agar tidak bentrok dengan Next.js Pages Router)* |
| `server/` | Proxy BFF dan pengelolaan cookie credential | Hanya dijalankan server; tidak diimpor komponen client |
| `lib/` | Utilitas teknis murni (`cn.ts`, `supabase.ts`, dll.) | Tanpa ketergantungan state UI |

---

## 2. Modular Loading & Persistent Shells

- Seluruh halaman rute di [routes.tsx](../apps/web/src/routes.tsx) dimuat secara **lazy (`React.lazy`)**.
- `<Suspense fallback={<ModuleLoader />}>` dipasang **di dalam** [AdminDesktopShell.tsx](../apps/web/src/layouts/AdminDesktopShell.tsx) dan [EmployeeMobileShell.tsx](../apps/web/src/layouts/EmployeeMobileShell.tsx) mengelilingi `<Outlet />`.
- Hasilnya: saat berpindah antar menu, sidenav, header, dan bottom/top nav **tetap terpasang** (tidak ikut ter-unmount/reload), hanya area konten modul yang berganti.

---

## 3. Auth, Otorisasi & Fleksibilitas Tampilan

- **Sinkronisasi Identitas & Sesi (`AuthContext.tsx`):** fungsi `normalizeUserIdentity` menyamakan respons `/auth/login`, `/auth/refresh`, dan `/auth/me` dari backend (`SUPER_ADMIN` / `HRD` / `EMPLOYEE`) ke guard frontend. Sesi kedaluwarsa otomatis dibersihkan dan `RequireRole` menegakkan isolasi ketat (`/m/*` khusus `employee`, `/admin/*` khusus `ADMIN_ROLES`, `/admin/audit` khusus `super_admin`).
- **Scope Satker (`RegionFilterContext.tsx`):** `HRD` yang terikat `satker_id` terkunci pada Satker tugasnya; `SUPER_ADMIN` dan `HRD` pusat bebas memilih filter Satker global. Query `/satkers` hanya dijalankan setelah hidrasi autentikasi selesai.
- **Mode Tampilan (`LayoutPreferenceContext.tsx`):** pengguna dapat mengatur mode `Auto / Desktop / Mobile` dari header Admin maupun Karyawan (tersimpan di `localStorage`).

---

## 4. Sistem Warna & Brand (`YnLogo`)

- Token warna didefinisikan terpusat di [tailwind.config.ts](../apps/web/tailwind.config.ts) (`#0022B8` Cobalt Blue, `#F00A14` Bright Red, kanvas Admin `#F4F7FB`, kanvas Pekerja `#F9F8F6`, status `#1E7E5A` / `#B87A14` / `#D92638`).
- Komponen [YnLogo.tsx](../apps/web/src/components/ui/YnLogo.tsx) merender aset resmi `/assets/LOGO HRIS FULL.png` (untuk sidenav expanded) dan `/assets/LOGO HRIS.png` (untuk sidenav collapsed, top bar, login, dan favicon) tanpa border/kotak latar tambahan.

---

## 5. Mengaktifkan Fitur Tahap 2

Saat endpoint Tahap 2 di `hris-attendance-api` (`Leaves`, `Compensations`, `Payslips`, `Audit`) sudah aktif:
1. Ubah `disabled: true` menjadi `false` (atau hapus flag `disabled`) pada item terkait di [adminNavConfig.ts](../apps/web/src/layouts/adminNavConfig.ts) dan `MOBILE_NAV_ITEMS` di [EmployeeMobileShell.tsx](../apps/web/src/layouts/EmployeeMobileShell.tsx).
2. Ganti `<FeatureDisabled />` pada rute terkait di [routes.tsx](../apps/web/src/routes.tsx) dengan lazy import halaman fitur yang sesuai.
3. Tambahkan modul/rute yang diperlukan pada allowlist dan validasi path BFF di `src/server/apiProxy.ts`, termasuk format path file bila dipakai; verifikasi CSRF, otorisasi Go, dan ekspor biner sebelum membuka menu.


## 6. Pengamanan Credential FE–BE (2026-12-12)

Browser menggunakan `/api/v1/*` pada origin frontend. Route Handler Next.js
`app/api/v1/[...path]/route.ts` meneruskan request ke Go melalui
`src/server/apiProxy.ts`. Rewrite `/api/*` langsung ke Go telah dihapus agar
respons token tidak melewati pengamanan ini.

- Go tetap menerbitkan pasangan token sesuai OpenAPI. BFF mengambil token dari
  respons login/refresh dan menyimpannya pada cookie `HttpOnly; SameSite=Strict;
  Path=/`. Produksi menambahkan `Secure` dan prefiks `__Host-`, tanpa `Domain`.
  Access cookie berlaku sesuai `expires_in`; refresh cookie adalah session cookie,
  sementara batas absolut refresh tetap ditegakkan Go. Browser yang memulihkan sesi
  dapat memulihkan session cookie; penutupan browser bukan mekanisme pencabutan.
- Respons browser hanya berisi profil dan `expires_at`. `AuthContext` menyimpan
  identitas dalam memori, menghapus sesi localStorage lama, dan melakukan bootstrap
  lewat refresh + `/auth/me`. Pengguna sesi lama perlu login ulang.
- Seluruh mutasi diperiksa `Origin` secara tepat. Request `Sec-Fetch-Site:
  cross-site` ditolak. Produksi wajib mengatur `APP_ORIGIN` ke origin HTTPS publik
  persis, tanpa trailing slash; konfigurasi yang belum lengkap ditolak dengan 503.
  `SameSite` tidak menggantikan pemeriksaan CSRF.
  Pada development tanpa `APP_ORIGIN`, origin dibandingkan dengan protokol dan
  header `Host` request, agar bind address Next.js `0.0.0.0` tidak menolak akses
  melalui localhost atau IP LAN. `X-Forwarded-Host` tidak dipakai untuk keputusan ini.
- BFF menggunakan cookie untuk membuat `Authorization` ke Go; header Authorization,
  cookie, dan forwarded IP dari browser tidak diteruskan langsung. Respons API
  memakai `Cache-Control: no-store, private`; redirect upstream ditolak.
- Refresh, login, dan logout diserialkan lintas tab dengan Web Locks bila tersedia.
  BroadcastChannel hanya mengirim pemberitahuan tanpa token. Pada browser tanpa
  Web Locks, perlindungan antar-tab tidak dijamin; Go tetap harus menangani
  rotasi atomik dan race. `/auth/me` setelah refresh tidak memicu refresh rekursif.
- Logout mencabut refresh token melalui Go sebelum menghapus cookie. Jika access
  token kedaluwarsa, BFF melakukan refresh lalu mencabut token baru. Saat jaringan
  gagal, UI menampilkan kegagalan dan pengguna dapat mencoba logout lagi.
- Cache draft menyaring password, token, secret, dan credential secara rekursif.
  Integrasi Supabase lama tidak lagi mempersistensikan sesi. Credential E2E wajib
  diberikan lewat environment, tanpa password bawaan dalam source.

### Konfigurasi dan batas deployment

1. Browser: `NEXT_PUBLIC_API_BASE_URL=/api/v1`. Jangan menaruh JWT secret,
   database password, S3 secret, atau service-role key pada `NEXT_PUBLIC_*`.
2. Next.js server: `API_ORIGIN=http://<private-go-service>:8080` dan
   `APP_ORIGIN=https://<domain-hris>`. Contoh ada pada `apps/web/.env.example`.
   Jangan cache `/api/*` pada Nginx/CDN/Cloudflare.
3. Publikasikan hanya ingress HTTPS. Batasi akses langsung ke port Next.js dan Go,
   PostgreSQL, Redis, serta console object storage melalui jaringan privat/firewall.
   Go hanya boleh mempercayai forwarding headers dari proxy yang dikendalikan.
4. Atur `TRUSTED_CLIENT_IP_HEADER=x-real-ip` hanya jika ingress menimpa header itu
   dengan IP klien yang telah diverifikasi dan akses langsung ke Next.js diblokir.
   Jangan menyalin X-Forwarded-For dari pengguna. Tanpa konfigurasi ini, limiter Go
   melihat IP BFF bersama: batas login dapat terpakai oleh seluruh pengguna.
   Jika memakai Cloudflare, percaya CF-Connecting-IP hanya dari rentang IP Cloudflare.
5. Restart backend setelah rotasi `JWT_SECRET` lokal. Nilai baru tidak dicetak dan
   tidak ditaruh pada FE. Rotasi JWT secret membatalkan tanda tangan access token
   lama, tetapi **tidak mencabut opaque refresh token**; cabut sesi lama di backend
   bila ada dugaan kebocoran. Jangan menjalankan seed credential pengembangan di produksi.

### Pekerjaan backend agar pengamanan menyeluruh

- Validasi JWT secret minimal 32 byte acak saat startup; simpan di secret manager
  atau environment server. Verifikasi algoritma, issuer, expiry, dan audience bila
  digunakan; jangan mempercayai role/satker yang dikirim FE.
- Pertahankan refresh token opaque yang hanya di-hash di DB. Konsumsi token lama,
  pembuatan token baru, dan deteksi reuse harus atomik. Terapkan masa berlaku absolut
  serta batas idle; kegagalan respons setelah rotasi perlu kebijakan pemulihan yang
  tidak membuka replay. Web Locks FE tidak menggantikan jaminan backend ini.
- Password reset, akun dinonaktifkan/dihapus, atau perubahan hak akses harus mencabut
  refresh session. Untuk pembatalan access token segera, gunakan session/token version
  atau denylist Redis dan periksa di middleware, bukan menunggu TTL JWT habis.
- Validasi role DAN kepemilikan/scope Satker pada setiap query. Filter HRD di FE
  bukan otorisasi; model hak akses HRD lintas Satker harus diputuskan dan ditegakkan Go.
- Batasi login per IP tepercaya dan identitas akun, gunakan respons generik untuk
  kredensial salah, serta hindari log request body auth, cookie, Authorization, dan
  presigned URL. Terapkan MFA untuk akun istimewa serta reset password yang
  membutuhkan verifikasi identitas dan mencabut sesi terdahulu.
- Cookie HttpOnly mengurangi pencurian token oleh JavaScript, tetapi XSS masih dapat
  menjalankan aksi sebagai pengguna. Terapkan CSP berbasis nonce yang kompatibel
  dengan Next.js, sanitasi HTML, dan pembaruan dependency; jangan menganggap
  HttpOnly sebagai pengganti pencegahan XSS.

Referensi: [OWASP HTML5 Security](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html),
[OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).
