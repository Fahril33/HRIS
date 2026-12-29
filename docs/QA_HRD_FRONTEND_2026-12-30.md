# Hasil QA frontend HRD cabang

30 Desember 2026 · Chromium desktop · Data simulasi satu satker · localhost port 3001

**Keputusan sementara** — Pemeriksaan dasar antarmuka HRD lulus dengan satu temuan teks. Persetujuan rilis masih memerlukan uji integrasi lintas satker dan transaksi dengan akun uji.

## Hasil pengujian

| Pemeriksaan | Hasil | Bukti dan batas |
|---|---|---|
| Vitest frontend | 124 lulus dari 21 berkas | Cakupan seluruh frontend, termasuk tes di luar HRD |
| Navigasi HRD | Lulus | Sembilan tautan, menu profil saat sidebar diperkecil, Audit Log tidak tampil dan URL audit mengalihkan HRD. Rekrutmen tersembunyi dan halaman langsung berstatus nonaktif |
| Master dan absensi | Lulus | Tab hari libur, jabatan, shift, verifikasi, rekap harian dan bulanan. Tombol tambah jabatan dan pengaturan registrasi mandiri tidak tampil |
| ESS | Lulus | Filter awal PENDING_HRD aktif dan tombol tambah jenis cuti tidak tampil |
| Kompensasi dan slip | Lulus sebagian | Tombol impor tanpa file terkunci, tombol unduh templat dan buat slip terlihat. Tes edit kompensasi gagal pada teks bantuan |
| PDF laporan harian | Lulus | Skenario HRD saat akses foto diblokir |
| Leaderboard dan absensi mobile | Terbatas | URL diperiksa, isi dan transaksi belum diverifikasi |

Playwright menjalankan tiga skenario dengan respons API simulasi. Dua lulus dan satu gagal. Skenario navigasi memakai adaptasi sementara dari apps/web/e2e/03-hrd.spec.ts dengan mockApi dan identitas hrd dari 06-hr-payroll.spec.ts. Dua skenario lainnya berasal dari 06-hr-payroll.spec.ts. Kredensial E2E HRD tidak tersedia dalam lingkungan proses. Tidak ada transaksi ke data operasional.

## Temuan

### HRD-01 · Rendah · Nama peran pada bantuan kompensasi berbeda

Buka Kompensasi & BPJS sebagai HRD dengan data karyawan biasa dan SUPER_ADMIN. Periksa tombol Atur Kompensasi pada kedua baris. Tombol karyawan aktif dan tombol SUPER_ADMIN terkunci sesuai harapan. Atribut title menyebut “akun Admin” sedangkan tes mengharapkan “akun Super Admin”. Kondisi pembatasan hanya memeriksa SUPER_ADMIN. Perbedaan ini membuat tes regresi gagal. Samakan istilah dengan label peran yang disepakati dan jalankan ulang tes.

Rujukan — apps/web/src/views/admin/MonthlyDeductionsPage.tsx baris 286–300 dan apps/web/e2e/06-hr-payroll.spec.ts baris 222–236.

### HRD-02 · Rendah · Judul tes akses mobile bertentangan dengan pemeriksaan

Judul tes di apps/web/e2e/03-hrd.spec.ts baris 9 menyebut pemblokiran /m/absen. Pemeriksaan terakhir mengharapkan akses dan apps/web/src/routes.tsx mengizinkan peran admin. Sesuaikan judul dengan perilaku yang diuji agar laporan regresi tidak menyesatkan.

## Prioritas uji berikutnya di lingkungan QA

1. Gunakan dua satker dengan data berbeda. Pastikan daftar, pencarian, detail dan hasil ekspor HRD hanya memuat satker yang ditugaskan.
2. Ajukan cuti dengan akun karyawan uji. Periksa persetujuan HRD, perpindahan ke tahap berikutnya, penolakan dengan alasan dan pencegahan persetujuan ganda.
3. Periksa koreksi absensi terhadap rekap bulanan. Cocokkan nilai kompensasi hasil impor dengan slip, termasuk penanganan baris yang tidak berwenang dan slip yang sudah terbit.
