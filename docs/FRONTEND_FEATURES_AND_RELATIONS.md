# Dokumentasi Sistem Frontend — Fitur, Hak Akses, & Relasi Data

Dokumen ini menjelaskan struktur fitur, aturan hak akses, serta relasi antar entitas pada aplikasi frontend `@hris/web`.

---

## 1. Peran Pengguna (Role) & Isolasi Akses

| Role Backend | Role UI | Lingkup Akses | Rute Utama |
|---|---|---|---|
| `SUPER_ADMIN` | `super_admin` | Seluruh Satker (global), kelola Satker, Jabatan, Shift, Hari Libur, Karyawan, Rekap & Koreksi, Persetujuan Cuti Tahap Super Admin, Kompensasi & BPJS, Slip Gaji | `/admin/*` |
| `HRD` | `branch_admin` | Terkunci pada Satker yang ditugaskan (`user.region_id`); kelola Karyawan, Verifikasi pendaftar, Shift, Hari Libur, Rekap & Koreksi, Persetujuan Cuti/Sakit Tahap HRD, Kompensasi (non-Super Admin), Slip Gaji di Satkernya | `/admin/*` (kecuali `/admin/audit`) |
| `EMPLOYEE` | `employee` | Hanya data milik sendiri: Absen Selfie + GPS, Riwayat Kehadiran, Pengajuan Cuti & Sakit (ESS), Slip Gaji terbit, Profil | `/m/*` |

- **Penjaga Rute (`src/routes.tsx` & `src/core/auth/AuthContext.tsx`):**
  - `RequireAuth`: menahan render hingga bootstrap refresh cookie dan `/auth/me` selesai (`isLoading === false`) dan memastikan sesi valid serta belum kedaluwarsa.
  - Login memakai email terdaftar; identitas tidak dipercaya dari localStorage. Logout menampilkan kegagalan jika pencabutan sesi tidak dapat diselesaikan.
  - `RequireRole`: membatasi `/m/*` hanya untuk `['employee']`, `/admin/*` untuk `ADMIN_ROLES`, dan `/admin/audit` hanya untuk `['super_admin']`.
  - `RegionFilterContext`: mengunci `regionId` untuk `branch_admin` yang terikat Satker sesuai `user.region_id`; HRD tanpa Satker dapat memilih filter global. Daftar `/satkers` hanya dimuat setelah `isAuthenticated && isAdmin`. Batas filter UI bukan bukti otorisasi Satker pada backend.

---

## 2. Peta Relasi Entitas

```text
Satker (Wilayah / Lokasi Kerja + Geofence + Config)
  ├──< User / Employee (role, account_status, nik, employee_code, is_location_locked, is_shift_locked)
  │      ├──> Position (Jabatan)
  │      ├──> Shift (default_shift_id)
  │      ├──< Shift Weekly Schedule (hari 1..7 ISO) & Date Override (tanggal spesifik)
  │      ├──< Attendance (per user_id + attendance_date, clock_in/out, GPS, selfie URL, status, late_minutes, fine_amount_idr)
  │      ├──< LeaveRequest (LEAVE / SICK, PENDING_HRD → PENDING_SUPERADMIN → APPROVED + letter_number)
  │      │      └──> LeaveType (master jenis cuti & default_annual_quota)
  │      ├──- EmployeeCompensation (1:1 gaji pokok, tunjangan tetap, BPJS Kes & TK, effective_from)
  │      └──< Payslip (per user_id + period_year/month, draft → published immutable)
  ├──< Shift (global jika satker_id null, atau khusus Satker)
  └──< Holiday (nasional jika satker_id null, atau khusus Satker)
```

---

## 3. Ringkasan Fitur per Halaman

### A. Portal Karyawan (`/m/*`)
1. **Shell Mobile (`EmployeeMobileShell.tsx`):** Menggunakan bottom navigation (mobile), desktop nav (`md+`), dan `ConnectionBanner` tanpa topbar `<header>` agar ruang layar lebih lega.
2. **Absen Harian (`/m/absen` — `AttendanceHomePage.tsx`):**
   - Sumber utama: `GET /attendances/today` (`server_time`, `satker`, `active_shift`, `available_shifts`, `is_location_locked`, `is_shift_locked`, `is_holiday`, `attendance`, `can_clock_in`, `can_clock_out`).
   - Validasi kamera depan langsung (WebRTC, tanpa unggah galeri) + watermark nama, NIK, jam server, dan koordinat GPS.
   - Validasi geofence Haversine terhadap titik & radius Satker (dilonggarkan bila `!is_location_locked` atau mode `WFH` / `BUSINESS_TRIP`).
   - Pilihan shift aktif tampil otomatis saat `!is_shift_locked`.
