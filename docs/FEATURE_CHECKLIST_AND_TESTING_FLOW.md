# Checklist Fitur & Panduan Testing Flow (`hris-attendance-api` + `apps/web`)

Dokumen ini merangkum seluruh fitur berdasarkan kontrak API resmi di [API-STATUS.md](../hris-attendance-api/docs/API-STATUS.md) (61 endpoint total), status kesiapan di Backend & Frontend, serta alur pengujian manual end-to-end.

---

## 1. Ringkasan Status

| Kategori | Jumlah Endpoint | Status BE | Status UI (`apps/web`) |
| :--- | :---: | :--- | :--- |
| **Tahap 1 — Fondasi Operasional** | 39 | **38 Selesai**, 1 Belum (`POST /employees/import`) | Aktif (tombol Bulk Import di-disable) |
| **Tahap 2 — Cuti/Sakit, Kompensasi BPJS & Payslips** | 22 | **0 Selesai** (22 Belum) | Menu ditampilkan dalam status **Disabled (`Segera`)** |
| **Di Luar Scope** | — | Kategori `PERMIT`, Payment Gateway, Offline-first sync | Tidak digunakan / dinonaktifkan |

---

## 2. Checklist Fitur per Modul

### A. Modul Aktif (Sudah Tersedia di API — Siap Diuji)

#### 1. Health & Koneksi
- [x] `GET /api/v1/healthz` — Cek status `postgres`, `redis`, dan `storage` (`200 ok` / `503 degraded`).
- [x] **UI:** Indikator koneksi ditampilkan pada **border/ring avatar bulat** (Hijau = Online, Amber = Lambat, Merah = Offline).

#### 2. Autentikasi & Registrasi Terkontrol
- [x] `GET /api/v1/auth/registration-options` — Cek status jendela registrasi + daftar Satker & Jabatan aktif *(Publik)*.
- [x] `POST /api/v1/auth/register` — Pendaftaran mandiri karyawan; status awal `PENDING_APPROVAL` *(Publik)*.
- [x] `POST /api/v1/auth/login` — Login email + password; tolak `PENDING_APPROVAL` / `INACTIVE` (`403`).
- [x] `POST /api/v1/auth/refresh` — Rotasi refresh token + deteksi token reuse.
- [x] `POST /api/v1/auth/logout` — Revoke refresh token aktif.
- [x] `GET /api/v1/auth/me` — Sinkronisasi profil, role (`SUPER_ADMIN`, `HRD`, `EMPLOYEE`), dan Satker.
- [x] **UI:** Halaman `/login` (email), `/register`, serta menu akun di bagian bawah sidebar Admin.
- [x] **BFF:** Kedua token dalam cookie HttpOnly, Secure pada produksi; JSON browser tanpa token; identitas hanya dalam memori.
- [x] **CSRF dan proxy:** Pemeriksaan Origin, no-store, header credential browser tidak diteruskan, dukungan Host localhost/IP LAN pada development.
- [x] **Logout:** Percobaan pencabutan di Go; kegagalan jaringan ditampilkan agar logout dapat dicoba ulang.
- [x] **Draft:** Password/token/secret disaring rekursif; Supabase legacy tidak mempersistensikan sesi.
- [ ] **Deployment:** APP_ORIGIN HTTPS, ingress privat, client IP tepercaya, dan aturan CDN tanpa cache `/api/*` diverifikasi di lingkungan tujuan.
- [ ] **Backend lanjutan:** Rotasi refresh atomik, pencabutan segera saat perubahan hak akses/password, dan scope Satker diverifikasi terpisah.

#### 3. Pengaturan Registrasi (`SUPER_ADMIN`, `HRD`)
- [x] `GET /api/v1/settings/registration` — Baca status `is_open`, `ends_at`, `require_hrd_approval`.
- [x] `PUT /api/v1/settings/registration` — Buka/tutup pendaftaran mandiri beserta batas waktu.
- [x] **UI:** Tab **Verifikasi & Registrasi** pada halaman `/admin/karyawan`.

