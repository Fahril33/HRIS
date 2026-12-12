# Path Eksekusi Prioritas: Penyesuaian ke `hris-attendance-api`

Dokumen ini adalah urutan eksekusi bertahap dari [MAPPING_HRIS_ATTENDANCE_API.md](./MAPPING_HRIS_ATTENDANCE_API.md), diurutkan dari dependensi paling dasar (`P0`) hingga modul lanjutan dan hardening (`P4`).

```mermaid
flowchart LR
  P0["P0: Kontrak & @hris/shared"] --> P1["P1: Backend & DB (Tahap 1)"]
  P1 --> P2["P2: Frontend Core & UI (Tahap 1)"]
  P2 --> P3["P3: Modul Lanjutan (Tahap 2)"]
  P3 --> P4["P4: Audit, Cleanup & Hardening"]
```

> **Pembaruan 2026-12-12:** Jalur backend Go dan frontend Next.js sudah dipakai.
> Core auth FE menggunakan BFF cookie HttpOnly, bukan persistensi token di browser.
> Poin implementasi di bawah tetap menjadi peta dependensi dan tidak otomatis
> menyatakan seluruh tahap selesai. Validasi auth FE: 33 test aktif + typecheck;
> build Webpack lulus sebelum perbaikan origin development. E2E live dan
> pengamanan lanjutan Go/deployment belum diverifikasi dalam perubahan ini.

---

## P0 — Fondasi Kontrak & Shared Package (`packages/shared`)
*Harus selesai sebelum mengubah backend maupun frontend agar tidak terjadi mismatch tipe.*

1. **Tentukan Target Backend**
   - Jalur A (sesuai [CLAUDE.md](../hris-attendance-api/CLAUDE.md)): Bangun backend Go di `hris-attendance-api/` + PostgreSQL 17, lalu arahkan `apps/web` ke `/api/v1`.
   - Jalur B (tetap di stack sekarang): Adaptasikan endpoint/tabel di `apps/api` (Hono) + `supabase/` mengikuti kontrak `openapi.yaml`.
2. **Update `@hris/shared` (`packages/shared/src/`)**
   - `constants/roles.ts`: tambah/sesuaikan `SUPER_ADMIN`, `HRD`, `EMPLOYEE`.
   - `constants/statuses.ts`: tambah `account_status` (`PENDING_APPROVAL`, `ACTIVE`, `INACTIVE`, `REJECTED`), `work_mode` (`WFO`, `WFH`, `BUSINESS_TRIP`), `approval_status` (`PENDING_HRD`, `PENDING_SUPERADMIN`, `APPROVED`, `REJECTED`, `CANCELLED`), `leave_category` (`LEAVE`, `SICK`).
   - `schemas/`: tambah skema Zod untuk `Satker` (termasuk `config` JSONB), `Position`, `RegistrationWindow`, `RegisterRequest`, `EmployeeVerify`, `Shift` (`check_in_start/end`, `break_start/end`, `is_cross_day`), `WeeklySchedule`, `LeaveType`, `EmployeeCompensation`, dan `Payslip`.
   - `types/api.ts`: sesuaikan `ApiSuccess` (`message`, `meta.limit`) dan `ApiError` (`error_code`, `errors`).
3. **Verifikasi P0:**
   - `pnpm --filter @hris/shared build && pnpm --filter @hris/shared test && pnpm --filter @hris/shared typecheck`

---

## P1 — Backend & Database Inti (Tahap 1: Auth, Master, Absensi)
*Memastikan seluruh endpoint Tahap 1 siap dipakai Frontend.*

1. **P1.1 — Database & Seed Awal**
   - Jalankan [schema.sql](../hris-attendance-api/docs/schema.sql) (atau migrasi tambahan di `supabase/migrations/`).
   - Seed `app_settings` (`registration_window`, `company_profile`), `satkers`, `positions` (`Pengawas`, `Security`, `Driver`, `Pramubakti`, `Tenaga Kebersihan`, `Petugas PTSP`), `shifts`, `leave_types`, serta akun `SUPER_ADMIN` dan `HRD`.
