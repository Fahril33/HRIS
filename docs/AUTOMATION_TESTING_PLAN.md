# Planning Automation Testing — HRIS & Multi-Satker Attendance (`@hris/web` + `hris-attendance-api`)

Dokumen ini adalah blueprint penerapan **automation testing** end-to-end dan komponen untuk proyek HRIS. Engine test membaca **path rute**, **identitas komponen**, **fungsi bisnis**, **urutan eksekusi**, dan **status akhir (HTTP + UI)** secara otomatis dan berurutan dari level **Page** hingga **Komponen Terelasi** di dalamnya.

---

## Menjalankan pengujian halaman dan menu

Dari root proyek, jalankan skenario browser yang juga digunakan CI.

```sh
pnpm --filter @hris/web exec playwright install --only-shell chromium
pnpm test:fe:e2e --project=frontend-scenarios
```

Playwright membuka aplikasi web dan menyediakan respons API di browser. Skenario ini bisa dijalankan tanpa PostgreSQL atau kredensial. Tes mencakup menu setiap peran, akses URL langsung, modul nonaktif, status shift, data kosong, validasi formulir, kegagalan layanan dan pemulihan koneksi. Saat menambah halaman, perbarui daftar menu dan ekspektasi akses di `apps/web/e2e/frontend-scenarios.spec.ts`.

Untuk menyertakan pengujian integrasi, jalankan backend, siapkan pasangan email dan password E2E untuk Super Admin, HRD dan Employee, lalu jalankan `pnpm test:fe:e2e`. Hasil pengujian tersimpan di `apps/web/playwright-report/index.html`.

## 1. Pilihan Engine & Arsitektur Testing (Best Practice)

| Lapisan | Engine / Framework | Fungsi | Lokasi |
|---|---|---|---|
| **E2E Browser Automation** | **Playwright** (`@playwright/test`) | Menjalankan alur nyata di Chromium: navigasi path, klik komponen, cek status HTTP (`/api/v1/*`), mock GPS & kamera WebRTC, verifikasi RBAC & expired session | `apps/web/e2e/` |
| **Unit & Component Test** | **Vitest** + **React Testing Library** + **happy-dom** (proxy: Node) | Menguji adapter DTO (`attendanceAdapter.ts`), formatter tanggal/identitas (`format.ts`), `cn.ts`, `AuthContext`, dan komponen UI (`Button`, `DataTable`, modal) | `apps/web/src/__tests__/` |
| **API Mocking (Offline/Edge)** | Playwright `page.route` | Simulasi edge case: `401` token expired, `403` akun pending, `500` server error, dan offline mode | `apps/web/e2e/frontend-scenarios.spec.ts` |
| **Backend Integration Test** | **Go `testing`** (`go test -race ./...`) | Menguji handler, service, RBAC, anti-IDOR, kalkulasi telat/denda, dan audit log | `hris-attendance-api/` |

---

## 2. Standar Penamaan Komponen (`data-testid` & Semantic Role)

Agar engine Playwright dapat membaca komponen secara deterministik tanpa bergantung pada class Tailwind, setiap elemen interaktif wajib memakai konvensi:

> **Format:** `<domain>-<halaman/modal>-<komponen>-<aksi/peran>`  
> **Prioritas Selector Playwright:** `getByRole()` / `getByLabel()` → `getByTestId()`