#### 4. Master Satker (`satkers`)
- [x] `GET /api/v1/satkers` & `GET /api/v1/satkers/{id}` — Daftar & detail Satker (EMPLOYEE hanya melihat Satker miliknya).
- [x] `POST /api/v1/satkers`, `PUT /api/v1/satkers/{id}`, `DELETE /api/v1/satkers/{id}` — Kelola Satker, titik geofence, timezone, dan JSONB `config` (`SUPER_ADMIN`).
- [x] **UI:** Halaman `/admin/wilayah` (tab Geofencing + peta interaktif) dan filter Satker di topbar.

#### 5. Master Jabatan (`positions`)
- [x] `GET /api/v1/positions` — Daftar master jabatan (`Pengawas`, `Security`, `Driver`, `Pramubakti`, `Tenaga Kebersihan`, `Petugas PTSP`).
- [x] `POST /api/v1/positions`, `PUT /api/v1/positions/{id}` — Tambah & ubah jabatan (`SUPER_ADMIN`, `HRD`).
- [x] **UI:** Tab **Master Jabatan** di halaman `/admin/wilayah`.

#### 6. Master Shift, Jadwal Karyawan & Hari Libur
- [x] `GET /api/v1/shifts`, `POST /api/v1/shifts`, `PUT /api/v1/shifts/{id}` — Kelola shift reguler & lintas hari (`is_cross_day`).
- [x] `GET /api/v1/holidays`, `POST /api/v1/holidays`, `DELETE /api/v1/holidays/{id}` — Kelola hari libur nasional & per Satker.
- [x] `GET /api/v1/employees/{id}/schedules`, `PUT .../weekly`, `PUT .../overrides` — Jadwal mingguan (`1..7`) & override tanggal khusus.
- [x] **UI:** Tab **Master Shift & Jadwal** di `/admin/karyawan` & tab **Kalender Hari Libur** di `/admin/wilayah`.

#### 7. Manajemen & Verifikasi Karyawan (`SUPER_ADMIN`, `HRD`)
- [x] `GET /api/v1/employees`, `GET /api/v1/employees/{id}` — Daftar & detail karyawan (filter `satker_id`, `account_status`, `search`).
- [x] `POST /api/v1/employees`, `PUT /api/v1/employees/{id}`, `DELETE /api/v1/employees/{id}` — Tambah akun aktif, edit (password tidak tertimpa jika kosong), soft delete.
- [x] `PATCH /api/v1/employees/{id}/verify` — Approve/Reject pendaftar `PENDING_APPROVAL`.
- [x] **UI:** Halaman `/admin/karyawan` (Direktori Karyawan + Verifikasi & Registrasi).

#### 8. Absensi Operasional & Rekap
- [x] `GET /api/v1/attendances/today` — Status hari ini & deteksi sesi terbuka lintas hari (tanpa cutoff jam 08:00).
- [x] `POST /api/v1/attendances/clock-in` — `multipart/form-data` (selfie ≤ 500 KB, validasi geofence Haversine, `work_mode`, hitung telat & denda server-side).
- [x] `POST /api/v1/attendances/clock-out` — Tutup sesi terbuka & cek pulang cepat (`allow_early_clock_out`).
- [x] `GET /api/v1/attendances` — Log absensi (EMPLOYEE hanya melihat miliknya).
- [x] `POST /api/v1/attendances/corrections` — Koreksi absensi oleh HRD/Super Admin (+ hitung ulang metrik server & tulis `audit_logs`).
- [x] `GET /api/v1/attendances/export` — Export `.xlsx` (`SUMMARY` matriks atau `DETAIL` log).
- [x] **UI:** `/m/absen`, `/m/riwayat`, `/m/profil`, dan `/admin/rekap`.

---

### B. Fitur Belum Tersedia di API (Saat Ini Disabled di UI)

