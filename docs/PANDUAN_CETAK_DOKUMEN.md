# Cetak dan Unduh Dokumen — Yudha Nusantara HRIS

Karyawan membuka dokumen dari menu **Laporan**, **ESS**, atau **Slip**. HRD dan Admin menggunakan halaman administrasi sesuai wilayah aksesnya. Pilih **Unduh PDF** atau ikon unduh pada laporan, buka berkas, lalu pilih **Cetak** melalui penampil PDF perangkat. Pada iPhone dan iPad, pilihan cetak biasanya tersedia melalui menu **Bagikan**. Untuk tabel yang perlu disaring atau diolah kembali, pilih **Export Excel**.

| Dokumen | Halaman | Isi hasil ekspor |
|---|---|---|
| Laporan harian | `/m/laporan`, `/admin/laporan` | Identitas karyawan, waktu sesuai zona waktu Satker (`WIB`/`WITA`/`WIT`), ringkasan, uraian per kegiatan, dan dokumentasi multi-foto (hingga 5 foto per kegiatan). Draft pribadi juga dapat diunduh. |
| Surat persetujuan cuti | `/m/ess`, `/admin/ess` | Surat resmi untuk cuti yang sudah disetujui dan memiliki nomor surat, periode, alasan, serta penandatangan perusahaan (alamat Satker di kop surat ditiadakan dan spasi tanda tangan dirapikan). |
| Slip gaji | `/m/slip`, `/admin/kasbon-slip` | Kop logo lengkap perusahaan, periode, identitas & rekening transfer (Bank, No. Rekening, Atas Nama), ringkasan kehadiran, pendapatan, potongan (baris BPJS karyawan disembunyikan bila Rp 0), Gaji Bersih, serta TTD digital pengesahan (tanpa blok TTD terima karyawan). |
| Rekap gaji (Excel) | `/admin/kasbon-slip` | Workbook `.xlsx` berisi slip **Draft** dan/atau **Terbit** sesuai filter aktif (periode, Satker, status, pencarian), lengkap dengan kolom teks **Bank**, **No. Rekening**, **Nama Pemilik Rekening**, angka rupiah numerik, dan baris **TOTAL**. |
| Kehadiran dan matriks bulanan | `/admin/dashboard`, `/admin/rekap` | PDF atau Excel. Matriks bulanan memuat ringkasan hadir, telat, izin/cuti, alpha, denda, Lepas Shift (kode `L`), serta rincian tanggal 1–31 per karyawan. |
| Templat impor | `/admin/karyawan`, `/admin/potongan` | Workbook `.xlsx` untuk impor massal karyawan (termasuk Nama Bank, Nomor Rekening, Nama Pemilik Rekening) atau kompensasi (template baru 8 kolom tanpa BPJS karyawan; template 10 kolom lama tetap kompatibel). |

## Pemilihan Format dan Engine

- **PDF Laporan Harian:** Disusun di browser menggunakan `jsPDF` (foto dimuat dan dikompresi otomatis di perangkat), dengan fallback otomatis ke PDF resmi server bila foto tidak dapat diakses browser.
- **PDF Slip Gaji & Rekap Excel Gaji:** Disusun langsung di sisi frontend menggunakan `jsPDF` + `AutoTable` (untuk PDF slip berlogo lengkap + TTD digital) dan `ExcelJS` (untuk Excel rekap gaji & template impor).
- **PDF Surat Persetujuan Cuti:** Diunduh langsung dari berkas PDF resmi server (`/api/v1/leave-requests/{id}/letter.pdf`) dengan hak akses pengguna yang login.
- **Rekap & Matriks Absensi:** Disusun menggunakan `jsPDF`, `AutoTable`, dan `ExcelJS`.

## Kelengkapan dan Pengunduhan

- Ekspor memeriksa seluruh halaman dan mencocokkan jumlah baris dengan total server. Jika data berubah saat pengambilan, ulangi ekspor setelah data stabil.
- Karyawan **Nonaktif** yang tercatat dalam periode tetap masuk pada rekap historis.
- Sel teks pada ekspor Excel otomatis disanitasi terhadap *formula injection* (`=`, `+`, `-`, `@`), dan kolom NIK, Telepon, serta Nomor Rekening diformat sebagai teks (`@`) agar angka nol di depan tidak terpotong.
- Setelah PDF siap, tautan **Buka dokumen** tersedia selama dua menit dan ditutup saat berpindah halaman. Gunakan tautan itu jika unduhan otomatis belum muncul.
