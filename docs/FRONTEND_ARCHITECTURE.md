# Arsitektur Frontend (`apps/web`)

Dokumen ini menjelaskan struktur folder, penempatan file, pola modular loading, dan cara mengaktifkan fitur Tahap 2 pada frontend Next.js (`apps/web`).

---

## 1. Struktur Folder & Aturan Penempatan File (`apps/web/src/`)

| Direktori | Tanggung Jawab | Aturan |
| :--- | :--- | :--- |
| `core/` | Infrastruktur lintas fitur (`auth/`, `connection/`, `region/`, `ui/`, `pwa/`) | Bebas dari UI spesifik halaman; menyediakan Provider, API client, dan state global |
| `components/ui/` | Komponen UI atomik & reusable (`Button`, `Badge`, `Card`, `DataTable`, `Modal`, `ModuleLoader`, `YnLogo`, dll.) | Wajib diekspor melalui barrel `components/ui/index.ts`; tidak memanggil API secara langsung |
| `layouts/` | Shell aplikasi persisten (`AdminDesktopShell.tsx`, `EmployeeMobileShell.tsx`) dan konfigurasi menu (`adminNavConfig.ts`) | Memegang navigasi, header, dan `<Suspense fallback={<ModuleLoader />}>` di sekitar `<Outlet />` |
| `features/` | Modul domain spesifik (`admin-ops/`, `admin-hr/`, `mobile/`) — komponen, modal, tab panel, formatter, adapter DTO, dan exporter | Setiap fitur dikelompokkan berdasarkan domainnya agar tidak menumpuk di `views/` |
| `views/` | Halaman rute (`admin/`, `mobile/`, `LoginPage.tsx`, `RegisterPage.tsx`) | Hanya merangkai layout halaman & menghubungkan komponen `features/` *(dipindah dari `pages/` agar tidak bentrok dengan Next.js Pages Router)* |
| `lib/` | Utilitas teknis murni (`cn.ts`, `supabase.ts`, dll.) | Tanpa ketergantungan state UI |

---

## 2. Modular Loading & Persistent Shells

- Seluruh halaman rute di [routes.tsx](../apps/web/src/routes.tsx) dimuat secara **lazy (`React.lazy`)**.
- `<Suspense fallback={<ModuleLoader />}>` dipasang **di dalam** [AdminDesktopShell.tsx](../apps/web/src/layouts/AdminDesktopShell.tsx) dan [EmployeeMobileShell.tsx](../apps/web/src/layouts/EmployeeMobileShell.tsx) mengelilingi `<Outlet />`.
- Hasilnya: saat berpindah antar menu, sidenav, header, dan bottom/top nav **tetap terpasang** (tidak ikut ter-unmount/reload), hanya area konten modul yang berganti.

---

## 3. Auth, Otorisasi & Fleksibilitas Tampilan

- **Sinkronisasi Identitas & Sesi (`AuthContext.tsx`):** fungsi `normalizeUserIdentity` menyamakan respons `/auth/login`, `/auth/refresh`, dan `/auth/me` dari backend (`SUPER_ADMIN` / `HRD` / `EMPLOYEE`) ke guard frontend. Sesi kedaluwarsa otomatis dibersihkan dan `RequireRole` menegakkan isolasi ketat (`/m/*` khusus `employee`, `/admin/*` khusus `ADMIN_ROLES`, `/admin/audit` khusus `super_admin`).
- **Scope Satker (`RegionFilterContext.tsx`):** `HRD` yang terikat `satker_id` terkunci pada Satker tugasnya; `SUPER_ADMIN` dan `HRD` pusat bebas memilih filter Satker global. Query `/satkers` hanya dijalankan setelah hidrasi autentikasi selesai.
- **Mode Tampilan (`LayoutPreferenceContext.tsx`):** pengguna dapat mengatur mode `Auto / Desktop / Mobile` dari header Admin maupun Karyawan (tersimpan di `localStorage`).

---

## 4. Sistem Warna & Brand (`YnLogo`)

- Token warna didefinisikan terpusat di [tailwind.config.ts](../apps/web/tailwind.config.ts) (`#0022B8` Cobalt Blue, `#F00A14` Bright Red, kanvas Admin `#F4F7FB`, kanvas Pekerja `#F9F8F6`, status `#1E7E5A` / `#B87A14` / `#D92638`).
- Komponen [YnLogo.tsx](../apps/web/src/components/ui/YnLogo.tsx) merender aset resmi `/assets/LOGO HRIS FULL.png` (untuk sidenav expanded) dan `/assets/LOGO HRIS.png` (untuk sidenav collapsed, top bar, login, dan favicon) tanpa border/kotak latar tambahan.

---

## 5. Mengaktifkan Fitur Tahap 2

Saat endpoint Tahap 2 di `hris-attendance-api` (`Leaves`, `Compensations`, `Payslips`, `Audit`) sudah aktif:
1. Ubah `disabled: true` menjadi `false` (atau hapus flag `disabled`) pada item terkait di [adminNavConfig.ts](../apps/web/src/layouts/adminNavConfig.ts) dan `MOBILE_NAV_ITEMS` di [EmployeeMobileShell.tsx](../apps/web/src/layouts/EmployeeMobileShell.tsx).
2. Ganti `<FeatureDisabled />` pada rute terkait di [routes.tsx](../apps/web/src/routes.tsx) dengan lazy import halaman fitur yang sesuai.