| Modul | Endpoint di `API-STATUS.md` | Status BE | Status UI |
| :--- | :--- | :---: | :--- |
| **Bulk Import Karyawan** | `POST /employees/import` (1 endpoint Tahap 1) | `⬜ Belum` | Tombol **Bulk Import (Segera)** disabled di `/admin/karyawan` |
| **Cuti & Sakit Berjenjang** | `GET/POST/PUT /leave-types`, `/leave-requests/*`, `/letter.pdf` (12 endpoint Tahap 2) | `⬜ Belum` | Menu **ESS** (mobile) & **Pengajuan ESS** (admin) disabled (`Segera`) |
| **Kompensasi & BPJS** | `GET/PUT /employees/{id}/compensation`, `POST /compensations/import` (3 endpoint Tahap 2) | `⬜ Belum` | Menu **Potongan Bulanan** disabled (`Segera`) |
| **Slip Gaji (`Payslips`)** | `POST /payslips/generate`, `GET/PATCH /payslips`, `publish`, `pdf`, `export` (7 endpoint Tahap 2) | `⬜ Belum` | Menu **Slip** (mobile) & **Kasbon & Slip** (admin) disabled (`Segera`) |
| **Audit Log Viewer** | *(Belum diekspos sebagai endpoint `GET /audit-logs`)* | `⬜ Belum` | Menu **Audit Log** disabled (`Segera`) |
| **Rekrutmen / `/karir`** | *(Tidak termasuk kontrak API baru; diganti `/register`)* | `⛔ Non-scope` | Redirect ke `/login` & menu disabled |

---

## 3. Testing Flow End-to-End (Manual QA)

