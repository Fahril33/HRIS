# Rencana Pembagian Tugas FE & BE — Pembaruan Fitur HRIS

Tanggal: 30 Desember 2026  
Referensi batas pekerjaan: `AGENTS.md` (Frontend di `apps/web/` & `packages/shared/`; Backend di `hris-attendance-api/`).

---

## Ringkasan Cepat

Dokumen ini membagi seluruh kebutuhan dari brief fitur ke dalam:
1. **Tugas FE Mandiri** — dapat langsung dikerjakan tanpa menunggu perubahan API Backend.
2. **Tugas Kolaborasi (BE → FE)** — membutuhkan perubahan skema/kontrak API Backend terlebih dahulu sebelum integrasi Frontend.
3. **Tugas BE / Infrastruktur Utama** — backup sistem menyeluruh (*all cases*).
4. **Urutan Eksekusi (Wave 1–3)** — agar FE dan BE dapat berjalan paralel tanpa saling memblokir.

---

## A. Tugas FE Mandiri (Langsung Eksekusi, 0 Ketergantungan BE)

| No | Fitur / Perbaikan | Lokasi Utama FE | Status |
| :--- | :--- | :--- | :--- |
| 1 | **Foto selfie langsung di tabel riwayat absen** (`loading="lazy"`, fallback placeholder, klik untuk zoom/inspeksi) | `apps/web/src/views/admin/AttendanceRecapPage.tsx` | `[x]` |
| 2 | **Tombol Auto-Generate kode** (karyawan, shift, satker/wilayah, jabatan) dengan format deterministik + tetap validasi unik di server | `EmployeeFormModal.tsx`, `ShiftsTabPanel.tsx`, `RegionsGeofencingPage.tsx`, `PositionsTabPanel.tsx` | `[x]` |
| 3 | **Rapikan menu Verifikasi dan Shift** (hierarki header, pencarian antrean, spacing, konsistensi tabel/panel) | `RegistrationVerifyTabPanel.tsx`, `EmployeesShiftsPage.tsx` | `[x]` |
| 4 | **Disable/sembunyikan counter jumlah hari libur & count/kuota cuti** di tampilan user (`EMPLOYEE`) | `AttendanceHistoryPage.tsx`, `EssRequestPage.tsx`, `DailyAttendanceLogSection.tsx` | `[x]` |
| 5 | **Perbaiki tampilan modal detail laporan harian** (grid metadata, ringkasan rapi, galeri foto + klik-zoom lightbox siap multi-foto) | `DailyReportsAdminPage.tsx`, `DailyReportsPage.tsx` | `[x]` |
| 6 | **Tabel pengajuan ESS bisa diklik barisnya untuk buka detail** (`cursor-pointer`, `stopPropagation` pada tombol aksi) | `EssApprovalsPage.tsx` | `[x]` |
| 7 | **Hapus blok TTD Terima (Karyawan)** dari seluruh dokumen PDF Slip Gaji | `apps/web/src/features/documents/payrollReports.ts` | `[x]` |
| 8 | **Form pengaturan Tier Denda Terlambat di halaman Wilayah & Geofence** (menggunakan kontrak `SatkerConfig.late_fine_tiers` yang sudah tersedia + validasi rentang anti-overlap) | `apps/web/src/views/admin/RegionsGeofencingPage.tsx` | `[x]` |
| 9 | **Status kelengkapan data pada daftar pegawai *(tahap 1 client-side)*** (badge `Lengkap` / `Kurang N` + tooltip rincian field kosong) | `apps/web/src/views/admin/EmployeesShiftsPage.tsx` | `[x]` |

---

## B. Tugas Kolaborasi (Kontrak BE → Integrasi FE)

### 1. Akun, Registrasi & Direktori Pegawai

#### 1.1 Nomor Rekening Pegawai (`bank_account_number`, opsional `bank_name`)
- **Backend:**
  - [ ] Tambah kolom `bank_account_number` (dan opsional `bank_name`) pada tabel `users`.
  - [ ] Terima field di `POST /api/v1/auth/register`, `POST /api/v1/employees`, `PATCH /api/v1/employees/{id}`, `PATCH /api/v1/auth/me`, dan `POST /api/v1/employees/import`.
  - [ ] Ekspos field pada `GET /api/v1/auth/me`, `GET /api/v1/employees`, dan simpan sebagai snapshot pada `payslips` (`GET /api/v1/payslips`).