2. **P1.2 — Auth, Registrasi Terkontrol & Healthcheck**
   - `GET /health` (untuk heartbeat `ConnectionProvider`).
   - `GET /api/v1/auth/registration-options` (publik).
   - `POST /api/v1/auth/register` (cek window registrasi; status awal `PENDING_APPROVAL`).
   - `POST /api/v1/auth/login`, `/refresh` (rotasi `refresh_tokens`), `/logout` (revoke token), `GET /me`.
   - `GET/PUT /api/v1/settings/registration`.
3. **P1.3 — Master & Karyawan**
   - CRUD `satkers` (`/api/v1/satkers`), `positions` (`/api/v1/positions`), `shifts` (`/api/v1/shifts`), `holidays` (`/api/v1/holidays`).
   - CRUD `employees` + `PATCH /api/v1/employees/{id}/verify` + `POST /api/v1/employees/import` (`.xlsx`).
   - Jadwal shift: `GET /employees/{id}/schedules`, `PUT .../weekly` (Senin–Minggu `1..7`), `PUT .../overrides`.
4. **P1.4 — Operasional Absensi & Audit**
   - `GET /api/v1/attendances/today` (deteksi sesi terbuka lintas hari tanpa cutoff jam 08:00).
   - `POST /api/v1/attendances/clock-in` & `/clock-out` (validasi `work_mode`, `is_location_locked`, `is_shift_locked`, selfie key/URL).
   - `GET /api/v1/attendances`, `POST /api/v1/attendances/corrections` (+ tulis `audit_logs`), `GET /api/v1/attendances/export` (`.xlsx`).
5. **Verifikasi P1:**
   - Jalur A: `go test -race ./... && go vet ./...`
   - Jalur B: `pnpm --filter @hris/api test && pnpm db:validate`

---

## P2 — Frontend Core & Implementasi UI Tahap 1 (`apps/web`)
*Mengubah jalur API frontend dan seluruh halaman operasional utama.*

1. **P2.1 — Core Adapter dan Next.js BFF**
   - `app/api/v1/[...path]/route.ts`, `src/server/apiProxy.ts`, dan `.env`: proxy same-origin `/api/v1`, cookie HttpOnly, Origin/CSRF, no-store, dan penyaringan header.
   - Produksi wajib APP_ORIGIN HTTPS; konfigurasi ingress/IP limiter serta pencabutan sesi lama mengikuti FRONTEND_ARCHITECTURE.md bagian 6.
   - `core/connection/apiClient.ts`: baca `error_code`, `message`, `errors`, dan `meta.limit`.
   - `core/auth/AuthContext.tsx`: role adapter, profil dalam memori, bootstrap refresh + `/me`, Web Locks/BroadcastChannel, serta logout dengan pencabutan sesi. Login FE menerima email.
   - `core/region/RegionFilterContext.tsx` → `SatkerFilterContext.tsx` (`?satker_id=`).
2. **P2.2 — Dual Shells, Login & Registrasi Terkontrol**
   - `layouts/AdminDesktopShell.tsx`: ganti filter global wilayah → Satker, sesuaikan guard role `HRD` & `SUPER_ADMIN`.
   - `views/LoginPage.tsx` (`M1`): cek `/auth/registration-options`, tampilkan tombol **"Daftar Akun Baru"** jika registrasi dibuka.
   - `views/RegisterPage.tsx` *(baru)*: rute `/register` untuk pendaftaran mandiri dengan pilihan Satker & Jabatan aktif (`routes.tsx`).
3. **P2.3 — Halaman Mobile Karyawan Tahap 1 (`views/mobile/`)**
   - `AttendanceHomePage.tsx` (`M2`): sinkron ke `GET /attendances/today`, tambah pilihan `work_mode` (`WFO`/`WFH`/`BUSINESS_TRIP`) dan pilih shift jika `!is_shift_locked`.
   - `AttendanceHistoryPage.tsx` (`M3`): tampilkan `work_mode`, durasi kerja, denda keterlambatan, dan `selfie_url` langsung dari DTO.
   - `ProfilePage.tsx` (`M6`): tampilkan info `satker`, `position`, status kunci lokasi/shift, dan logout server.
