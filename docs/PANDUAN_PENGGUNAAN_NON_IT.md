# Panduan Penggunaan Aplikasi Yudha Nusantara HRIS (Non-IT / Pengguna & Klien)

Panduan ini disusun untuk memudahkan **Karyawan**, **HRD Wilayah**, dan **Admin** dalam menggunakan sistem absensi dan HRIS sehari-hari (diperbarui mengikuti pembaruan Wave 7A–7D).

---

## 1. Masuk (Login) & Pendaftaran Akun

### A. Login
1. Buka alamat aplikasi di browser.
2. Masukkan **Email terdaftar** dan **Kata Sandi**, lalu klik **Masuk**.
3. Sistem akan otomatis mengarahkan Anda ke halaman sesuai peran:
   - **Karyawan:** masuk ke halaman Absen Harian (`/m/absen`).
   - **HRD / Admin:** masuk ke Dashboard Admin (`/admin/dashboard`).
4. Sistem memperpanjang sesi secara otomatis selama masih valid. Jika sesi berakhir, Anda akan diminta masuk ulang.

### B. Keluar dengan Aman
1. Karyawan membuka **Profil**; HRD dan Admin membuka menu akun di sidebar.
2. Pilih **Keluar** dan konfirmasi. Tunggu hingga kembali ke halaman login.

### C. Pendaftaran Mandiri Karyawan Baru (Jika Dibuka oleh HRD)
1. Pada halaman Login, klik **Daftar Akun Baru**.
2. Isi **NIK** (tanpa spasi), **Nama Lengkap**, **Email**, **Nomor HP**, **Satker**, **Jabatan**, dan **Kata Sandi**.
3. Anda juga dapat mengisi data rekening opsional: **Nama Bank**, **Nomor Rekening** (6–32 digit), dan **Nama Pemilik Rekening**.
4. Setelah mengirim pendaftaran, akun berstatus **Menunggu Persetujuan** hingga diverifikasi oleh HRD/Admin (kecuali jika verifikasi HRD dinonaktifkan oleh Admin).

---

## 2. Panduan untuk Karyawan

### A. Melakukan Absen Masuk & Pulang (`/m/absen`)
1. Pastikan izin **GPS (Lokasi)** dan **Kamera Depan** pada HP/browser aktif.
2. Periksa **Jam & Tanggal**, **Jadwal Shift**, dan **Status Lokasi** (hijau = dalam radius).
3. Pilih **Mode Kerja** (`WFO`, `WFH` sesuai kebijakan hari WFH Satker, atau `Dinas Luar`).
   - Jika Satker membatasi WFH hanya pada hari tertentu (misalnya khusus Jumat), opsi WFH otomatis menyesuaikan hari aktif dan menampilkan keterangannya.
   - Pada jadwal **Lepas Shift (Dihitung Masuk)**, sistem menampilkan keterangan bahwa hari tersebut tetap dihitung masuk tanpa perlu absen.
4. Tekan **Buka Kamera** saat siap mengambil selfie, arahkan wajah ke bingkai, lalu tekan **Absen Masuk Sekarang** / **Absen Pulang Sekarang** dan konfirmasi **Kirim Absensi**.
5. Jika tombol absen sedang tidak aktif (misalnya di luar jam absen), tombol tetap bisa diklik untuk melihat penjelasan alasannya.

### B. Beranda & Riwayat Kehadiran (`/m/riwayat`)
1. Gunakan tombol panah **<** dan **>** untuk berpindah bulan.
2. Pantau ringkasan **Hadir & Jam Kerja**, **Terlambat**, estimasi denda, serta **Leaderboard Kepatuhan** di bagian bawah.
3. Ketuk salah satu baris tanggal untuk melihat detail jam masuk/pulang, lokasi, dan foto selfie. *(Counter jumlah hari libur & sisa kuota cuti disembunyikan dari tampilan karyawan sesuai kebijakan).*

### C. Laporan Harian Kegiatan (`/m/laporan`)
1. Klik **Buat** untuk membuat **Draft** laporan kegiatan pada tanggal aktif.
2. Di dalam Draft, Anda dapat memperbarui **Ringkasan Kegiatan** dan menambahkan kegiatan beserta **multi-foto** (hingga **5 foto sekaligus** untuk 1 kegiatan).
3. Selama berstatus **Draft**, foto satuan maupun item kegiatan masih dapat dihapus/diubah.
4. Setelah seluruh dokumentasi lengkap, klik **Kirim Laporan** agar laporan terkunci final dan masuk perhitungan kepatuhan.

### D. Mengajukan Cuti & Sakit — ESS (`/m/ess`)
1. Klik **Ajukan Baru**, pilih kategori (**Cuti / Izin** atau **Sakit**), tentukan rentang tanggal, dan isi alasan (minimal 5 karakter).
2. Untuk pengajuan **Sakit**, lampiran surat dokter **tidak wajib di awal**. Jika belum melampirkan, tombol **Lengkapi Surat Sakit** tersedia khusus pada **hari kalender yang sama** (otomatis terkunci setelah berganti hari).
3. Selama status masih **Menunggu HRD**, Anda dapat menekan **Ubah** atau **Batalkan**.
4. Setelah pengajuan Cuti berstatus **Disetujui**, klik **Surat Cuti (PDF)** untuk mengunduh surat cuti resmi.

### E. Slip Gaji (`/m/slip`)
1. Gunakan tombol **<** dan **>** untuk berpindah bulan periode.
2. Slip yang sudah diterbitkan HRD menampilkan **Gaji Bersih**, ringkasan kehadiran, rincian pendapatan, rincian potongan (baris BPJS karyawan tidak ditampilkan bila Rp 0), serta kartu **Rekening Transfer** (Bank, No. Rekening, Atas Nama).
3. Klik **Unduh Slip Gaji (PDF)** untuk menyimpan PDF berlogo lengkap perusahaan dan TTD digital pengesahan.