| Domain | Contoh Halaman / Modal | Konvensi `data-testid` |
|---|---|---|
| `auth` | `LoginPage`, `RegisterPage` | `auth-login-identifier-input`, `auth-login-password-input`, `auth-login-submit-btn`, `auth-register-submit-btn` |
| `shell` | `AdminDesktopShell`, `EmployeeMobileShell` | `shell-admin-satker-select`, `shell-admin-logout-btn`, `shell-mobile-nav-absen`, `shell-mobile-nav-riwayat`, `shell-mobile-nav-profil` |
| `mobile` | `AttendanceHomePage`, `AttendanceHistoryPage`, `ProfilePage` | `mobile-absen-workmode-wfo`, `mobile-absen-shift-select`, `mobile-absen-capture-btn`, `mobile-absen-confirm-btn`, `mobile-riwayat-month-prev`, `mobile-riwayat-detail-modal` |
| `admin` | `DashboardPage`, `RegionsGeofencingPage`, `EmployeesShiftsPage`, `AttendanceRecapPage` | `admin-dashboard-date-input`, `admin-dashboard-export-excel-btn`, `admin-recap-tab-daily`, `admin-recap-tab-monthly`, `admin-recap-export-pdf-btn` |
| `modal` | `SelfieInspectionModal`, `AttendanceCorrectionModal`, `EmployeeFormModal` | `modal-selfie-root`, `modal-correction-submit-btn`, `modal-employee-save-btn` |

### Wave 1–5 — Struktur Suite & Isolasi Testing per Role

Setiap role memiliki **storageState** (`e2e/.auth/employee.json`, `e2e/.auth/hrd.json`, `e2e/.auth/super-admin.json`) dan **Playwright project** masing-masing sehingga komponen dan fitur yang berbeda diuji terpisah dan independen:

| Role | Project Playwright | Lingkup Komponen & Fitur Khusus Role |
|---|---|---|
| **`EMPLOYEE`** | `e2e-employee` | `/m/absen` (`AttendanceHomePage`, `GeofenceMiniMap`, mode WFO/WFH/Dinas Luar, pilih shift jika `!is_shift_locked`, selfie WebRTC & GPS), `/m/riwayat` (`AttendanceHistoryPage`, detail modal & selfie), `/m/profil` (`ProfilePage`), blokir akses ke `/admin/*` |
| **`HRD`** (`branch_admin`) | `e2e-hrd` | Topbar Satker **terkunci** (`isRegionLocked = true`), `/admin/dashboard` (scope Satker sendiri), `/admin/wilayah` (kelola Jabatan & Hari Libur saja; **tidak** bisa buat/hapus Satker), `/admin/karyawan` (CRUD karyawan Satker sendiri, kelola Shift/Jadwal, Verifikasi Pendaftar; **tidak** bisa verifikasi/ubah akun `SUPER_ADMIN`), `/admin/rekap` (koreksi & export scope Satker sendiri), blokir `/m/*` & `/admin/audit` |
| **`SUPER_ADMIN`** | `e2e-super-admin` | Topbar Satker **bebas pilih** (`Semua Wilayah` atau Satker tertentu), `/admin/wilayah` (CRUD Satker + Geofence + `config` JSONB + Jabatan + Hari Libur), `/admin/karyawan` (lintas Satker termasuk akun `HRD`), `/admin/dashboard` & `/admin/rekap` (agregasi lintas Satker + Filter Satker), `/admin/audit` (guard `super_admin`-only), blokir `/m/*` |

---

## 3. Matriks Urutan Pengujian (Path → Komponen → Fungsi → Urutan → Status)

Engine test menjalankan skenario secara **berurutan** berdasarkan ketergantungan data:

### Wave 0 — Fondasi & Kontrak Komponen (Unit)
1. **Utilitas & Adapter:**
   - `src/lib/cn.ts` → `extendTailwindMerge` mempertahankan `text-on-primary` / `text-on-accent` bersama `text-label-md`.
   - `src/features/admin-ops/format.ts` → `getLocalTodayIso(tz)`, `getLocalMonthYear(tz)`, `formatEmployeeIdentityCode()`.
   - `src/features/admin-ops/attendanceAdapter.ts` → `normalizeAttendanceRecord()`, `toBackendAttendanceStatus()`, `toRfc3339InTimezone()`.
2. **Komponen UI (`src/components/ui/`):**
   - `Button.tsx` (varian `primary`, `dark`, `secondary`, `disabled`, `loading`), `DataTable.tsx` (pagination & empty state), `Modal.tsx` (open/close).