4. **P2.4 — Halaman Admin Desktop Tahap 1 (`views/admin/`)**
   - `DashboardPage.tsx` (`D1`): filter `satker_id`, KPI harian, dan widget antrean `PENDING_APPROVAL`.
   - `RegionsGeofencingPage.tsx` (`D2`): ubah menjadi manajemen **Satker + Config Kontrak** (`allow_wfh`, `late_fine_tiers`, `cutoff_day`), **Master Jabatan** (`/positions`), dan **Hari Libur**.
   - `EmployeesShiftsPage.tsx` (`D6`): tambah tab **Verifikasi Pendaftar**, pengaturan **Window Registrasi**, dropdown `position_id`, toggle `is_location_locked`/`is_shift_locked`, dan editor **Jadwal Mingguan (Sen–Min)** + override tanggal.
   - `AttendanceRecapPage.tsx` (`D7`): sambungkan ke `/attendances/corrections` dan `/attendances/export`.
5. **Verifikasi P2:**
   - `pnpm typecheck && pnpm --filter @hris/web test && pnpm --filter @hris/web build`

---

## P3 — Modul Lanjutan Tahap 2 (Leaves Berjenjang, Kompensasi BPJS & Payslips)
*Dikerjakan setelah seluruh alur Tahap 1 stabil.*

1. **P3.1 — Backend Tahap 2**
   - CRUD `/leave-types`, `/leave-requests` (overlap check dua arah, kuota cuti, preservasi lampiran), approval 2 tingkat (`SICK` final di `HRD`, `LEAVE` ke `SUPER_ADMIN` + `letter_number` + `GET /leave-requests/{id}/letter.pdf`).
   - Kompensasi & BPJS: `GET/PUT /employees/{id}/compensation`, `POST /compensations/import`.
   - Slip Gaji: `POST /payslips/generate`, `GET /payslips`, `GET/PATCH /payslips/{id}`, `POST /payslips/publish` (immutable), `GET /payslips/{id}/pdf`, `GET /payslips/export`.
2. **P3.2 — Frontend Mobile Tahap 2**
   - `EssRequestPage.tsx` (`M4`): sesuaikan ke `LEAVE`/`SICK`, status 2 tingkat, dan tombol download **PDF Surat Cuti**.
   - `PayslipLoansPage.tsx` (`M5`): tampilkan slip gaji `is_published`, rincian gaji pokok + tunjangan + BPJS + potongan, dan download `/payslips/{id}/pdf`.
3. **P3.3 — Frontend Admin Tahap 2**
   - `EssApprovalsPage.tsx` (`D8`): pisahkan aksi `HRD` (`PENDING_HRD`) dan `SUPER_ADMIN` (`PENDING_SUPERADMIN`), tambah aksi `Revoke` dan tab **Master Jenis Cuti**.
   - `MonthlyDeductionsPage.tsx` (`D3`) & `LoansPayslipsPage.tsx` (`D5`): gabung/sesuaikan ke manajemen **Kompensasi BPJS** + **Generate, Revisi & Publikasi Payslips**.
4. **Verifikasi P3:**
   - `pnpm test && pnpm typecheck && pnpm build`

---

## P4 — Audit Log, Cleanup & Hardening
1. Tambahkan endpoint `GET /api/v1/audit-logs` ke `openapi.yaml` & backend, lalu sambungkan `AuditLogPage.tsx` (`D9`) ke `before_data`, `after_data`, `entity_type`, `entity_id`, dan `ip_address`.
2. Hapus atau arsipkan modul yang tidak terpakai (`recruitment` / `/karir` dan UI placeholder kasbon) jika sudah digantikan penuh oleh `/register` dan `payslips`.
3. Update `docs/API-STATUS.md` (untuk `hris-attendance-api`) dan jalankan full suite: `pnpm test:all && pnpm build`.