### F. Profil & Rekening Mandiri (`/m/profil`)
- Periksa identitas, penempatan Satker, jadwal default, dan status akun.
- Klik **Ubah** / **Atur** pada baris **No. Telepon** atau **Rekening Bank** untuk memperbarui **Nomor HP**, **Nama Bank**, **Nomor Rekening**, dan **Nama Pemilik Rekening** secara mandiri (dapat dikosongkan untuk menghapus data rekening lama).

---

## 3. Panduan untuk HRD & Admin

### A. Dashboard Harian (`/admin/dashboard`)
- Pantau ringkasan kehadiran harian, grafik komposisi & tren 7 hari, antrean tinjauan/ESS, serta **Top 3 Leaderboard Kepatuhan** (sesuai filter Satker & tanggal aktif).

### B. Wilayah, Geofencing, Hari Libur, Jabatan & Backup (`/admin/wilayah`)
1. **Satker & Geofencing:** Kelola titik koordinat, radius, zona waktu, tombol **Auto-Generate** kode Satker, kebijakan **Izinkan WFH** beserta **Hari Boleh WFH** (misalnya khusus Jumat), serta editor **Tier Denda Terlambat** (mendukung rentang terbuka `∞` pada tier terakhir + **Simulasi Telat**).
2. **Kalender Hari Libur:** Lihat hari libur nasional dan kelola hari libur khusus Satker.
3. **Master Jabatan:** Kelola jabatan beserta tombol **Auto-Generate** kode jabatan.
4. **Backup Sistem *(Admin)*:** Pantau status cadangan Database & Media Storage serta jalankan backup manual bila layanan backup server aktif.

### C. Karyawan, Shift, & Verifikasi (`/admin/karyawan`)
1. **Direktori Karyawan:**
   - Tambah/Edit karyawan (termasuk tombol **Auto-Generate** kode karyawan serta input **Nama Bank**, **Nomor Rekening**, dan **Nama Pemilik Rekening**) atau gunakan **Import Massal (.xlsx)**.
   - Pantau kolom **Kelengkapan** (`Lengkap` / `Kurang N`) dan gunakan centang **Hanya Belum Lengkap** untuk menyaring profil yang perlu dilengkapi.
   - **Akun Nonaktif** kini tampil di daftar (bisa difilter *Nonaktif*) dan dapat diaktifkan kembali lewat tombol **Aktifkan**.
2. **Master Shift & Jadwal:**
   - Kelola Master Shift (dengan tombol **Auto-Generate** kode shift & opsi **Lepas Shift**), atur Shift Default, **Jadwal Mingguan**, dan **Pengecualian Tanggal**.
   - Pilih **Lepas Shift (Dihitung Masuk)** pada Jadwal Mingguan atau Override Tanggal untuk pegawai seperti satpam agar hari lepas shift bertanda **Lepas Shift (L)** dan tetap dihitung masuk tanpa Alpha/potongan.
3. **Verifikasi & Registrasi:** Cari pendaftar, setujui/tolak antrean pendaftaran mandiri, dan atur jendela registrasi.

### D. Rekap Absensi & Koreksi Manual (`/admin/rekap`)
- **Log Harian:** Foto selfie Masuk & Pulang langsung tampil di tabel (klik untuk zoom/inspeksi), filter **Perlu Tinjauan HRD**, serta panel **Koreksi Manual** inline.
- **Matriks Bulanan:** Pantau grid tanggal 1–31 per karyawan dan unduh **Export Excel (.xlsx)** atau **Export PDF**.

### E. Laporan Harian Admin (`/admin/laporan`)
- Klik **Detail** untuk melihat ringkasan, galeri multi-foto per kegiatan (klik foto untuk zoom *lightbox*), dan unduh PDF laporan.

### F. Pengajuan ESS (`/admin/ess`)
- Klik baris tabel mana saja untuk membuka **Detail Pengajuan ESS**.
- Proses persetujuan berjenjang (**HRD → Admin** untuk Cuti; final di HRD untuk Sakit), unduh **Surat Cuti (PDF)** tanpa alamat Satker, atau cabut persetujuan bila dibatalkan.

### G. Kompensasi & BPJS (`/admin/potongan`)
- Atur **Gaji Pokok**, **Tunjangan Tetap**, serta **BPJS Kesehatan & TK Perusahaan** *(porsi BPJS karyawan sudah dihapus / Rp 0)*.
- Import massal mendukung template baru **8 kolom** maupun template lama **10 kolom**.

### H. Slip Gaji & TTD Digital (`/admin/kasbon-slip`)
1. Klik **TTD Digital** untuk mengatur 1 tanda tangan global perusahaan (gambar langsung di canvas atau unggah PNG transparan maks. 500 KB + nama & jabatan penandatangan).
2. Klik **Generate Draft** untuk menghitung slip periode berjalan.
3. Pada slip **Draft**, klik **Ubah Draft** untuk menyesuaikan potongan manual maupun **Override Potongan Sistem** (Denda Telat & Alpha, wajib isi alasan) dengan pratinjau *Gaji Bersih* realtime sebelum diterbitkan.
4. Klik **Terbitkan** (satuan/massal) untuk mengunci slip final, cetak **PDF** (berlogo lengkap + TTD digital + rekening + tanpa TTD terima karyawan), atau klik **Export Excel** (termasuk kolom Bank, No. Rekening, dan Nama Pemilik Rekening).