### Wave 1 — Autentikasi, Sesi Expired, & RBAC
- **Path:** `/login`, `/register`, `*`
- **Komponen:** `LoginPage`, `RegisterPage`, `AuthContext`, `RequireAuth`, `RequireRole`
- **Urutan & Status:**
  1. Tanam sesi legacy (termasuk role admin palsu) di `localStorage` tanpa cookie valid → buka `/admin/dashboard` → sesi lama dihapus, bootstrap refresh dapat menghasilkan `401`, redirect ke login, dan tidak ada query Satker sebelum auth siap.
  2. Login `employee` → diarahkan ke `/m/absen`; akses paksa `/admin/dashboard` → ditolak dan dikembalikan ke `/m/absen`.
  3. Login `super_admin` → diarahkan ke `/admin/dashboard`; akses paksa `/m/absen` → ditolak dan dikembalikan ke `/admin/dashboard`.
  4. Login `branch_admin` (`HRD`) → filter Satker terkunci bila memiliki penempatan; akses `/admin/audit` → ditolak ke `/admin/dashboard`. Penegakan scope BE perlu pengujian API tersendiri.
  5. Login/refresh tidak mengekspos token dalam JSON; cookie HttpOnly menjadi satu-satunya credential browser. Uji Secure/__Host- pada produksi dan APP_ORIGIN HTTPS wajib.
  6. Uji Origin asing, kosong, null, port berbeda, dan X-Forwarded-Host palsu ditolak. Saat Next bind 0.0.0.0, Host localhost/127.0.0.1/IP LAN yang sesuai diterima pada development.
  7. Uji refresh serentak dideduplikasi dan `/me` 401 tidak memicu refresh rekursif; token refresh hanya diambil BFF dari cookie, bukan body browser.
  8. Uji logout saat access kedaluwarsa, cookie dibersihkan setelah pencabutan, dan gangguan upstream tidak menyamar sebagai logout sukses.
  9. Uji credential bersarang tidak tersimpan pada draft dan credential cache lama dibersihkan saat dibaca; ekspor biner tetap diteruskan tanpa cookie dari upstream.

### Wave 2 — Portal Karyawan (`/m/*`)
1. **`/m/absen` (`AttendanceHomePage` → `GeofenceMiniMap`):**
   - Mock GPS (`page.context().setGeolocation(...)`) & WebRTC (`--use-fake-ui-for-media-stream`, `--use-fake-device-for-media-stream`).
   - Cek `GET /api/v1/attendances/today` (`200`), tampil jam server, Satker, jarak GPS, dan shift.
   - Uji **dalam radius** → klik `mobile-absen-capture-btn` → preview modal → `mobile-absen-confirm-btn` → `POST /attendances/clock-in` (`201`/`200`).
   - Uji **di luar radius** dengan mode `WFO` → tombol terkunci; ubah ke `BUSINESS_TRIP` → tombol aktif.
2. **`/m/riwayat` (`AttendanceHistoryPage` → `SignedStorageImage` → Detail Modal):**
   - Cek `GET /api/v1/attendances?start_date=...&end_date=...` (`200`), ringkasan Hadir/Terlambat/Denda, pindah bulan, klik baris → modal detail menampilkan shift, denda, dan selfie tanpa `404`.
3. **`/m/profil` (`ProfilePage`):**
   - Cek `GET /api/v1/auth/me` (`200`), tampil `NIK/Kode`, Jabatan, Satker, Zona Waktu, Shift Default, Tanggal Bergabung, Status Akun.

### Wave 3 — Admin Master Data (`/admin/wilayah`, `/admin/karyawan`)
1. **`/admin/wilayah` (`RegionsGeofencingPage` → `GeofenceMap`, `PositionsTabPanel`, `HolidayTab`):**
   - CRUD Satker (`POST`/`PUT /satkers`), validasi radius & timezone, cek tab Master Jabatan (`/positions`) & Hari Libur (`/holidays`).