- **Frontend:**
  - [x] Tambah input nomor rekening (validasi angka/format bersih) pada `RegisterPage.tsx`, `EmployeeFormModal.tsx`, `ProfilePage.tsx`, serta template & validator `BulkImportModal.tsx` / `employeeImportPreview.ts`.
  - [x] Tampilkan **No. Rekening** pada detail slip gaji, dokumen PDF (`payrollReports.ts`, `payslipPdf.ts`), dan export Excel slip gaji.

#### 1.2 Bug: Akun Nonaktif Tidak Tampil di Daftar Pegawai
> **Temuan Audit FE:** `EmployeesShiftsPage.tsx` sudah memiliki default `statusFilter = 'all'` (mengirim `account_status: undefined`) dan opsi `{ value: 'INACTIVE', label: 'Nonaktif' }`.
- **Backend:**
  - [ ] Periksa query `GET /api/v1/employees` agar tidak mem-filter `is_active = true` secara hardcoded saat `account_status` kosong (`all`) atau `INACTIVE`.
  - [ ] Konfirmasi nilai enum status nonaktif yang konsisten (`INACTIVE` vs `DEACTIVATED` / `SUSPENDED`) dan dukung reaktivasi akun bila diperlukan.
- **Frontend:**
  - [x] Sinkronkan enum status jika BE memakai nama berbeda, pastikan badge *Nonaktif* terlihat jelas, dan tampilkan aksi aktifkan kembali bila tersedia.

#### 1.3 Kelengkapan Data Pegawai (Tahap 2 Server-Side — Disarankan)
- **Backend:**
  - [ ] Tambah field terhitung `profile_completeness_pct` & `missing_fields: string[]` pada `GET /api/v1/employees` serta filter `?incomplete_only=true` agar akurat lintas pagination.
- **Frontend:**
  - [x] Sambungkan filter kelengkapan data pada `EmployeesShiftsPage.tsx` ke query server.

---

### 2. Absensi, Shift & Geofence

#### 2.1 Rentang Denda per Durasi Keterlambatan (`late_fine_tiers`)
- **Backend:**
  - [ ] Validasi `SatkerConfig.late_fine_tiers` menolak rentang menit yang tumpang tindih (*overlapping*) dan mendukung rentang terbuka di tier terakhir (`max_minutes: null` untuk `> X menit`).
  - [ ] Pastikan engine absensi & generate slip gaji menghitung denda keterlambatan persis mengikuti tier aktif Satker.
- **Frontend:**
  - [x] Pastikan editor tier di `RegionsGeofencingPage.tsx` mendukung rentang `min–max` (termasuk batas atas terbuka) beserta simulasi contoh durasi keterlambatan.

#### 2.2 Custom Hari Boleh WFH per Satker (Mis. Khusus Hari Jumat)
- **Backend:**
  - [ ] Tambah field `wfh_allowed_days: number[]` (ISO weekday `1..7`, kosong/null = semua hari saat `allow_wfh = true`; mis. `[5]` = khusus Jumat) di `SatkerConfig`.
  - [ ] Validasi pada `POST /api/v1/attendances/clock-in`: tolak `WFH` di luar hari yang diizinkan (`400 WFH_NOT_ALLOWED_TODAY`).
  - [ ] Kirim flag `can_wfh_today: boolean` dan `wfh_allowed_days` pada `GET /api/v1/attendances/today`.
- **Frontend:**
  - [x] Tambah pemilih hari (`Sen–Min`) pada pengaturan WFH di `RegionsGeofencingPage.tsx`.
  - [x] Di `AttendanceHomePage.tsx`, aktifkan/nonaktifkan opsi `WFH` berdasarkan `can_wfh_today` dan tampilkan keterangan hari WFH yang berlaku di Satker.

#### 2.3 Pola Shift Lepas (Mis. Satpam: Kerja → Hari Berikutnya Lepas Shift & Tetap Dihitung Masuk)
- **Backend:**
  - [ ] Tambah dukungan status/pola jadwal khusus `LEPAS_SHIFT` / `OFF_PAID` (atau pola rotasi kerja–lepas / shift panjang lintas hari) pada modul `shifts` & `employee_schedules`.
  - [ ] Pastikan perhitungan absensi harian, rekap bulanan, deteksi Alpha (`ABSENT`), denda, Leaderboard, dan Payroll menghitung hari `LEPAS_SHIFT` sebagai **hadir / tidak dikenai Alpha maupun potongan**.
- **Frontend:**
  - [x] Tambah opsi **Lepas Shift (Dihitung Masuk)** pada Master Shift, Jadwal Mingguan, dan Override Tanggal Khusus di `EmployeesShiftsPage.tsx`.
  - [x] Tampilkan status/badge `Lepas Shift` di `AttendanceRecapPage.tsx`, kalender & riwayat user, serta export Excel/PDF.