2. **Riwayat Kehadiran (`/m/riwayat` — `AttendanceHistoryPage.tsx`):**
   - Sumber: `GET /attendances` (filter `start_date`, `end_date`, `limit: 100`).
   - Ringkasan bulanan: Hadir, Terlambat (+ total menit), Izin/Cuti, Estimasi Denda Telat (`fine_amount_idr`).
   - Modal detail: jam masuk/pulang, shift, denda, badge koreksi admin, jarak GPS, catatan, dan foto selfie masuk/pulang.
3. **Pengajuan Cuti & Sakit (`/m/ess` — `EssRequestPage.tsx`):**
   - Menampilkan sisa kuota tahunan (`GET /leave-requests/quota`), filter status pengajuan, buat pengajuan `LEAVE`/`SICK` (`POST /leave-requests` `multipart/form-data`, lampiran ≤ 2 MB), ubah (`PUT`) & batal (`POST /cancel`) selama `PENDING_HRD`, serta unduh Surat Cuti resmi (`GET /leave-requests/{id}/letter.pdf`).
4. **Slip Gaji (`/m/slip` — `PayslipLoansPage.tsx`):**
   - Sumber: `GET /payslips` (otomatis hanya menampilkan slip milik sendiri yang `is_published = true`). Mendukung navigasi bulan, rincian kehadiran/pendapatan/potongan, dan unduh ringkasan PDF.
5. **Profil Pengguna (`/m/profil` — `ProfilePage.tsx`):**
   - Sumber: `GET /auth/me` (`nik`, `employee_code`, `satker`, `position`, `default_shift`, `is_location_locked`, `join_date`, `account_status`), serta pintasan langsung ke `/m/ess` dan `/m/slip`.

### B. Panel Admin (`/admin/*`)
1. **Dashboard (`/admin/dashboard` — `DashboardPage.tsx`):**
   - KPI harian khusus karyawan aktif (`role = EMPLOYEE`): Karyawan Aktif, Hadir Hari Ini, Terlambat, Belum Absen, Luar Radius.
   - Banner antrean pendaftar baru (`PENDING_APPROVAL`), Live Attendance Feed (20 terbaru + modal inspeksi selfie), alert Luar Radius, serta Export Excel/PDF harian.
2. **Wilayah & Geofencing (`/admin/wilayah` — `RegionsGeofencingPage.tsx`):**
   - CRUD Satker, titik koordinat peta, radius meter, timezone (`WIB`/`WITA`/`WIT`), tombol **Reset** input form, konfirmasi hapus Satker/Hari Libur, serta konfigurasi aturan (`require_selfie`, `allow_wfh`, `allow_early_clock_out`, toleransi telat, `late_fine_tiers`).
3. **Karyawan & Shift (`/admin/karyawan` — `EmployeesShiftsPage.tsx` & `ShiftsTabPanel.tsx`):**
   - **Tab Karyawan:** CRUD karyawan, filter Satker/jabatan/status, nonaktifkan akun, reset password.
   - **Tab Kelola Shift & Jadwal:** Master shift (termasuk shift lintas hari), penetapan shift default, jadwal mingguan (Senin–Minggu), override tanggal spesifik/hari off, bulk assign, serta master hari libur.
   - **Tab Verifikasi Pendaftar:** Approve/Reject pendaftar mandiri (`PENDING_APPROVAL` → `ACTIVE`/`REJECTED`) dan kontrol buka/tutup jendela registrasi (`/settings/registration`).