2. **`/admin/karyawan` (`EmployeesShiftsPage` → `EmployeeFormModal`, `ShiftsTabPanel`, `RegistrationVerifyTabPanel`):**
   - Tab Karyawan: tambah/edit karyawan (`POST`/`PUT /employees`), pastikan `NIK/Kode`, Jabatan, Satker tampil; label `HRD` tampil sebagai `Admin Wilayah`.
   - Tab Kelola Shift: buat shift reguler & lintas hari (`POST /shifts`), penetapan default/mingguan/override (`specific_date` sesuai tanggal lokal).
   - Tab Verifikasi: cek kontrol jendela registrasi (`/settings/registration`) & approve/reject (`PATCH /employees/{id}/verify`).

### Wave 4 — Admin Operasional (`/admin/dashboard`, `/admin/rekap`)
1. **`/admin/dashboard` (`DashboardPage` → `StatCard`, `SelfieInspectionModal`):**
   - Cek 5 KPI (hanya `role = EMPLOYEE`), datepicker default sesuai `activeTimezone`, Live Attendance Feed menampilkan Nama + `NIK/Kode` + Jabatan + Satker + Shift + Selfie, tombol `Lihat` membuka `SelfieInspectionModal`, dan tombol Export Excel/PDF memicu download.
2. **`/admin/rekap` (`AttendanceRecapPage` → `DataTable`, `SelfieInspectionModal`, `AttendanceCorrectionModal`, `exporters.ts`):**
   - **Tab Log Harian:** filter tanggal/Satker/status (uppercase ke BE), verifikasi NIK/Kode tampil, klik **Selfie**, klik **Koreksi** → submit `POST /attendances/corrections` (`200`), data terbarui.
   - **Tab Matriks Bulanan:** verifikasi tidak ada `SUPER_ADMIN`/`HRD` di baris matriks, cek counter Hadir/Telat/Izin/Alpha/Denda/Kehadiran %, klik sel tanggal → buka `AttendanceCorrectionModal`, serta uji **Export Excel** & **Export PDF**.

### Wave 5 — Guard Fitur Belum Aktif (`FeatureDisabled`)
- Kunjungi `/m/ess`, `/m/slip`, `/admin/ess`, `/admin/potongan`, `/admin/kasbon-slip`, `/admin/audit` → pastikan tampil card informasi `FeatureDisabled` tanpa error runtime atau request `404` ke endpoint Tahap 2.

---

## 4. Tahapan Implementasi

| Tahap | Fokus Pekerjaan | Output |
|---|---|---|
| **Tahap 1** | Pasang Vitest + RTL & konfigurasikan script test di `apps/web/package.json` | Unit test berjalan di `src/__tests__/` |
| **Tahap 2** | Tambahkan `data-testid` konsisten pada seluruh `views/` dan modal `features/` | Selector stabil untuk seluruh page & komponen |
| **Tahap 3** | Setup Playwright (`playwright.config.ts`, `auth.setup.ts` untuk `super_admin`, `hrd`, `employee`, dan helper mock GPS/Kamera) | Autentikasi & browser fixture siap pakai |
| **Tahap 4** | Tulis E2E spec berurutan (`01-auth-rbac.spec.ts` → `02-employee.spec.ts` → `03-hrd.spec.ts` → `04-super-admin.spec.ts`) | Seluruh alur terotomasi penuh |
| **Tahap 5** | Integrasikan ke CI script (`pnpm test:ci`) | Quality gate otomatis sebelum merge/push |

---

## 5. Penerapan Terminal Command

### A. Persiapan

Dependency test sudah dideklarasikan dalam `apps/web/package.json`. Dari root
repository jalankan `pnpm install`, `pnpm build:shared`, dan bila akan menjalankan
E2E: `pnpm --filter @hris/web exec playwright install chromium`.