---

### 3. Laporan Harian & Pengajuan ESS

#### 3.1 Laporan Kegiatan Pegawai: Multi-Foto (>1 Foto/Kegiatan) + Simpan & Update Draft
- **Backend:**
  - [ ] Ubah relasi foto pada `daily_reports` dari tunggal (`photo_path`) menjadi multi-foto (`photos: [{ id, path, url }]`, mis. maks. 3–5 foto per laporan) + endpoint unggah/hapus foto per item.
  - [ ] Tambah status **`DRAFT`** dan **`SUBMITTED`** pada `daily_reports`:
    - Simpan draft (`POST /api/v1/daily-reports` dengan `status=DRAFT`)
    - Edit/update draft (`PATCH /api/v1/daily-reports/{id}`)
    - Finalisasi kirim (`POST /api/v1/daily-reports/{id}/submit`)
  - [ ] Pastikan laporan berstatus `DRAFT` **tidak** dihitung dalam skor Leaderboard dan metrik *Laporan Terkirim* di Dashboard.
- **Frontend:**
  - [x] Multi-upload foto dengan grid preview, kompresi client-side per foto, dan hapus foto satuan pada `DailyReportsPage.tsx`.
  - [x] Pisahkan aksi **Simpan Draft** (bisa diedit ulang) dan **Kirim Laporan** (final).
  - [x] Tampilkan galeri multi-foto + klik-zoom pada modal detail laporan harian di Admin & Karyawan.

#### 3.2 Surat Sakit Tidak Wajib di Awal (Boleh Menyusul di Hari yang Sama)
- **Backend:**
  - [ ] Longgarkan validasi `POST /api/v1/leave-requests` untuk tipe `SICK` agar lampiran surat sakit & detail bersifat opsional saat pengajuan awal.
  - [ ] Sediakan endpoint lengkapi/edit detail & lampiran susulan (`PATCH /api/v1/leave-requests/{id}` atau `POST /api/v1/leave-requests/{id}/attachment`) yang **dibatasi ketat hanya pada hari kalender yang sama** (timezone Satker) dan selama belum ditolak/dibatalkan.
- **Frontend:**
  - [x] Izinkan submit pengajuan sakit tanpa lampiran awal di `EssRequestPage.tsx`, tampilkan badge *"Detail/surat sakit menyusul — lengkapi hari ini"*.
  - [x] Tampilkan tombol **Lengkapi Surat Sakit** khusus di hari yang sama (otomatis terkunci setelah berganti hari).

#### 3.3 Surat Cuti: Hapus Alamat Satker & Konsistenkan Spacing Teks
- **Backend:**
  - [ ] Hapus baris alamat Satker dari template generator PDF `GET /api/v1/leave-requests/{id}/letter.pdf`.
  - [ ] Rapikan konsistensi margin, line-height, dan jarak antar paragraf/blok tanda tangan pada PDF surat cuti.
- **Frontend:**
  - [ ] Pastikan tampilan/preview terkait surat cuti di FE tidak menyertakan alamat Satker dan konsisten secara tipografi.

---

### 4. Kompensasi, Slip Gaji & Tanda Tangan Digital

#### 4.1 Hapus BPJS Kesehatan Karyawan & BPJS TK Karyawan
- **Backend:**
  - [ ] Hapus/nol-kan `bpjs_kesehatan_employee_idr` dan `bpjs_tk_employee_idr` dari rumus potongan slip gaji baru, validasi upsert kompensasi, dan parser `POST /api/v1/compensations/import`.
  - [ ] Pertahankan kompatibilitas data historis agar slip yang sudah terbit sebelumnya tidak berubah nilainya.
- **Frontend:**
  - [x] Hapus 2 input tersebut dari form `MonthlyDeductionsPage.tsx`, template `downloadCompensationTemplateXlsx`, validator `compensationImportPreview.ts`, tabel preview, modal detail slip gaji, serta export PDF/Excel.

#### 4.2 Edit Manual Potongan Tercatat Sistem Sebelum Slip Terbit
- **Backend:**
  - [ ] Perluas `PATCH /api/v1/payslips/{id}` (khusus status `DRAFT`) agar admin dapat mengedit/override potongan yang tercatat sistem (mis. denda keterlambatan/potongan otomatis) sebelum `publish`, dengan field alasan wajib (`override_reason`) + jejak nilai awal di audit log.