4. **Rekap Absensi (`/admin/rekap` — `AttendanceRecapPage.tsx`):**
   - **Tab Log Harian:** Tabel paginated `GET /attendances` dengan filter tanggal lokal, Satker, dan status; menampilkan NIK/Kode, Jabatan, Satker, Jam Masuk–Pulang, Shift, Status, Mode Kerja, Denda, Catatan, tombol **Selfie**, dan **Koreksi**.
   - **Tab Matriks Bulanan:** Rekap per karyawan aktif (`role = EMPLOYEE`) dalam satu bulan: Hadir, Telat, Izin/Cuti, Alpha, Denda (IDR), Persentase Kehadiran, serta grid interaktif tanggal 1–31 (klik sel untuk koreksi/inspeksi).
   - **Export Excel & PDF:** Mendukung export Log Harian maupun Matriks Bulanan.
5. **Pengajuan ESS (`/admin/ess` — `EssApprovalsPage.tsx` & `LeaveTypesTabPanel.tsx`):**
   - **Tab Persetujuan Cuti & Sakit:** Review berjenjang per role (`HRD` pada `PENDING_HRD`, `SUPER_ADMIN` pada `PENDING_SUPERADMIN`) dengan tampilan sisa kuota pemohon di modal Review, pencabutan pengajuan `APPROVED` (`POST /leave-requests/{id}/revoke`), dan unduh PDF surat cuti.
   - **Tab Master Jenis Cuti:** CRUD jenis cuti (`GET/POST/PUT /leave-types`) dengan filter **Aktif / Nonaktif** agar jenis cuti nonaktif dapat diaktifkan kembali.
6. **Kompensasi & BPJS (`/admin/potongan` — `MonthlyDeductionsPage.tsx`):**
   - **Tab Kompensasi Karyawan:** Upsert gaji pokok, tunjangan, dan iuran BPJS (`GET/PUT /employees/{id}/compensation`) dengan isolasi RBAC HRD (tidak dapat mengubah akun `SUPER_ADMIN`).
   - **Tab Import Massal (.xlsx):** Unduh template sheet `COMPENSATION` dan upload `POST /compensations/import` beserta tabel laporan error per baris.
7. **Slip Gaji (`/admin/kasbon-slip` — `LoansPayslipsPage.tsx`):**
   - Generate draft (`POST /payslips/generate` + banner ringkasan & tautan ke `/admin/potongan`), ubah potongan/catatan draft (`PATCH /payslips/{id}`), terbitkan satuan/massal (`POST /payslips/publish`), dan modal detail + unduh ringkasan PDF.

---

## 4. Komponen & Helper Inti

| File | Tanggung Jawab |
|---|---|
| `src/core/connection/apiClient.ts` | HTTP client same-origin, cookie credentials, penolakan URL tidak aman, retry GET, dan callback refresh; tidak menyisipkan token Bearer dari JavaScript |
| `src/core/auth/AuthContext.tsx` | Identitas dalam memori, bootstrap cookie + `/me`, auto-refresh, Web Locks/BroadcastChannel, `RequireAuth`, `RequireRole` |
| `src/server/apiProxy.ts` + `app/api/v1/[...path]/route.ts` | BFF server: cookie HttpOnly, Origin/CSRF, token ke Go, no-store, batas body dan penyaringan header |
| `src/core/storage/formDraftCache.ts` | Penyaringan credential rekursif saat menyimpan dan membaca draft |
| `src/core/region/RegionFilterContext.tsx` | Filter wilayah global (`?region_id=`), penguncian wilayah `HRD`, timezone aktif |
| `src/features/admin-ops/attendanceAdapter.ts` | Normalisasi DTO Go v2 ↔ UI, mapping status dua arah, dan formatter RFC3339 |
| `src/features/admin-ops/format.ts` | Penanggalan lokal (`getLocalTodayIso`, `getLocalMonthYear`), `formatEmployeeIdentityCode`, `formatPositionLabel`, format Rupiah & jam |
| `src/features/ess/leaveHelpers.ts` | Helper badge status/kategori cuti, pratinjau lampiran, dan unduhan PDF surat cuti via `apiClient.getBlob` |
| `src/features/payroll/payrollHelpers.ts` | Generator template `.xlsx` kompensasi (`COMPENSATION`) dan renderer PDF ringkasan slip gaji sisi klien (`jsPDF`) |
| `src/lib/cn.ts` | Penggabungan class Tailwind dengan `extendTailwindMerge` agar token font kustom tidak menimpa warna |