Untuk E2E live, FE dan Go beserta dependensinya harus hidup. Tetapkan
`E2E_SUPER_ADMIN_EMAIL`/`E2E_SUPER_ADMIN_PASSWORD`, `E2E_HRD_EMAIL`/
`E2E_HRD_PASSWORD`, dan `E2E_EMPLOYEE_EMAIL`/`E2E_EMPLOYEE_PASSWORD` di environment
terminal pengujian. Tidak ada credential Super Admin bawaan dalam setup.
Role tanpa credential tidak diautentikasi oleh setup; file state kosong bukan
bukti pengujian role lulus. `storageState` memuat cookie sesi sensitif: simpan
hanya di `e2e/.auth/` yang diabaikan Git dan jangan unggah sebagai artefak publik.

### B. Menjalankan Automation Testing

```sh
# 1. Typecheck seluruh monorepo
pnpm typecheck

# 2. Unit & Component Tests (Vitest)
pnpm --filter @hris/web exec vitest run

# 3. Backend Go Tests (hris-attendance-api)
cd hris-attendance-api && GOTOOLCHAIN=local go test -race ./... && cd ..

# 4. E2E Automation — Seluruh suite (headless)
pnpm --filter @hris/web exec playwright test

# 5. E2E Automation — Jalankan per Role (Project terpisah)
pnpm --filter @hris/web exec playwright test --project=e2e-employee
pnpm --filter @hris/web exec playwright test --project=e2e-hrd
pnpm --filter @hris/web exec playwright test --project=e2e-super-admin

# 6. E2E Automation — Jalankan berurutan per file
pnpm --filter @hris/web exec playwright test e2e/01-auth-rbac.spec.ts
pnpm --filter @hris/web exec playwright test e2e/02-employee.spec.ts
pnpm --filter @hris/web exec playwright test e2e/03-hrd.spec.ts
pnpm --filter @hris/web exec playwright test e2e/04-super-admin.spec.ts

# 6. E2E Interactive UI Mode (debugging step-by-step & lihat trace)
pnpm --filter @hris/web exec playwright test --ui

# 7. Lihat laporan hasil test HTML (status pass/fail, screenshot, trace)
pnpm --filter @hris/web exec playwright show-report
```

### C. Rekomendasi Script di `package.json` Root
```json
{
  "scripts": {
    "test:fe:unit": "pnpm --filter @hris/web exec vitest run",
    "test:fe:e2e": "pnpm --filter @hris/web exec playwright test",
    "test:be": "cd hris-attendance-api && GOTOOLCHAIN=local go test -race ./...",
    "test:ci": "pnpm typecheck && pnpm test:fe:unit && pnpm test:be && pnpm test:fe:e2e"
  }
}
```


## 6. Cakupan dan Bukti Validasi Auth Saat Ini (2026-12-12)

| Suite aktif | Cakupan |
|---|---|
| `wave0-core.test.tsx` | Formatter, adapter absensi, class UI, tombol |
| `wave1-auth-components.test.tsx` | Komponen, guard role, penghapusan sesi legacy/palsu, cookie login, logout, deduplikasi dan pencegahan refresh rekursif |
| `auth-proxy.test.ts` (Node) | Cookie HttpOnly, token di luar JSON, Origin/Host dev, produksi HTTPS, header, trusted IP, rotasi, logout, error upstream, ekspor biner |
| `credential-drafts.test.ts` | Penyaringan credential rekursif dan pembersihan draft lama |

**Hasil terakhir:** `pnpm --filter @hris/web test` → 4 file / 33 test lulus;
`pnpm --filter @hris/web typecheck` lulus setelah perbaikan Origin development.
Build Webpack lulus sebelum perbaikan Origin; build Turbopack gagal karena
sandbox melarang port internal, bukan hasil validasi produksi live.

`vitest.config.ts` mengecualikan suite legacy `pages-render.test.tsx`,
`connection-api.test.ts`, dan `features-utils.test.ts`; angka di atas tidak
mencakup suite tersebut. E2E live dan pengujian Go tidak dijalankan untuk perubahan
FE ini. CI yang tersedia menjalankan typecheck, unit FE, dan test Go; E2E belum
menjadi job CI. Jangan menyamakan blueprint seluruh wave dengan bukti kelulusan.
