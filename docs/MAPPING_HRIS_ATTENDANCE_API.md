# Mapping Penyesuaian Path & Fitur: AbsensiPro ↔ `hris-attendance-api`

Dokumen ini memetakan seluruh **path API, rute frontend, tabel database, role, konvensi payload, dan fitur** antara aplikasi saat ini (`apps/web`, `apps/api`, `packages/shared`, `supabase/`) dengan spesifikasi target di [hris-attendance-api/CLAUDE.md](../hris-attendance-api/CLAUDE.md), [openapi.yaml](../hris-attendance-api/docs/openapi.yaml), dan [schema.sql](../hris-attendance-api/docs/schema.sql).

> **Status 2026-12-12:** Tabel berikut membandingkan implementasi legacy dengan
> rancangan migrasi; bukan konfigurasi runtime frontend terbaru. `apps/web` kini
> memakai Next.js BFF same-origin `/api/v1`, cookie HttpOnly untuk kedua token,
> login email, serta role adapter Go → UI. Kontrak Go tetap mengirim token ke BFF;
> kontrak browser hanya mengirim profil dan expiry. Lihat
> [walkthrough terbaru](WALKTHROUGH_FE_HRIS_API.md) dan
> [arsitektur keamanan](FRONTEND_ARCHITECTURE.md#6-pengamanan-credential-febe-2026-12-12).

---

## 1. Perbedaan Konvensi & Fondasi Sistem

| Aspek | Kondisi Saat Ini (`AbsensiPro`) | Target (`hris-attendance-api`) | Penyesuaian yang Diperlukan |
|---|---|---|---|
| **Base URL API** | `/api` (`http://localhost:8787/api`) | `/api/v1` (`http://localhost:8080/api/v1`) | Ubah `VITE_API_BASE_URL` & Vite proxy ke `/api/v1` (atau mount route di `/api/v1`) |
| **Role Sistem** | `super_admin`, `branch_admin`, `employee` | `SUPER_ADMIN`, `HRD`, `EMPLOYEE` | Mapping `branch_admin` → `HRD` (atau dukung alias/enum baru di `@hris/shared` + `AuthContext` + `RequireRole`) |
| **Hierarki Lokasi** | 2 tingkat: `regions` → `work_locations` | 1 tingkat: `satkers` (1 Kantor Klien = 1 Satker + `config` JSONB) | Gabungkan konsep site + config kontrak (`allow_wfh`, `late_fine_tiers`, `cutoff_day`) ke `satkers` |
| **Jabatan (`position`)** | Teks bebas di `users_profile.position` | Master tabel `positions` (`position_id` FK) | Tambah CRUD master `positions` & dropdown `position_id` di form karyawan/registrasi |
| **Response Envelope** | `{ success: true, data, meta?: { page, page_size, total, total_pages } }` | `{ success: true, message, data, meta?: { page, limit, total } }` | Update `apiClient.ts` & tipe `PaginationMeta` (`page_size` → `limit`, `total_pages` dihitung di FE) |
| **Error Envelope** | `{ success: false, error: { code, message, details? } }` | `{ success: false, message, error_code, errors? }` | Update parser error di `apiClient.ts` untuk membaca `error_code`, `message`, `errors` |
| **Nominal Uang** | `NUMERIC(12,2)` | `BIGINT` (IDR bulat tanpa desimal) | Pastikan input/serializer mengirim integer IDR |
| **Storage / File URL** | FE upload ke Supabase Private Bucket → BE generate Signed URL via `POST /api/storage/signed-url` | Upload multipart/presigned ke R2/MinIO → API mengembalikan properti `*_url` langsung di DTO | Jika pakai `hris-attendance-api`, gunakan `*_url` langsung dari response DTO tanpa memanggil `/storage/signed-url` |
| **Login Identifier** | Email **atau** NIK (`identifier`) | Email + Password (`email`, `password`) | Sesuaikan `LoginSchema` & `LoginPage` (`M1`) atau pertahankan dukungan NIK di BE |

---

## 2. Mapping Endpoint Backend (`apps/api` → `hris-attendance-api`)

### A. Auth, Registrasi Terkontrol & Pengaturan Global
| Fitur | Path Saat Ini (`apps/api`) | Path Target (`openapi.yaml`) | Catatan Penyesuaian |
|---|---|---|---|
| Healthcheck | `GET /health`, `GET /api/health` | *(tambahkan `/health` di Go router)* | Dibutuhkan oleh `ConnectionProvider` heartbeat FE |
| Cek status pendaftaran publik | *Belum ada* | `GET /api/v1/auth/registration-options` | **Baru:** cek `registration_window` + daftar `satkers` & `positions` aktif |
| Registrasi mandiri karyawan | *Belum ada* | `POST /api/v1/auth/register` | **Baru:** status awal `PENDING_APPROVAL`, ditutup otomatis jika `ends_at` lewat (`403 REGISTRATION_CLOSED`) |
| Login | `POST /api/auth/login` | `POST /api/v1/auth/login` | Cek `account_status` (`403 ACCOUNT_PENDING_APPROVAL` / `ACCOUNT_INACTIVE`) |
| Refresh Token | `POST /api/auth/refresh` | `POST /api/v1/auth/refresh` | Rotasi `refresh_tokens` di DB |
| Logout | *Client-side clear* | `POST /api/v1/auth/logout` | Revoke `refresh_token` aktif di server sebelum clear session FE |
| Profil aktif | `GET /api/auth/me`, `PATCH /api/auth/me` | `GET /api/v1/auth/me` | — |
| Ubah Password | `POST /api/auth/change-password` | *Belum di `openapi.yaml` Tahap 1* | Pertahankan jika dibutuhkan di `M6` atau tambahkan ke `openapi.yaml` |
| Pengaturan Jendela Registrasi | *Belum ada* | `GET/PUT /api/v1/settings/registration` | **Baru:** buka/tutup registrasi mandiri (`SUPER_ADMIN` / `HRD`) |

### B. Master Organisasi, Jabatan, Shift & Hari Libur
| Fitur | Path Saat Ini (`apps/api`) | Path Target (`openapi.yaml`) | Catatan Penyesuaian |
|---|---|---|---|
| Wilayah & Titik Penempatan | `GET/POST/PATCH/DELETE /api/regions` & `/api/work-locations` | `GET/POST /api/v1/satkers`, `GET/PUT/DELETE /api/v1/satkers/{id}` | Ganti method `PATCH` → `PUT`, satukan `regions + work_locations` ke `satkers` (+ `config` JSONB) |
| Master Jabatan | *Belum ada* | `GET/POST /api/v1/positions`, `PUT /api/v1/positions/{id}` | **Baru:** CRUD jabatan (`Pengawas`, `Security`, `Driver`, dll) |
| Master Shift | `GET/POST/PATCH/DELETE /api/shifts` | `GET/POST /api/v1/shifts`, `PUT /api/v1/shifts/{id}` | Tambah field `check_in_start`, `check_in_end`, `break_start`, `break_end`, `work_minutes_target`, `is_cross_day` |
| Hari Libur | `GET/POST/PATCH/DELETE /api/holidays` | `GET/POST /api/v1/holidays`, `DELETE /api/v1/holidays/{id}` | `satker_id = NULL` berarti libur nasional |
| Jadwal Shift Karyawan | `GET /api/employee-shifts`, `POST /default`, `/override`, `/bulk` | `GET /api/v1/employees/{id}/schedules`, `PUT .../schedules/weekly`, `PUT .../schedules/overrides` | **Ubah pola:** jadwal mingguan per hari `1..7` (`shift_weekly_schedules`) + override tanggal (`shift_date_overrides`) |

### C. Karyawan & Verifikasi Akun
| Fitur | Path Saat Ini (`apps/api`) | Path Target (`openapi.yaml`) | Catatan Penyesuaian |
|---|---|---|---|
| Daftar & Detail Karyawan | `GET /api/employees`, `GET /api/employees/:id` | `GET /api/v1/employees`, `GET /api/v1/employees/{id}` | Tambah filter `account_status` (`PENDING_APPROVAL`, `ACTIVE`, `INACTIVE`, `REJECTED`) & `satker_id` |
| Buat / Edit / Nonaktif Karyawan | `POST /api/employees`, `PATCH /api/employees/:id`, `POST /:id/deactivate` | `POST /api/v1/employees`, `PUT /api/v1/employees/{id}`, `DELETE /api/v1/employees/{id}` | Gunakan `PUT` & soft-delete `DELETE`; tambahkan `is_location_locked` & `is_shift_locked` |
| Verifikasi Pendaftar Baru | *Belum ada* | `PATCH /api/v1/employees/{id}/verify` | **Baru:** HRD/Super Admin approve/reject pendaftar `PENDING_APPROVAL` + tetapkan `satker_id`, `position_id`, `default_shift_id` |
| Bulk Import Karyawan | `POST /api/employees/bulk-import` (JSON rows) | `POST /api/v1/employees/import` (multipart `.xlsx`) | Kirim file `.xlsx` langsung ke BE (atau sesuaikan modal bulk import di `D6`) |
| Reset Password Admin | `POST /api/employees/:id/reset-password` | Via `PUT /api/v1/employees/{id}` (kirim `password` opsional) | Jangan timpa `password_hash` jika `password` kosong |

### D. Absensi & Laporan
| Fitur | Path Saat Ini (`apps/api`) | Path Target (`openapi.yaml`) | Catatan Penyesuaian |
|---|---|---|---|
| Status Absen Hari Ini | *Digabung di `GET /api/attendances`* | `GET /api/v1/attendances/today` | **Baru:** mengembalikan sesi aktif (termasuk shift lintas hari yang belum clock-out `can_clock_out`) |
| Clock-In / Clock-Out | `POST /api/attendances/clock-in`, `/clock-out` | `POST /api/v1/attendances/clock-in`, `/clock-out` | Tambah `work_mode` (`WFO`/`WFH`/`BUSINESS_TRIP`), `shift_id` opsional jika `!is_shift_locked`, selfie multipart/key (maks 500 KB di spec Go vs 120 KB di FE) |
| Daftar / Rekap Absensi | `GET /api/attendances`, `GET /api/attendances/kpi` | `GET /api/v1/attendances` | Tambahkan endpoint KPI atau hitung di ringkasan rekap |
| Koreksi Manual HRD | `POST /api/attendances/correction` | `POST /api/v1/attendances/corrections` | Jamak (`corrections`), wajib `correction_reason`, tercatat di `audit_logs` |
| Export Excel Rekap | Client-side (`exceljs`) | `GET /api/v1/attendances/export` (`.xlsx` stream dari BE) | Bisa pakai endpoint BE untuk Excel resmi & pertahankan `jspdf` untuk PDF |

### E. Cuti, Sakit, Kompensasi & Slip Gaji (Tahap 2)
| Fitur | Path Saat Ini (`apps/api`) | Path Target (`openapi.yaml`) | Catatan Penyesuaian |
|---|---|---|---|
| Master Jenis Cuti | *Hardcoded enum `ESS_TYPES`* | `GET/POST /api/v1/leave-types`, `PUT /api/v1/leave-types/{id}` | **Baru:** jenis cuti dinamis (`ANNUAL`, `MATERNITY`, `MARRIAGE`, dll) |
| Kuota Cuti | `GET /api/ess/balance` | `GET /api/v1/leave-requests/quota` | — |
| Daftar & Ajukan Cuti/Sakit | `GET/POST /api/ess` | `GET/POST /api/v1/leave-requests`, `GET/PUT /api/v1/leave-requests/{id}` | Hanya `LEAVE` & `SICK` (tanpa `PERMIT` & `overtime`), dukung edit `PUT` sebelum final |
| Batalkan / Review / Revoke | `PATCH /api/ess/:id/cancel`, `/review` | `POST /api/v1/leave-requests/{id}/cancel`, `/review`, `/revoke` | Approval berjenjang (`PENDING_HRD` → `PENDING_SUPERADMIN` → `APPROVED` khusus `LEAVE`) |
| Surat Cuti Resmi PDF | *Belum ada* | `GET /api/v1/leave-requests/{id}/letter.pdf` | **Baru:** stream PDF surat cuti setelah `APPROVED` |
| Kompensasi & BPJS | `users_profile.base_salary` | `GET/PUT /api/v1/employees/{id}/compensation`, `POST /api/v1/compensations/import` | **Baru:** gaji pokok + tunjangan tetap + BPJS Kesehatan & TK |
| Potongan & Slip Gaji | `/api/deductions/*` (`rules`, `monthly`, `generate`, `adjust`, `finalize`) | `POST /api/v1/payslips/generate`, `GET /api/v1/payslips`, `GET/PATCH /api/v1/payslips/{id}`, `POST /api/v1/payslips/publish`, `GET /api/v1/payslips/{id}/pdf`, `GET /api/v1/payslips/export` | **Ubah model:** dari `monthly_deductions` menjadi `payslips` lengkap (earnings + BPJS + late/absent deductions), revisi via `PATCH /payslips/{id}`, publikasi immutable via `POST /payslips/publish` |

### F. Modul yang Ada di `AbsensiPro` Namun Tidak Ada di `hris-attendance-api`
| Modul | Path Saat Ini | Keputusan |
|---|---|---|
| **Rekrutmen Publik & Pipeline** | `/api/recruitment/*` & `/karir` (`D4`) | Tidak ada di `hris-attendance-api` (diganti **Controlled Self-Registration** `/auth/register` + verifikasi HRD). Putuskan: sembunyikan/arsipkan atau pertahankan sebagai modul tambahan. |
| **Kasbon (`D5` tab Kasbon)** | UI placeholder di `LoansPayslipsPage.tsx` | Tidak ada di kedua skema; ganti halaman `D5` & `M5` sepenuhnya menjadi **Kompensasi, BPJS & Slip Gaji** sesuai `employee_compensations` & `payslips`. |
| **Audit Logs Endpoint** | `GET /api/audit-logs` | Ada tabel `audit_logs` di `schema.sql`, tetapi endpoint `GET /audit-logs` belum didefinisikan di `openapi.yaml` (perlu ditambah jika `D9` dipertahankan). |

---

## 3. Mapping Skema Database (`supabase/` ↔ `hris-attendance-api/docs/schema.sql`)

| Tabel Saat Ini (`001_initial_schema.sql`) | Tabel Target (`schema.sql`) | Perubahan Struktur Utama |
|---|---|---|
| *Tidak ada* | `app_settings` | **Baru:** menyimpan `registration_window` & `company_profile` |
| `regions` + `work_locations` | `satkers` | Digabung 1:1 menjadi `satkers` + kolom `config JSONB` + `deleted_at` |
| *Tidak ada (`position` teks)* | `positions` | **Baru:** master jabatan dengan `code`, `name`, `is_active` |
| `users_profile` | `users` + `refresh_tokens` | Tambah `account_status`, `position_id`, `default_shift_id`, `is_location_locked`, `is_shift_locked`, `verified_by`, `verified_at`, `deleted_at` |
| `shifts` | `shifts` | Tambah window absen (`check_in_start`, `check_in_end`, `break_start`, `break_end`, `work_minutes_target`), rename `is_overnight` → `is_cross_day` |
| `employee_shifts` | `shift_weekly_schedules` + `shift_date_overrides` | Dipisah jadi jadwal mingguan `1..7` dan override tanggal spesifik |
| `holidays` | `holidays` | Rename `region_id` → `satker_id` |
| `attendances` | `attendances` | Tambah `work_mode`, `work_duration_minutes`, `fine_amount_idr`, `is_corrected`, `correction_reason`, link `leave_request_id` |
| `ess_requests` | `leave_types` + `leave_requests` | Tambah `leave_types`, nomor pengajuan `request_number`, approval 2 tingkat (`hrd_*`, `superadmin_*`), `letter_number` |
| `deduction_rules` + `monthly_deductions` | `satkers.config` + `employee_compensations` + `payslips` | Aturan denda masuk ke `satkers.config.late_fine_tiers`; rekap gaji & potongan disatukan ke `payslips` (`is_published`) |
| `audit_logs` | `audit_logs` | Rename `old_data`/`new_data` → `before_data`/`after_data`, `table_name`/`record_id` → `entity_type`/`entity_id`, tambah `ip_address` |
| `job_postings`, `applicants` | *(tidak ada)* | Opsional dihapus/dipertahankan |

---

## 4. Mapping Path Frontend (`apps/web/src/routes.tsx`) & Penyesuaian UI

### Rute Publik & Autentikasi
| Path Route FE | Halaman Saat Ini | Penyesuaian yang Dibutuhkan |
|---|---|---|
| `/login` | `LoginPage.tsx` (`M1`) | Tambahkan cek status registrasi (`GET /auth/registration-options`); jika `is_open`, tampilkan link **"Daftar Akun Baru"** → `/register`; tampilkan pesan khusus jika `ACCOUNT_PENDING_APPROVAL` |
| `/register` | *Belum ada* | **Baru:** halaman registrasi mandiri terkontrol (`POST /auth/register`) dengan dropdown Satker & Jabatan aktif; otomatis tutup jika window berakhir |
| `/karir` | `CareersPage.tsx` | Opsional dipertahankan atau diganti redirect ke `/register` bila rekrutmen publik tidak dipakai |

### Rute Mobile Karyawan (`/m/*`)
| Path Route FE | Halaman Saat Ini | Penyesuaian Fitur & API |
|---|---|---|
| `/m/absen` | `AttendanceHomePage.tsx` (`M2`) | Sinkron ke `GET /attendances/today`; tambahkan pemilih `work_mode` (`WFO`/`WFH`/`BUSINESS_TRIP` sesuai `satker.config.allow_wfh`) & pemilih `shift_id` jika `!user.is_shift_locked` |
| `/m/riwayat` | `AttendanceHistoryPage.tsx` (`M3`) | Tampilkan `work_mode`, `work_duration_minutes`, `fine_amount_idr`, dan `selfie_url` langsung dari DTO |
| `/m/ess` | `EssRequestPage.tsx` (`M4`) | Ubah ke `leave_requests` (`LEAVE` + pilih `leave_type_id` & `SICK`), tampilkan progress approval 2 tingkat (`Menunggu HRD` → `Menunggu Pimpinan` → `Disetujui`) + tombol unduh **PDF Surat Cuti** |
| `/m/slip` | `PayslipLoansPage.tsx` (`M5`) | Sambungkan ke `GET /payslips` (yang `is_published = true`), tampilkan rincian gaji pokok, tunjangan tetap, BPJS Kesehatan & TK, potongan telat/alpha, dan tombol **Unduh PDF** (`/payslips/{id}/pdf`) |
| `/m/profil` | `ProfilePage.tsx` (`M6`) | Tampilkan `satker`, `position`, status kunci lokasi/shift, dan panggil `POST /auth/logout` saat keluar |

### Rute Desktop Admin (`/admin/*`)
| Path Route FE | Halaman Saat Ini | Penyesuaian Fitur & API |
|---|---|---|
| `/admin/dashboard` | `DashboardPage.tsx` (`D1`) | Ganti filter global `region_id` → `satker_id` (`SatkerFilterContext`); tambahkan widget pendaftar `PENDING_APPROVAL` yang menunggu verifikasi HRD |
| `/admin/wilayah` | `RegionsGeofencingPage.tsx` (`D2`) | Ubah menjadi **Manajemen Satker & Geofencing** (`/satkers`), tambah editor `satker.config` (`allow_wfh`, `require_selfie`, `late_fine_tiers`, `cutoff_day`) + tab **Master Jabatan** (`/positions`) & **Hari Libur** (`/holidays`) |
| `/admin/karyawan` | `EmployeesShiftsPage.tsx` (`D6`) | Tambah tab/filter **Verifikasi Pendaftar (`PENDING_APPROVAL`)** + tombol **"Verifikasi"** (`PATCH /employees/{id}/verify`), **Pengaturan Jendela Registrasi** (`/settings/registration`), dropdown `position_id`, toggle `is_location_locked` / `is_shift_locked`, dan tab **Jadwal Mingguan (Sen–Min)** + **Override Tanggal** |
| `/admin/rekap` | `AttendanceRecapPage.tsx` (`D7`) | Sambungkan koreksi ke `POST /attendances/corrections`, tampilkan `work_mode` & `fine_amount_idr`, dan sambungkan export Excel ke `GET /attendances/export` |
| `/admin/ess` | `EssApprovalsPage.tsx` (`D8`) | Ubah menjadi **Persetujuan Cuti & Sakit** dengan alur 2 tingkat (`HRD` approve `PENDING_HRD`; `SUPER_ADMIN` approve `PENDING_SUPERADMIN`), tombol `Revoke`, serta tab **Master Jenis Cuti** (`/leave-types`) |
| `/admin/potongan` | `MonthlyDeductionsPage.tsx` (`D3`) | Ubah menjadi **Generator Slip Gaji & Potongan** (`/payslips/generate`, `PATCH /payslips/{id}`, `POST /payslips/publish`, `/payslips/export`) |
| `/admin/kasbon-slip` | `LoansPayslipsPage.tsx` (`D5`) | Ubah menjadi **Kompensasi, BPJS & Slip Gaji Karyawan** (`/employees/{id}/compensation`, `/compensations/import`, dan preview/PDF `/payslips/{id}/pdf`) |
| `/admin/rekrutmen` | `RecruitmentPage.tsx` (`D4`) | Opsional: dipertahankan sebagai fitur tambahan atau diganti/digabung ke **Registrasi & Verifikasi Karyawan** |
| `/admin/audit` | `AuditLogPage.tsx` (`D9`) | Sesuaikan nama field `before_data`, `after_data`, `entity_type`, `entity_id`, `ip_address` (perlu endpoint `GET /api/v1/audit-logs` di backend) |

---

## 5. Rencana Eksekusi Penyesuaian (Urutan Kerja Disarankan)

1. **Sinkronisasi Kontrak (`packages/shared`)**
   - Tambahkan skema & enum yang cocok dengan `openapi.yaml` (`Satker`, `Position`, `RegistrationWindow`, `WorkMode`, `LeaveRequest` berjenjang, `EmployeeCompensation`, `Payslip`).
   - Sesuaikan format `ApiSuccess` / `ApiError` (`error_code`, `meta.limit`).
2. **Penyesuaian Core Frontend (`apps/web/src/core/`)**
   - Update `apiClient.ts` (envelope `error_code` + `limit` + refresh token rotation).
   - Update `RegionFilterContext.tsx` → `SatkerFilterContext.tsx` (`?satker_id=`).
   - Update `AuthContext.tsx` (`SUPER_ADMIN`, `HRD`, `EMPLOYEE`, `POST /auth/logout`).
3. **Penyesuaian Halaman & Fitur UI (`apps/web/src/pages/` & `AdminDesktopShell.tsx`)**
   - Tambah `RegisterPage.tsx` (`/register`) + pengaturan window registrasi & verifikasi HRD di `D6`.
   - Update `D2` (Satker + Positions + Config JSONB), `D6` (Weekly Schedules), `D7` (Work Mode + Corrections), `D8` (Tiered Leave + PDF Letter), `D3/D5/M5` (Compensations BPJS + Payslips).
4. **Backend (`hris-attendance-api/` Go atau `apps/api/` Hono)**
   - Implementasikan seluruh endpoint di [openapi.yaml](../hris-attendance-api/docs/openapi.yaml) menggunakan Go + PostgreSQL 17 (`schema.sql`) sesuai [CLAUDE.md](../hris-attendance-api/CLAUDE.md) — **atau** migrasikan perubahan skema ke `supabase/migrations/` jika tetap memakai stack Supabase.
