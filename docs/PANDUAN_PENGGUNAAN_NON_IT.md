# Panduan Penggunaan Aplikasi AbsensiPro HRIS (Non-IT / Pengguna & Klien)

Panduan ini disusun untuk memudahkan **Karyawan**, **HRD Wilayah**, dan **Super Admin** dalam menggunakan sistem absensi sehari-hari.

---

## 1. Masuk (Login) & Pendaftaran Akun

### A. Login
1. Buka alamat aplikasi di browser.
2. Masukkan **Email terdaftar** dan **Kata Sandi**, lalu klik **Masuk**.
3. Sistem akan otomatis mengarahkan Anda ke halaman sesuai peran:
   - **Karyawan:** masuk ke halaman Absen Harian.
   - **HRD / Super Admin:** masuk ke Dashboard Admin.
4. Sistem memperpanjang sesi secara otomatis selama sesi masih valid. Jika sesi tidak dapat diperpanjang, Anda diminta login ulang. Setelah pembaruan keamanan ini, pengguna sesi lama perlu login sekali lagi.
5. Kolom kata sandi dikosongkan setelah percobaan masuk. NIK tetap dipakai untuk identitas dan pendaftaran, bukan sebagai isian login.

### B. Keluar dengan Aman
1. Karyawan membuka **Profil**; HRD dan Super Admin membuka menu akun di sidebar.
2. Pilih **Keluar** dan konfirmasi. Tunggu hingga kembali ke halaman login.
3. Jika muncul **Gagal keluar**, sesi belum berhasil dicabut. Periksa koneksi lalu coba lagi, terutama pada perangkat bersama. Menutup tab bukan pengganti logout.

### C. Pendaftaran Mandiri Karyawan Baru (Jika Dibuka oleh HRD)
1. Pada halaman Login, klik **Daftar Akun Baru** (jika tersedia).
2. Isi **NIK**, **Nama Lengkap**, **Email**, **No. HP**, **Password**, **Satker/Lokasi**, dan **Jabatan**.
3. Setelah mengirim pendaftaran, akun berstatus **Menunggu Persetujuan**. Anda baru dapat login setelah disetujui oleh HRD atau Super Admin.

---

## 2. Panduan untuk Karyawan

### A. Melakukan Absen Masuk & Pulang
1. Pastikan **GPS (Lokasi)** dan **Kamera Depan** pada HP/browser sudah diizinkan.
2. Pada halaman **Absen**, periksa:
   - **Jam & Tanggal** serta **Jadwal Shift** Anda hari ini.
   - **Status Lokasi:** Pastikan tertulis **Dalam Radius Lokasi Kerja** (hijau). Jika di luar radius, absen WFO tidak dapat dilakukan kecuali akun Anda memiliki izin lokasi fleksibel atau sedang memilih mode **WFH** / **Dinas Luar**.
3. Pilih **Mode Kerja** (`WFO`, `WFH` jika diizinkan Satker, atau `Dinas Luar`). Jika Anda diberi akses memilih shift, pilih shift yang sesuai pada kolom **Pilih Shift**.
4. Arahkan wajah ke bingkai kamera, lalu tekan **Absen Masuk Sekarang** (atau **Absen Pulang Sekarang** saat pulang).
5. Periksa pratinjau foto selfie, lalu klik **Kirim Absensi**.

### B. Melihat Riwayat & Denda
1. Buka menu **Riwayat** di bagian bawah layar.
2. Gunakan tombol panah **<** dan **>** di bagian atas untuk berpindah bulan.
3. Anda dapat melihat ringkasan **Hadir**, **Terlambat**, **Izin/Cuti**, dan **Estimasi Denda Telat**.
4. Ketuk salah satu tanggal untuk melihat detail jam masuk/pulang, shift, nominal denda, serta foto selfie.

### C. Melihat Profil
- Buka menu **Profil** untuk memeriksa **NIK/Kode**, **Jabatan**, **Satker/Lokasi**, **Zona Waktu**, **Shift Default**, **Tanggal Bergabung**, dan status akun Anda.

---

## 3. Panduan untuk HRD & Super Admin

### A. Dashboard Harian
1. Gunakan pemilih **Wilayah (Satker)** di bagian atas (khusus Super Admin; HRD otomatis terkunci pada Satkernya) dan **Pemilih Tanggal** di kanan atas.
2. Pantau 5 indikator utama: **Karyawan Aktif**, **Hadir Hari Ini**, **Terlambat**, **Belum Absen**, dan **Luar Radius**.
3. Klik **Lihat** pada tabel feed untuk memeriksa foto selfie dan titik GPS karyawan, atau klik **Export Excel / PDF** untuk mengunduh laporan harian.

### B. Mengelola Wilayah / Satker *(Super Admin)*
1. Buka menu **Wilayah & Geofencing**.
2. Tambah atau edit Satker: isi nama, kode, zona waktu (`WIB`/`WITA`/`WIT`), titik koordinat peta, dan radius (meter).
3. Atur kebijakan per Satker: wajib selfie, izinkan WFH, izinkan pulang cepat, toleransi terlambat, dan tingkatan denda keterlambatan.

### C. Mengelola Karyawan, Verifikasi, & Shift
1. Buka menu **Karyawan & Shift**:
   - **Tab Karyawan:** Tambah karyawan baru, ubah data/Satker/jabatan, reset password, atau nonaktifkan karyawan.
   - **Tab Kelola Shift & Jadwal:** Buat jam shift (termasuk shift malam lintas hari), atur shift default karyawan, jadwal mingguan (Senin–Minggu), **Override / Hari Off** untuk tanggal tertentu, serta daftar hari libur nasional/Satker.
   - **Tab Verifikasi Pendaftar:** Setujui atau tolak pendaftar baru, serta buka/tutup masa pendaftaran mandiri.

### D. Rekap Absensi & Koreksi Manual
1. Buka menu **Rekap Absensi**.
2. **Tab Log Harian:**
   - Filter berdasarkan rentang tanggal, Satker, dan Status.
   - Klik **Selfie** untuk memeriksa foto & akurasi GPS, atau klik **Koreksi** untuk memperbaiki jam masuk/pulang dan status (wajib mengisi alasan koreksi; perubahan tercatat otomatis di log audit).
3. **Tab Matriks Bulanan:**
   - Pilih Bulan, Tahun, dan Satker untuk melihat rekap total **Hadir**, **Telat**, **Izin/Cuti**, **Alpha**, **Denda**, **Kehadiran (%)**, serta grid status tanggal **1–31**.
   - Klik kotak tanggal mana saja pada grid untuk langsung melakukan koreksi pada tanggal tersebut.
   - Klik **Export Excel** atau **Export PDF** untuk mengunduh laporan bulanan.

---

## 4. Tanya Jawab Singkat (Kendala Umum)

- **Lokasi terdeteksi di luar radius padahal sudah di kantor:** Tekan ikon target GPS untuk memuat ulang koordinat, atau pindah sebentar ke area terbuka agar akurasi GPS membaik (batas maksimal akurasi 100m).
- **Kamera tidak muncul:** Pastikan izin kamera di browser tidak diblokir dan kamera tidak sedang dipakai aplikasi lain, lalu klik **Aktifkan Ulang Kamera**.
- **Menu tertentu menampilkan pesan "Tahap 2 / Belum Tersedia":** Fitur Cuti (ESS), Slip Gaji, Potongan Bulanan, dan Audit Log sedang dalam tahap pengembangan lanjutan di sisi server.