### Persiapan Lingkungan
1. Pastikan Docker Desktop/OrbStack (`hris-postgres`, `hris-redis`, `hris-storage`) berjalan dan healthy. Perintah Docker tanpa `make` tersedia di [panduan menjalankan aplikasi](PANDUAN_RUNNING_FE_DEVICE_LAIN.md#3-menjalankan-backend-lokal-tanpa-make).
2. Jalankan BE (`hris-attendance-api/`):
   ```bash
   set -a && source .env && set +a && CGO_ENABLED=0 GOTOOLCHAIN=local go run ./cmd/api
   ```
3. Jalankan FE (`HRIS/`):
   ```bash
   pnpm dev:web
   ```
4. Buka `http://localhost:3000`.

---

### Flow 1 — Login Admin & Cek UI Shell
- [ ] **Login:** Masuk dengan email dan password akun Super Admin pengujian yang telah dikonfigurasi, bukan credential produksi.
- [ ] **Sidenav & Logo:** Pastikan logo penuh **Yudha Nusantara** tampil bersih di sidenav tanpa border/kotak latar, dan item menu aktif berwarna biru solid (`#0022B8`) teks putih.
- [ ] **Topbar & Akun:** Pastikan topbar kanan hanya berisi dropdown **Satker**, menu akun ada di bawah sidebar, dan avatar bulat memiliki **border hijau** (`Online`).
- [ ] **Modular Load & Refresh:** Pindah antar menu (`Dashboard` → `Satker & Geofencing` → `Karyawan & Shift` → `Rekap Absensi`), pastikan sidebar tidak berkedip/ter-reload. Tekan `F5` untuk memastikan sesi login tetap bertahan.

---

### Flow 2 — Master Data (`Satker`, `Jabatan`, `Hari Libur`, `Shift`)
- [ ] **Buat Satker:** Buka `/admin/wilayah` → klik **Tambah Site/Satker**, isi kode, nama, koordinat peta (klik di peta), radius (`150` m), timezone (`Asia/Makassar` / `Asia/Jakarta`), lalu **Simpan**.
- [ ] **Master Jabatan:** Pindah ke tab **Master Jabatan**, pastikan 6 jabatan awal tampil, lalu uji tambah & edit 1 jabatan.
- [ ] **Hari Libur:** Pindah ke tab **Kalender Hari Libur**, tambah 1 hari libur lalu hapus kembali untuk menguji `POST` & `DELETE /holidays`.
- [ ] **Master Shift:** Buka `/admin/karyawan` → tab **Master Shift & Jadwal**, buat 1 shift pagi (mis. `08:00`–`17:00`) dan 1 shift malam lintas hari (`22:00`–`06:00`, `is_cross_day = true`).

---

### Flow 3 — Registrasi Terkontrol & Verifikasi HRD
- [ ] **Cek Window Registrasi:** Di `/admin/karyawan` → tab **Verifikasi & Registrasi**, pastikan opsi **Buka Pendaftaran Mandiri** aktif.
- [ ] **Daftar Akun Baru:** Logout (dari menu akun di bawah sidebar), klik **Daftar Akun Baru** (`/register`), isi NIK, nama, email, HP, pilih Satker & Jabatan yang baru dibuat, lalu kirim.
- [ ] **Uji Blokir Sebelum Verifikasi:** Coba login dengan akun yang baru didaftarkan → harus ditolak (`403` / menunggu verifikasi HRD).
- [ ] **Approve oleh Admin:** Login kembali sebagai Super Admin pengujian, buka tab **Verifikasi & Registrasi**, klik **Setujui** pada pendaftar baru tersebut.
- [ ] **Atur Shift Default/Jadwal:** Pada tab **Direktori Karyawan**, pastikan akun berstatus `ACTIVE` dan sudah memiliki `default_shift_id` / jadwal mingguan.

---

### Flow 4 — Mode Absen Karyawan (`Mobile / Web Inspector`)
- [ ] **Masuk ke Mode Karyawan:** Logout dari akun Admin, lalu login memakai email karyawan yang telah disetujui. Rute `/m/*` khusus EMPLOYEE.
- [ ] **Cek Shell:** Pastikan bottom navigation dan ConnectionBanner tampil; shell karyawan mobile tidak memiliki topbar header.
- [ ] **Uji Responsif:** Resize lebar browser lewat Web Inspector (`390px` mobile vs `1280px` desktop) — pastikan navigasi berpindah mulus antara bottom nav dan top nav.
- [ ] **Clock-In:** Pilih mode kerja (`WFO` / `WFH` / `Dinas Luar`), izinkan lokasi GPS & kamera selfie, ambil foto selfie, lalu tekan **Absen Masuk**.
  - *Uji negatif:* jika `WFO` di luar radius geofence Satker, pastikan muncul pesan error di luar radius.
- [ ] **Clock-Out & Riwayat:** Tekan **Absen Pulang** (atau uji setelah melewati jam pulang), lalu buka tab **Riwayat** untuk memastikan catatan hadir/telat/denda tampil.
- [ ] **Isolasi Role:** Pastikan akun karyawan ditolak dari `/admin/*` dan akun Admin ditolak dari `/m/*`.

---

### Flow 5 — Rekap, Koreksi & Export Excel (`/admin/rekap`)
- [ ] **Filter Satker:** Pilih Satker di dropdown topbar kanan, cek log absensi karyawan muncul pada `/admin/rekap`.
- [ ] **Koreksi Absensi:** Klik koreksi pada salah satu baris absensi, ubah jam masuk/pulang beserta alasan koreksi, lalu simpan (`POST /attendances/corrections`).
- [ ] **Export Excel:** Klik **Export Excel** untuk memastikan file `.xlsx` terunduh dan terbaca rapi.

---

### Flow 6 — Verifikasi Fitur Disabled
- [ ] Pastikan item menu bertanda **Segera** (`Pengajuan ESS`, `Potongan Bulanan`, `Kasbon & Slip`, `Rekrutmen`, `Audit Log` di Admin; `ESS` & `Slip` di Mobile) serta tombol **Bulk Import (Segera)** tidak dapat diklik dan tidak memunculkan error `404` di Console/Network tab browser.


### Flow 7 — Regresi Keamanan Sesi
- [ ] Tanpa sesi cookie, bootstrap `/auth/refresh` dapat menghasilkan 401 sekali; tidak ada loop request atau query Satker sebelum login.
- [ ] Login email berhasil tanpa 403 Origin; uji localhost, 127.0.0.1, dan IP LAN secara terpisah.
- [ ] Respons JSON login/refresh tidak mengandung token; localStorage lama dihapus dan tidak dibuat ulang.
- [ ] Origin asing/missing/null ditolak; jangan menghilangkan perlindungan CSRF untuk memperbaiki konfigurasi.
- [ ] F5 memulihkan identitas lewat cookie + API; akun/role palsu di localStorage tidak memberikan akses.
- [ ] Logout sukses membersihkan cookie dan identitas antar-tab; kegagalan jaringan ditampilkan sebagai gagal keluar.
- [ ] Produksi mengeluarkan cookie Secure dengan prefiks __Host- dan menolak konfigurasi APP_ORIGIN yang belum lengkap.

**Validasi otomatis 2026-12-12:** 33 test pada 4 file Vitest aktif dan typecheck FE
lulus setelah perbaikan Origin. Build `next build --webpack` lulus sebelum
perbaikan Origin; Turbopack terhalang sandbox saat membuka port internal.
Checklist manual/E2E di atas belum dinyatakan lulus oleh hasil unit test tersebut.
