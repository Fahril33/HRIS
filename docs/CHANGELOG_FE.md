# Changelog Frontend (`@hris/web`)

Seluruh perubahan tercatat sejak sinkronisasi dengan `hris-attendance-api` (Go backend).

---


## [2026-12-18] — Integrasi Tahap 2 (Cuti & Sakit, Kompensasi & BPJS, Slip Gaji) & Audit UX/E2E

- **Cuti & Sakit (ESS — `/m/ess`, `/admin/ess`):**
  - Karyawan dapat memantau sisa kuota cuti per jenis (`GET /leave-requests/quota`), mengajukan `LEAVE`/`SICK` (`multipart/form-data`), mengubah atau membatalkan pengajuan saat `PENDING_HRD`, melihat lampiran, serta mengunduh Surat Cuti resmi (`GET /leave-requests/{id}/letter.pdf`).
  - HRD dan Super Admin dapat memproses persetujuan berjenjang sesuai tahap (`PENDING_HRD` → `PENDING_SUPERADMIN` → `APPROVED`), melihat sisa kuota pemohon langsung pada modal Review, mencabut pengajuan `APPROVED` (`POST /leave-requests/{id}/revoke`), dan mengelola Master Jenis Cuti dengan filter status **Aktif / Nonaktif** (`GET/POST/PUT /leave-types`).
- **Kompensasi & BPJS (`/admin/potongan`):**
  - Admin dapat mengatur gaji pokok, tunjangan tetap, dan iuran BPJS karyawan (`GET/PUT /employees/{id}/compensation`) dengan guard race-condition (`compLoadSeqRef`) serta pembatasan RBAC HRD terhadap akun `SUPER_ADMIN`.
  - Mendukung unduh template `.xlsx` (sheet `COMPENSATION`) dan import massal (`POST /compensations/import`) lengkap dengan validasi tipe/ukuran berkas dan laporan error per baris.
- **Slip Gaji (`/admin/kasbon-slip`, `/m/slip`):**
  - Admin dapat menjalankan `POST /payslips/generate` (disertai banner ringkasan + tautan **Kelola Kompensasi →** bila ada karyawan belum punya kompensasi), mengubah potongan/catatan draft (`PATCH /payslips/{id}`, termasuk menghapus catatan manual), menerbitkan satuan/massal (`POST /payslips/publish` dengan guard draft), serta mengunduh ringkasan PDF.
  - Karyawan dapat membuka slip yang telah terbit dari tab **Slip** atau pintasan di **Profil** (`/m/profil`, kini juga dilengkapi pintasan ke `/m/ess`), berpindah bulan, dan mengunduh PDF.
- **Proxy, Popover Sidebar, & Pengujian:**
  - `apiProxy.ts` membuka modul `leave-types`, `leave-requests` (termasuk `letter.pdf`), `compensations`, dan `payslips`.
  - Popover menu profil di `AdminDesktopShell.tsx` diperbaiki agar tetap lebar (`w-60`) saat sidebar diminimalkan, memakai ref terpisah antara desktop & mobile drawer, serta otomatis menutup pada tombol `Escape`, perpindahan rute, dan collapse sidebar.
  - Menambahkan suite E2E `05-interactive-flows.spec.ts` dan `06-hr-payroll.spec.ts` (proyek `e2e-interactive`) serta memperbarui `01..04` dan `auth.setup.ts` (pesan error HTTP eksplisit saat login gagal).
  - Verifikasi terakhir setelah perbaikan audit: `tsc --noEmit` lulus (0 error), Vitest `35 passed` (4 file), dan Playwright `--project=e2e-interactive` `8 passed` (`30.1s`).

---

## [2026-12-12] — Credential dan Sesi melalui BFF

- Mengganti persistensi token localStorage dengan cookie HttpOnly melalui Next.js
  Route Handler; token tidak dikembalikan dalam JSON browser.
- Menambahkan pemeriksaan CSRF Origin, Secure host cookies pada produksi,
  no-store, batas request proxy, dan penyaringan header ke Go.
- Menjaga rotasi/logout dengan Web Locks, bootstrap profil dari API, serta
  pemberitahuan antar-tab tanpa credential; kegagalan logout ditampilkan.
- Menyaring credential dalam draft secara rekursif, menonaktifkan persistensi
  Supabase lama, dan menghapus password E2E bawaan.
- Menyesuaikan Origin development dengan header Host agar akses localhost,
  127.0.0.1, dan IP LAN tidak ditolak saat Next.js bind ke 0.0.0.0; Origin asing,
  kosong/null, port berbeda, dan forwarded-host palsu tetap ditolak.
