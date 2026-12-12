# Planning Automation Testing — HRIS & Multi-Satker Attendance (`@hris/web` + `hris-attendance-api`)

Dokumen ini adalah blueprint penerapan **automation testing** end-to-end dan komponen untuk proyek HRIS. Engine test membaca **path rute**, **identitas komponen**, **fungsi bisnis**, **urutan eksekusi**, dan **status akhir (HTTP + UI)** secara otomatis dan berurutan dari level **Page** hingga **Komponen Terelasi** di dalamnya.

---

## 1. Pilihan Engine & Arsitektur Testing (Best Practice)

| Lapisan | Engine / Framework | Fungsi | Lokasi |
|---|---|---|---|
| **E2E Browser Automation** | **Playwright** (`@playwright/test`) | Menjalankan alur nyata di Chromium: navigasi path, klik komponen, cek status HTTP (`/api/v1/*`), mock GPS & kamera WebRTC, verifikasi RBAC & expired session | `apps/web/e2e/` |
| **Unit & Component Test** | **Vitest** + **React Testing Library** + **jsdom** | Menguji adapter DTO (`attendanceAdapter.ts`), formatter tanggal/identitas (`format.ts`), `cn.ts`, `AuthContext`, dan komponen UI (`Button`, `DataTable`, modal) | `apps/web/src/__tests__/` |
| **API Mocking (Offline/Edge)** | **MSW** (`msw`) / Playwright `page.route` | Simulasi edge case: `401` token expired, `403` akun pending, `500` server error, dan offline mode | `apps/web/e2e/fixtures/` |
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

Setiap role memiliki **storageState** (`auth/employee.json`, `auth/hrd.json`, `auth/super-admin.json`) dan **Playwright project** masing-masing sehingga komponen dan fitur yang berbeda diuji terpisah dan independen:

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
  1. Seed token expired di `localStorage` → buka `/admin/dashboard` → verifikasi redirect otomatis ke `/login` & tidak ada `401` ke `/satkers`.
  2. Login `employee` → diarahkan ke `/m/absen`; akses paksa `/admin/dashboard` → ditolak dan dikembalikan ke `/m/absen`.
  3. Login `super_admin` → diarahkan ke `/admin/dashboard`; akses paksa `/m/absen` → ditolak dan dikembalikan ke `/admin/dashboard`.
  4. Login `branch_admin` (`HRD`) → `satker_id` terkunci; akses `/admin/audit` → ditolak ke `/admin/dashboard`.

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
| **Tahap 4** | Tulis E2E spec berurutan (`01-auth-rbac.spec.ts` → `02-mobile-attendance.spec.ts` → `03-admin-master.spec.ts` → `04-admin-recap-dashboard.spec.ts`) | Seluruh alur terotomasi penuh |
| **Tahap 5** | Integrasikan ke CI script (`pnpm test:ci`) | Quality gate otomatis sebelum merge/push |

---

## 5. Penerapan Terminal Command

### A. Instalasi Awal (Sekali Saja)
```sh
cd /Users/itsupport/Projects/Throw-It-App/ril/HRIS

# 1. Pasang Vitest & React Testing Library untuk unit/component test
pnpm --filter @hris/web add -D vitest @vitejs/plugin-react jsdom @testing-library/react @testing-library/jest-dom @testing-library/user-event

# 2. Pasang Playwright untuk E2E browser automation
pnpm --filter @hris/web add -D @playwright/test
pnpm --filter @hris/web exec playwright install chromium
```

### B. Menjalankan Automation Testing

```sh
# 1. Typecheck seluruh monorepo
pnpm typecheck

# 2. Unit & Component Tests (Vitest)
pnpm --filter @hris/web exec vitest run

# 3. Backend Go Tests (hris-attendance-api)
cd hris-attendance-api && go test -race ./... && cd ..

# 4. E2E Automation — Seluruh suite (headless)
pnpm --filter @hris/web exec playwright test

# 5. E2E Automation — Jalankan per Role (Project terpisah)
pnpm --filter @hris/web exec playwright test --project=e2e-employee
pnpm --filter @hris/web exec playwright test --project=e2e-hrd
pnpm --filter @hris/web exec playwright test --project=e2e-super-admin

# 6. E2E Automation — Jalankan berurutan per file
pnpm --filter @hris/web exec playwright test e2e/01-auth-rbac.spec.ts
pnpm --filter @hris/web exec playwright test e2e/02-mobile-attendance.spec.ts
pnpm --filter @hris/web exec playwright test e2e/03-admin-master.spec.ts
pnpm --filter @hris/web exec playwright test e2e/04-admin-recap-dashboard.spec.ts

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
    "test:be": "cd hris-attendance-api && go test -race ./...",
    "test:ci": "pnpm typecheck && pnpm test:fe:unit && pnpm test:be && pnpm test:fe:e2e"
  }
}
```
