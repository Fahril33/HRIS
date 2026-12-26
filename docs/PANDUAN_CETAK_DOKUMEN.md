# Cetak dan unduh dokumen HRIS

Karyawan membuka dokumen dari menu Laporan Harian, ESS, atau Slip. HRD dan Super Admin menggunakan halaman administrasi sesuai wilayah aksesnya. Pilih **Unduh PDF** atau ikon unduh pada laporan, buka berkas, lalu pilih **Cetak** melalui penampil PDF perangkat. Pada iPhone dan iPad, pilihan cetak biasanya tersedia melalui menu Bagikan. Untuk tabel yang perlu disaring atau diolah kembali, pilih **Export Excel**.

| Dokumen | Halaman | Isi hasil ekspor |
|---|---|---|
| Laporan harian | `/m/laporan`, `/admin/laporan` | Identitas karyawan, waktu WITA, ringkasan, uraian per kegiatan dan dokumentasi foto. Draf pribadi juga dapat diunduh. |
| Surat persetujuan cuti | `/m/ess`, `/admin/ess` | Surat untuk cuti yang sudah disetujui dan memiliki nomor, periode, alasan serta penanda tangan dari profil perusahaan. |
| Slip gaji | `/m/slip`, `/admin/kasbon-slip` | Periode, ringkasan kehadiran, pendapatan, potongan dan porsi BPJS. Karyawan mengakses slip terbit miliknya. |
| Rekap gaji | `/admin/kasbon-slip` | Excel berisi slip yang sudah terbit sesuai periode dan satker. Baris total dan kolom rupiah dapat diperiksa di aplikasi spreadsheet. |
| Kehadiran dan matriks bulanan | `/admin/dashboard`, `/admin/rekap` | PDF atau Excel. PDF matriks memuat ringkasan dan rincian tanggal per karyawan. |
| Templat impor | `/admin/karyawan`, `/admin/potongan` | Workbook untuk mengisi data karyawan atau kompensasi. Pertahankan nama sheet dan urutan kolom saat mengimpor. |

## Pemilihan format dan engine

Frontend menyusun PDF laporan harian dari detail laporan yang tersedia. Foto dimuat berurutan dan diperkecil di perangkat. Jika foto tersimpan tidak bisa diakses browser, frontend mengunduh PDF resmi laporan melalui endpoint yang sama seperti pada aplikasi sebelumnya. Rekap absensi menggunakan jsPDF, AutoTable, dan ExcelJS.

Untuk slip gaji, surat cuti, dan rekap gaji, frontend mengunduh berkas resmi dari API dengan hak akses pengguna. Rilis frontend menggunakan kontrak API yang sudah ada.

## Prioritas peningkatan berikutnya

| Prioritas | Peningkatan | Cara menilai hasil |
|---|---|---|
| 1 | Validasi cetak fisik di perangkat operasional | Dengan data uji, cetak laporan berfoto, slip, dan surat dari Android, iPhone, serta komputer ke printer yang digunakan satker. Periksa batas kertas A4, keterbacaan foto, dan ruang tanda tangan. |
| 2 | Ukur ekspor pada ponsel dengan RAM terbatas | Ukur waktu selesai dan penggunaan memori untuk 10 foto serta rekap terbesar yang biasa diunduh. Gunakan hasil pengukuran untuk memutuskan kebutuhan Web Worker atau pemrosesan per kelompok. |
| 3 | Tambahkan pratinjau sebelum cetak | Gunakan berkas PDF yang sama untuk pratinjau dan unduhan. Uji navigasi kembali, pembatalan, dan akses dengan pembaca layar pada browser sasaran. |
| 4 | Pantau kegagalan ekspor sesudah rilis | Hitung kegagalan per jenis dokumen dan golongan perangkat. Gunakan durasi dan kategori kesalahan agar isi laporan, foto, identitas, dan nominal gaji tetap privat. |


## Kelengkapan dan pengunduhan

Ekspor memeriksa seluruh halaman dan mencocokkan jumlah baris dengan total API. Jika jumlah berubah selama pengambilan atau ada baris ganda, ulangi ekspor setelah data stabil. Matriks bulanan tersedia untuk diekspor setelah data karyawan dan kehadiran berhasil dimuat. Karyawan nonaktif yang masih tersedia pada daftar API tetap dapat masuk rekap historis. Filter status memilih karyawan yang mempunyai status tersebut, sedangkan angka kehadiran menggunakan seluruh catatan pada bulan itu.

PDF dan Excel dari API diperiksa ukuran dan penanda awal berkasnya. Foto laporan dimuat dengan batas waktu keseluruhan sekitar 12 detik sebelum beralih ke PDF resmi apabila gagal. Setelah PDF siap, tautan **Buka dokumen** tersedia selama dua menit dan ditutup saat berpindah halaman. Gunakan tautan itu jika unduhan otomatis belum muncul.

Karakter di luar font bawaan PDF digambar menggunakan font perangkat. Sel dengan karakter tersebut menjadi gambar sehingga teksnya tidak dapat disalin. Tampilan karakter bergantung pada cakupan font perangkat.