- Login memakai email terdaftar; password dikosongkan setelah percobaan dan
  tujuan redirect dibatasi ke rute internal sesuai role.
- Menambahkan HSTS produksi, fallback logout access kedaluwarsa, parser error
  yang toleran terhadap envelope tidak lengkap, dan penyertaan Route Handler .ts
  dalam typecheck.
- Menyelaraskan seluruh panduan frontend terkait: arsitektur, walkthrough,
  pemakaian non-IT, running lintas perangkat/tanpa make, pemetaan migrasi,
  roadmap, relasi fitur, checklist QA, dan automation plan.
- Validasi terakhir: 33 test / 4 file Vitest aktif serta typecheck FE lulus sesudah
  perbaikan Origin. Build Webpack lulus sebelum perbaikan Origin; Turbopack
  terhalang sandbox. E2E live dan test Go tidak dijalankan untuk perubahan FE ini.
- Produksi wajib mengatur APP_ORIGIN HTTPS dan ingress tepercaya. Detail kontrak,
  konfigurasi, serta pekerjaan backend ada di FRONTEND_ARCHITECTURE.md bagian 6.

---

## [2026-12-12] — UX Mobile, Dialog Konfirmasi, Reset Form Satker, & Automation Suite

### Changed & Added
- **Mobile Shell (`src/layouts/EmployeeMobileShell.tsx`):** Menghapus topbar `<header>` pada tampilan mobile beserta query `/satkers` yang tidak terpakai; bottom nav, desktop nav, dan `ConnectionBanner` tetap dipertahankan.
- **Form Satker (`src/views/admin/RegionsGeofencingPage.tsx`):** Menambahkan tombol **Reset** input form Satker dan menyelaraskan `limit: 100` pada query `/satkers`.
- **Manajemen Shift (`src/features/admin-ops/ShiftsTabPanel.tsx`):** Menambahkan aksi **Nonaktifkan/Aktifkan** (`PUT /shifts/{id}`) serta tombol **Hapus** (`DELETE /shifts/{id}`) lengkap dengan dialog konfirmasi `<Modal>` dan peringatan apabila endpoint `DELETE /shifts/{id}` belum tersedia di API backend.
- **Dialog Konfirmasi Aksi:** Menambahkan modal konfirmasi pada aksi **Setujui/Tolak** pendaftar (`RegistrationVerifyTabPanel.tsx`), **Keluar** di `AdminDesktopShell.tsx`, dan **Keluar** di `ProfilePage.tsx`.
- **Absensi Mobile (`src/views/mobile/AttendanceHomePage.tsx`):** Menambahkan fallback GPS `enableHighAccuracy: false` saat `POSITION_UNAVAILABLE` (`CoreLocation kCLErrorLocationUnknown`), serta menampilkan banner penjelasan & tombol `Absen Belum Tersedia` ketika `can_clock_in` & `can_clock_out` bernilai `false`.
- **Automation Testing & CI:** Menambahkan konfigurasi Vitest + RTL (`happy-dom`, `wave0-core.test.tsx`, `wave1-auth-components.test.tsx`), Playwright E2E per role (`e2e-auth-rbac`, `e2e-employee`, `e2e-hrd`, `e2e-super-admin`), atribut `data-testid`, update `apps/web/tsconfig.json`, `.gitignore` (`apps/web/e2e/.auth/`), serta `.github/workflows/ci.yml`.

---

## [2026-12-11] — Sinkronisasi Penuh Tahap 1, Stabilitas Sesi, & UX

### Fixed
- **Next.js App vs Pages Router Conflict:** Memindahkan `apps/web/src/pages/` menjadi `apps/web/src/views/` serta memperbarui import di `src/routes.tsx` dan `src/__tests__/pages-render.test.tsx` agar `next dev` berjalan normal tanpa error `` `pages` and `app` directories should be under the same folder ``.
- **Koneksi Proxy Backend:** Menyelaraskan `API_ORIGIN=http://localhost:8080` pada `apps/web/.env` agar Next.js rewrite `/api/v1/*` mengarah ke `hris-attendance-api`.
- **State Login Expired & Keamanan Sesi (`src/core/auth/AuthContext.tsx`):**
  - Menahan `isAuthenticated`, `isAdmin`, `isSuperAdmin`, `isBranchAdmin`, `isEmployee`, dan `hasRole` bernilai `false` selama `isLoading` atau ketika `session.expires_at` sudah kedaluwarsa.
  - Membersihkan `localStorage` dan cache React Query (`queryClient.clear()`) secara otomatis saat refresh token gagal (`400`/`401`/`403`/`404`), `/auth/me` ditolak (`401`/`403`), atau saat logout.
  - Menambahkan auto-refresh proaktif 60 detik sebelum token kedaluwarsa dan sinkronisasi antar-tab via `storage` event.
