# Walkthrough Integrasi Frontend (`@hris/web`) dengan `hris-attendance-api`

> **Terakhir diperbarui:** 2026-12-11  
> **Backend Target:** `hris-attendance-api` (Go, port `8080`, base path `/api/v1`)  
> **Frontend:** `apps/web` (Next.js 16.5.1 + React 18 + React Router, port `3000`)

---

## 1. Ringkasan Arsitektur Koneksi

1. **Next.js Rewrite Proxy (`apps/web/next.config.ts` & `apps/web/.env`):**
   - Browser memanggil `/api/v1/...` pada origin yang sama (`http://localhost:3000`).
   - `next.config.ts` meneruskan `/api/:path*` dan `/health` ke `API_ORIGIN=http://localhost:8080` (`hris-attendance-api`).
   - Frontend memakai `NEXT_PUBLIC_API_BASE_URL=/api/v1` sehingga bebas masalah CORS di browser.
2. **Routing Hybrid Next.js + React Router:**
   - `apps/web/app/[[...path]]/page.tsx` memuat `src/App.tsx` secara client-side (`ssr: false`).
   - Halaman React Router berada di `apps/web/src/views/` (dipindahkan dari `src/pages/` agar tidak bentrok dengan Next.js Pages Router).
3. **Menjalankan Secara Lokal (2 Terminal):**
   - **Terminal 1 (Go Backend `:8080`):**
     ```sh
     cd hris-attendance-api
     docker compose up -d
     docker compose run --rm migrate -path=/migrations -database "postgres://hris:hris@postgres:5432/hris_attendance?sslmode=disable" up
     set -a && source .env && set +a && go run ./cmd/api
     ```
   - **Terminal 2 (Frontend `:3000`):**
     ```sh
     cd /path/to/HRIS
     pnpm dev:web
     ```

---

## 2. Alur Autentikasi, Sesi Expired, & Hak Akses (`AuthContext.tsx` & `routes.tsx`)

1. **Hidrasi Sesi (`hydrate()`):**
   - Saat aplikasi dibuka, `isLoading` bernilai `true` dan `isAuthenticated` tetap **`false`** hingga sesi diverifikasi.
   - `RegionFilterProvider` hanya menembak `GET /api/v1/satkers` setelah `isAuthenticated && isAdmin` bernilai `true` (mencegah request `401` sebelum verifikasi selesai).
   - Jika `expires_at` kurang dari 60 detik atau sudah lewat, frontend otomatis memanggil `POST /api/v1/auth/refresh`.
   - Jika refresh gagal (`400`/`401`/`403`/`404`) atau `GET /api/v1/auth/me` mengembalikan `401`/`403`, sesi langsung dibersihkan (`commitSession(null)`), cache React Query di-reset (`queryClient.clear()`), dan user diarahkan ke `/login`.
2. **Auto-Refresh & Sinkronisasi Antar-Tab:**
   - Timer menjadwalkan refresh otomatis 60 detik sebelum token kedaluwarsa.
   - Event `storage` pada `absensipro.auth.session` menyinkronkan status logout/expired ke seluruh tab yang terbuka.
3. **Penegakan Hak Akses Mutlak (RBAC):**
   - Mapping role backend → UI: `SUPER_ADMIN` → `super_admin`, `HRD` → `branch_admin`, `EMPLOYEE` → `employee` (role tak dikenal ditolak dengan error).
   - `/m/*` dibungkus `<RequireAuth><RequireRole roles={['employee']}>` (khusus karyawan).
   - `/admin/*` dibungkus `<RequireAuth><RequireRole roles={ADMIN_ROLES}>` (khusus `super_admin` & `branch_admin`).
   - `/admin/audit` dibungkus `<RequireRole roles={['super_admin']}>`.

---

## 3. Normalisasi Data Go Backend (`attendanceAdapter.ts`)