- **Frontend:**
  - [x] Perluas modal edit draft di `LoansPayslipsPage.tsx` agar admin dapat menyesuaikan potongan sistem maupun potongan manual sekaligus, lengkap dengan live preview *Take Home Pay* dan kolom alasan sebelum klik **Terbitkan**.

#### 4.3 Menu Penyimpanan Tanda Tangan (TTD) Digital untuk Slip Gaji
- **Backend:**
  - [ ] Sediakan endpoint penyimpanan TTD digital penandatangan slip (`GET/POST/DELETE /api/v1/settings/payslip-signature`, global atau per Satker): menyimpan gambar PNG transparan + `signer_name` + `signer_title`.
  - [ ] Sertakan URL/presigned TTD & nama/jabatan penandatangan pada response slip gaji atau endpoint settings.
- **Frontend:**
  - [x] Buat menu/panel **Tanda Tangan Digital** (canvas tanda tangan langsung + opsi upload PNG transparan + input nama & jabatan + preview).
  - [x] Render gambar TTD digital otomatis pada blok pengesahan PDF Slip Gaji (`payrollReports.ts`, `payslipPdf.ts`).

---

## C. Tugas Khusus BE / Infrastruktur — Backup System (All Cases)

- **Backend / DevOps (Utama):**
  - [ ] **Automated DB Backup:** `pg_dump` terjadwal (harian + retensi 7/30 hari), terkompresi & terenkripsi, diunggah ke *off-site object storage* terpisah dari VPS produksi.
  - [ ] **Automated File/Media Backup:** sinkronisasi/backup berkala seluruh objek storage (foto selfie absen, avatar, foto laporan harian, lampiran surat sakit, TTD digital) ke bucket cadangan.
  - [ ] **Integritas & Monitoring:** verifikasi checksum backup + notifikasi alert (Telegram/WhatsApp/Email) bila job backup gagal atau kapasitas disk menipis.
  - [ ] **Restore Drill & SOP:** skrip & dokumentasi pemulihan untuk seluruh kasus (hapus data tak sengaja, korupsi DB, migrasi gagal, atau kehilangan VPS).
  - [ ] *(Opsional)* Endpoint khusus Admin: `GET /api/v1/admin/backups` (riwayat & status) dan `POST /api/v1/admin/backups/trigger` (manual backup).
- **Frontend (Pendukung):**
  - [x] *(Jika endpoint tersedia)* Panel **Status & Riwayat Backup** khusus Admin di dashboard/pengaturan.
  - [x] Pastikan auto-draft lokal PWA dan export cadangan Excel/PDF tetap andal saat koneksi bermasalah.

---

## D. Urutan Eksekusi yang Disarankan (Wave)

| Wave | Fokus Backend (BE) | Fokus Frontend (FE) |
| :--- | :--- | :--- |
| **Wave 1 — Quick Wins** | • Fix bug akun nonaktif (`GET /employees`)<br>• Tambah `bank_account_number` di `users` & `payslips`<br>• Hapus BPJS karyawan dari kalkulasi & import<br>• Surat cuti PDF: hapus alamat Satker + rapikan spacing<br>• Setup automated backup DB & media VPS | • Eksekusi seluruh **9 item Bagian A** *(foto di tabel absen, auto-generate kode, rapikan Verifikasi & Shift, hide libur count user, modal detail laporan, klik baris ESS, hapus TTD terima slip, editor Tier Denda, badge kelengkapan data awal)* |
| **Wave 2 — Operasional & Payroll** | • Endpoint TTD Digital (`settings/payslip-signature`)<br>• Override potongan sistem pada draft slip (`PATCH /payslips/{id}`)<br>• Custom hari WFH (`wfh_allowed_days` & `can_wfh_today`)<br>• Validasi rentang `late_fine_tiers` | • Integrasi No. Rekening (register, form, import, slip)<br>• Hapus BPJS karyawan di UI & template/preview import<br>• Menu TTD Digital + embed di PDF slip<br>• Modal edit potongan sistem pada draft slip<br>• Konfigurasi hari WFH per Satker & validasi di `/m/absen` |
| **Wave 3 — Fitur Kompleks** | • Multi-foto + status `DRAFT`/`SUBMITTED` Laporan Harian<br>• Surat sakit susulan (batas hari yang sama)<br>• Pola **Lepas Shift (dihitung masuk)** di engine absen, denda, leaderboard, payroll<br>• Filter kelengkapan data server-side | • Multi-upload foto + Draft/Submit Laporan Harian<br>• Alur pengajuan sakit tanpa surat awal + unggah susulan di hari sama<br>• Pengaturan & tampilan status **Lepas Shift**<br>• Panel status backup *(bila endpoint tersedia)* |