- **Kontras Teks Tombol (`src/lib/cn.ts`, `src/components/ui/Button.tsx`, `tailwind.config.ts`):**
  - Mengonfigurasi `extendTailwindMerge` di `cn.ts` untuk mengenali token `fontSize` kustom (`text-label-md`, `text-label-lg`, `text-body-sm`, dll.) agar `tailwind-merge` tidak lagi menghapus class warna teks (`text-on-primary`, `text-on-accent`) pada tombol `dark` dan `primary`.
  - Memperjelas kontras tombol nonaktif (`disabled-text: #475569` dan `disabled:border-border`).
- **Halaman Absensi Mobile (`/m/absen`, `/m/riwayat`, `/m/profil`):**
  - Menghapus request 404 ke `/attendances/server-time`, `/employee-shifts`, `/deductions/monthly`, dan `/storage/signed-url`.
  - Menghubungkan `AttendanceHomePage.tsx` langsung ke `GET /attendances/today` (`TodayAttendanceData`): membaca `satker`, `active_shift`, `available_shifts`, `is_location_locked`, `is_shift_locked`, `is_holiday`, `holiday_name`, serta `can_clock_in` / `can_clock_out`.
  - Menambahkan dropdown **Pilih Shift** saat `!is_shift_locked`, filter mode `WFH` sesuai `satker.config.allow_wfh`, dan pelonggaran radius geofence untuk mode `WFH` / `BUSINESS_TRIP`.
  - Memperbaiki parameter filter `GET /attendances` di `AttendanceHistoryPage.tsx` (`start_date`, `end_date`, `limit`), menghitung estimasi denda keterlambatan dari `fine_amount_idr`, serta melengkapi detail modal (shift, denda, status koreksi, dan selfie presigned URL).
  - Menyelaraskan `ProfilePage.tsx` dengan `GET /auth/me` Go backend (`nik`, `satker`, `position`, `default_shift`, `is_location_locked`, `join_date`, `account_status`).
- **Halaman Rekap & Dashboard Admin (`DashboardPage.tsx`, `AttendanceRecapPage.tsx`):**
  - Membuat adapter `src/features/admin-ops/attendanceAdapter.ts` untuk menormalisasi `AttendanceDTO` Go backend (`user_id`, `employee_name`, `employee_code`, `satker_name`, `shift_name`, `clock_in_selfie_url`, status uppercase, denda, mode kerja) dan format koreksi RFC3339.
  - Memperbaiki `SelfieInspectionModal.tsx` agar langsung menggunakan presigned URL dari Go backend, serta `AttendanceCorrectionModal.tsx` agar mengirim payload `CorrectionRequest` Go backend.
  - Memperbaiki tampilan `NIK / Kode` di Dashboard dan Rekap (Log Harian & Matriks Bulanan) dengan fallback reaktif ke `employeesMap`.
  - Mengecualikan akun `SUPER_ADMIN` dan `HRD` dari KPI Karyawan Aktif, peringatan kontrak, dan tabel Matriks Bulanan (`role: 'EMPLOYEE'`).
  - Memperbaiki `limit: 200` menjadi `limit: 100` (`MAX_PAGE_SIZE`) pada query `/satkers` dan export Dashboard.
  - Menambahkan kolom **Denda** pada Tab Matriks Bulanan dan badge **Mode Kerja / Denda** pada Tab Log Harian.
- **Penanggalan Timezone Lokal (`src/features/admin-ops/format.ts`):**
  - Menambahkan `getLocalTodayIso(timeZone)` dan `getLocalMonthYear(timeZone)` berbasis `toLocalDateString`, menggantikan seluruh `toISOString().slice(0, 10)` (UTC) pada datepicker dan form default.

### Security & Access Control
- Menambahkan `<RequireRole roles={['employee']}>` pada rute `/m/*` di `src/routes.tsx` sehingga admin tidak dapat mengakses shell karyawan.
- Menolak role tak dikenal pada `mapV2Role()` di `AuthContext.tsx` dan memetakan role `HRD` → `Admin Wilayah` pada daftar karyawan di `EmployeesShiftsPage.tsx`.
