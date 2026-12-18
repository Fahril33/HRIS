# Walkthrough Integrasi Frontend (`@hris/web`) dengan `hris-attendance-api`

> **Terakhir diperbarui:** 2026-12-18\
> **Backend Target:** `hris-attendance-api` (Go, port `8080`, base path `/api/v1`)  
> **Frontend:** `apps/web` (Next.js 16.5.1 + React 18 + React Router, port `3000`)

---

## 1. Ringkasan Arsitektur Koneksi

1. **Next.js BFF (`app/api/v1/[...path]/route.ts`, `src/server/apiProxy.ts`, dan `apps/web/.env`):**
   - Browser memanggil `/api/v1/...` pada origin yang sama (`http://localhost:3000`).
   - Route Handler meneruskan `/api/v1/*` ke `API_ORIGIN=http://localhost:8080`.
   - BFF mengambil token login/refresh ke cookie HttpOnly dan menyisipkan Bearer hanya pada request server ke Go. Browser menerima profil dan `expires_at`, tanpa token JSON.
   - Rewrite API langsung dihapus; hanya rewrite legacy `/health` yang tersisa di `next.config.ts`. Indikator koneksi menggunakan `/api/v1/healthz`.
   - Mutasi wajib lolos Origin/CSRF. Development menggunakan Host request jika APP_ORIGIN kosong; produksi wajib APP_ORIGIN HTTPS dan cookie Secure dengan prefiks __Host-.
   - Frontend memakai `NEXT_PUBLIC_API_BASE_URL=/api/v1` sehingga bebas masalah CORS di browser.
2. **Routing Hybrid Next.js + React Router:**
   - `apps/web/app/[[...path]]/page.tsx` memuat `src/App.tsx` secara client-side (`ssr: false`).
   - Halaman React Router berada di `apps/web/src/views/` (dipindahkan dari `src/pages/` agar tidak bentrok dengan Next.js Pages Router).
3. **Menjalankan Secara Lokal (2 Terminal):**
   - **Terminal 1 (Go Backend `:8080`):**
     ```sh
     cd hris-attendance-api
     set -a
     source .env
     set +a
     docker compose up -d
     docker compose ps
     # Tunggu postgres, redis, dan storage healthy sebelum migrasi.
     docker compose run --rm migrate -path=/migrations -database="$MIGRATE_DATABASE_URL" up
     CGO_ENABLED=0 GOTOOLCHAIN=local go run ./cmd/api
     ```
   - **Terminal 2 (Frontend `:3000`):**
     ```sh
     cd /path/to/HRIS
     pnpm dev:web
     ```

---

## 2. Alur Autentikasi, Sesi Expired, & Hak Akses (`AuthContext.tsx` & `routes.tsx`)

1. **Bootstrap Sesi Cookie:**
   - Aplikasi menghapus `absensipro.auth.session` lama dari localStorage dan menjaga `isAuthenticated=false` selama bootstrap.
   - Panggil `POST /auth/refresh`, lalu `GET /auth/me` untuk memperoleh identitas dari Go. Tanpa cookie yang valid, refresh dapat menghasilkan `401` sekali sebelum login.
   - Sesi browser hanya memuat `user` dan `expires_at` dalam memori. Login memakai email + password; password dikosongkan setelah percobaan.
   - `400`/`401`/`403` pada refresh atau `/me` menghapus identitas lokal dan cache React Query. Gangguan jaringan tidak dianggap otomatis sebagai pencabutan sesi yang masih valid.
   - Query Satker hanya berjalan setelah autentikasi admin siap. Filter HRD di FE tetap membutuhkan penegakan scope di Go.
2. **Refresh, Logout, dan Antar-Tab:**
   - Refresh dijadwalkan 60 detik sebelum expiry, dideduplikasi dalam satu tab, dan diserialkan lintas tab lewat Web Locks jika tersedia.
   - BroadcastChannel mengirim pemberitahuan login/logout tanpa credential; profil selalu diperoleh dari API.
   - `/me` setelah refresh tidak memicu refresh rekursif. Respons async lama tidak boleh mengembalikan identitas setelah pergantian sesi.
   - Logout mencabut refresh lewat Go lalu menghapus cookie. Access yang kedaluwarsa diperbarui untuk menyelesaikan pencabutan. Gangguan jaringan ditampilkan sebagai gagal logout agar dapat dicoba kembali.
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

Sesuai `hris-attendance-api/docs/API-STATUS.md` (**58 dari 61 endpoint selesai**):

- **Tahap 1 & Tahap 2 Aktif Penuh di FE:** Auth, Settings, Satkers, Positions, Shifts & Holidays, Employees (kecuali import Excel), Attendances, **Leaves (12/12)**, **Compensations (3/3)**, dan **Payslips (5/7)** sudah terintegrasi penuh melalui BFF `src/server/apiProxy.ts` (`leave-types`, `leave-requests` termasuk `letter.pdf`, `compensations`, `payslips`).
- **Masih Menunggu Implementasi BE (3 endpoint kontrak + opsional):**
  1. `GET /api/v1/payslips/{id}/pdf` — PDF resmi slip gaji (FE saat ini memakai fallback `jsPDF` sisi klien di `payrollHelpers.ts`).
  2. `GET /api/v1/payslips/export` — Export Excel rekap transfer gaji bulanan.
  3. `POST /api/v1/employees/import` — Import massal karyawan `.xlsx`.
  4. Opsional: `DELETE /api/v1/shifts/{id}`, `GET /api/v1/audit-logs`, serta `PATCH /api/v1/auth/me` & `POST /api/v1/auth/change-password` untuk ubah profil/password mandiri karyawan.
- **Aktif Penuh (Tahap 1):** Login/Refresh/Logout/Me, Registrasi Mandiri + Pengaturan Jendela Registrasi, Master Satker + Geofence, Jabatan, Shift & Hari Libur + Jadwal Karyawan, Manajemen Karyawan & Verifikasi, Absensi Mobile (Clock-in/out Selfie & GPS + Riwayat), Dashboard Admin, serta Rekap Harian & Matriks Bulanan + Koreksi Manual + Export.
- **Placeholder (`FeatureDisabled` di `routes.tsx`) Menunggu Backend:**
  - `POST /employees/import` (1 endpoint tersisa di Tahap 1)
  - `GET /audit-logs` (halaman `/admin/audit`; pencatatan ke tabel `audit_logs` sudah berjalan di DB)
  - `contract_start` & `contract_end` pada `users` (widget kontrak di Dashboard sementara menyaring ketat `emp.contract_end` agar tidak menampilkan karyawan tanpa kontrak)
  - Modul Tahap 2: `Leaves` (`/m/ess`, `/admin/ess`), `Compensations` (`/admin/potongan`), `Payslips` (`/m/slip`, `/admin/kasbon-slip`).
