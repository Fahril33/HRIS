import {
  Award,
  Banknote,
  Briefcase,
  CalendarDays,
  ClipboardList,
  Inbox,
  LayoutDashboard,
  MapPinned,
  Receipt,
  ShieldAlert,
  Users,
} from 'lucide-react';
import type { UserRole } from '@hris/shared';

export type NavGroupId = 'utama' | 'operasional' | 'hr' | 'sistem';

export interface AdminNavItem {
  to: string;
  label: string;
  shortLabel: string;
  group: NavGroupId;
  icon: typeof LayoutDashboard;
  roles?: readonly UserRole[];
  /** Marks modules whose backend endpoints are not yet available (e.g. Phase 2). */
  disabled?: boolean;
  disabledReason?: string;
  /** Hides the item from the sidebar navigation while keeping route metadata for headers. */
  hiddenInNav?: boolean;
}

export const NAV_GROUP_LABELS: Record<NavGroupId, string> = {
  utama: 'Utama',
  operasional: 'Operasional',
  hr: 'HR & Payroll',
  sistem: 'Sistem',
};

export const NAV_GROUP_ORDER: NavGroupId[] = ['utama', 'operasional', 'hr', 'sistem'];

/**
 * Centralized navigation registry for AdminDesktopShell.
 * Toggle `disabled` to false as Phase 2 backend endpoints go live.
 */
export const ADMIN_NAV_ITEMS: AdminNavItem[] = [
  { to: '/admin/dashboard', label: 'Dashboard Utama', shortLabel: 'Dashboard', group: 'utama', icon: LayoutDashboard },
  { to: '/admin/wilayah', label: 'Satker & Geofencing', shortLabel: 'Satker', group: 'utama', icon: MapPinned },
  { to: '/admin/karyawan', label: 'Karyawan & Shift', shortLabel: 'Karyawan & Shift', group: 'operasional', icon: Users },
  { to: '/admin/rekap', label: 'Rekap Absensi', shortLabel: 'Rekap Absensi', group: 'operasional', icon: CalendarDays },
  { to: '/admin/laporan', label: 'Laporan Harian', shortLabel: 'Laporan Harian', group: 'operasional', icon: ClipboardList },
  { to: '/admin/leaderboard', label: 'Leaderboard Kepatuhan', shortLabel: 'Leaderboard', group: 'operasional', icon: Award },
  {
    to: '/admin/ess',
    label: 'Persetujuan ESS',
    shortLabel: 'Pengajuan ESS',
    group: 'operasional',
    icon: Inbox,
  },
  {
    to: '/admin/potongan',
    label: 'Kompensasi & BPJS',
    shortLabel: 'Kompensasi & BPJS',
    group: 'hr',
    icon: Receipt,
  },
  {
    to: '/admin/kasbon-slip',
    label: 'Slip Gaji',
    shortLabel: 'Slip Gaji',
    group: 'hr',
    icon: Banknote,
  },
  {
    to: '/admin/rekrutmen',
    label: 'Rekrutmen & Pipeline',
    shortLabel: 'Rekrutmen',
    group: 'hr',
    icon: Briefcase,
    disabled: true,
    disabledReason: 'Belum tersedia di API',
    hiddenInNav: true,
  },
  {
    to: '/admin/audit',
    label: 'Audit Log',
    shortLabel: 'Audit Log',
    group: 'sistem',
    icon: ShieldAlert,
    roles: ['super_admin'],
    hiddenInNav: true,
  },
];