Karena struktur DTO Go (`hris-attendance-api`) berbeda dengan skema v1 lama, adapter di `apps/web/src/features/admin-ops/attendanceAdapter.ts` menyatukan kedua format secara konsisten:

- **Pemetaan Status:** `PRESENT` ↔ `present`, `LATE` ↔ `late`, `EARLY_LEAVE` ↔ `early_leave`, `LATE_AND_EARLY_LEAVE` ↔ `late_early_leave`, `LEAVE` ↔ `leave`, `SICK` ↔ `sick`, `ABSENT` ↔ `alpha`.
- **Pemetaan Identitas & Relasi:**
  - `user_id` → `employee_id`, `satker_id` → `region_id`, `satker_name` → `work_location.name`, `shift_name` → `shift.name`.
  - **Fallback NIK/Kode:** Karena `GET /attendances` dari backend saat ini hanya mengirim `u.employee_code` (tanpa fallback `u.nik`), `DashboardPage` dan `AttendanceRecapPage` memetakan `employeesMap` (dari `GET /employees?role=EMPLOYEE`) secara reaktif lewat `useMemo` agar NIK/Kode tetap tampil.
  - **Foto Selfie:** `clock_in_selfie_url` & `clock_out_selfie_url` (sudah presigned URL dari MinIO/S3) dipakai langsung di `SelfieInspectionModal` dan `SignedStorageImage` tanpa memanggil `/storage/signed-url`.
  - **Koreksi Absensi (`AttendanceCorrectionModal`):** Payload dikirim sesuai `CorrectionRequest` Go (`user_id`, `attendance_date`, `status` uppercase, `work_mode`, `clock_in_at`/`clock_out_at` format RFC3339 sesuai timezone Satker, dan `correction_reason` minimal 5 karakter).

---

## 4. Penanggalan Real Sesuai Timezone Lokasi

- Seluruh default datepicker tidak lagi memakai `new Date().toISOString().slice(0, 10)` (UTC, yang bisa mundur 1 hari pada dini hari WIB/WITA/WIT).
- Helper `getLocalTodayIso(activeTimezone)` dan `getLocalMonthYear(activeTimezone)` di `apps/web/src/features/admin-ops/format.ts` digunakan pada:
  - `DashboardPage` (tanggal feed harian)
  - `AttendanceRecapPage` (`dateFrom`, `dateTo`, `selectedMonth`, `selectedYear`)
  - `AttendanceCorrectionModal` (`attendance_date`)
  - `ShiftsTabPanel` (`specific_date` override)
  - `EssRequestPage` (`todayIso`)

---

## 5. Status Fitur & Catatan untuk Pengembangan Backend Selanjutnya

Sesuai `hris-attendance-api/docs/API-STATUS.md` (38 dari 61 endpoint selesai):
- **Aktif Penuh (Tahap 1):** Login/Refresh/Logout/Me, Registrasi Mandiri + Pengaturan Jendela Registrasi, Master Satker + Geofence, Jabatan, Shift & Hari Libur + Jadwal Karyawan, Manajemen Karyawan & Verifikasi, Absensi Mobile (Clock-in/out Selfie & GPS + Riwayat), Dashboard Admin, serta Rekap Harian & Matriks Bulanan + Koreksi Manual + Export.
- **Placeholder (`FeatureDisabled` di `routes.tsx`) Menunggu Backend:**
  - `POST /employees/import` (1 endpoint tersisa di Tahap 1)
  - `GET /audit-logs` (halaman `/admin/audit`; pencatatan ke tabel `audit_logs` sudah berjalan di DB)
  - `contract_start` & `contract_end` pada `users` (widget kontrak di Dashboard sementara menyaring ketat `emp.contract_end` agar tidak menampilkan karyawan tanpa kontrak)
  - Modul Tahap 2: `Leaves` (`/m/ess`, `/admin/ess`), `Compensations` (`/admin/potongan`), `Payslips` (`/m/slip`, `/admin/kasbon-slip`).
