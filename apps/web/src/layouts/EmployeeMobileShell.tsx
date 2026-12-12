import { Suspense } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { Banknote, CalendarCheck, Camera, FileText, LayoutDashboard, User } from 'lucide-react';
import { cn } from '@/lib/cn';
import { ModuleLoader } from '@/components/ui';
import { useAuth } from '@/core/auth/AuthContext';
import { ConnectionBanner } from '@/core/connection/ConnectionBanner';

interface MobileNavItem {
  to: string;
  label: string;
  icon: typeof Camera;
  disabled?: boolean;
  disabledReason?: string;
}

const MOBILE_NAV_ITEMS: MobileNavItem[] = [
  { to: '/m/absen', label: 'Absen', icon: Camera },
  { to: '/m/riwayat', label: 'Riwayat', icon: CalendarCheck },
  { to: '/m/ess', label: 'ESS', icon: FileText, disabled: true, disabledReason: 'Belum tersedia di API (Tahap 2)' },
  { to: '/m/slip', label: 'Slip', icon: Banknote, disabled: true, disabledReason: 'Belum tersedia di API (Tahap 2)' },
  { to: '/m/profil', label: 'Profil', icon: User },
];

export function EmployeeMobileShell() {
  const { isAdmin } = useAuth();

  return (
    <div className="min-h-screen flex flex-col mx-auto bg-surface-user overflow-x-clip max-w-md md:max-w-5xl md:px-4">
      <div className="sticky top-0 z-30 shrink-0">
        {isAdmin && (
          <div className="bg-primary text-on-primary px-4 py-2 flex items-center justify-between gap-2 text-label-sm font-label md:rounded-t-md">
            <span className="text-on-primary/80 truncate">Pratinjau Mode Absen Karyawan</span>
            <Link
              to="/admin/dashboard"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-brand-yn-blue text-on-accent hover:bg-brand-yn-blue-hover transition-colors shrink-0"
            >
              <LayoutDashboard className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Kembali ke Dashboard Admin</span>
            </Link>
          </div>
        )}

        <nav
          aria-label="Navigasi desktop karyawan"
          className="hidden md:flex bg-surface-card border-x border-b border-border px-4 py-2 items-center gap-2 overflow-x-auto"
        >
          {MOBILE_NAV_ITEMS.map(({ to, label, icon: Icon, disabled, disabledReason }) =>
            disabled ? (
              <div
                key={to}
                aria-disabled="true"
                title={disabledReason ?? `${label} belum tersedia di API`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-outline/40 cursor-not-allowed select-none font-label text-label-md"
              >
                <Icon className="w-4 h-4" aria-hidden="true" />
                <span>{label}</span>
              </div>
            ) : (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  cn(
                    'inline-flex items-center gap-1.5 px-3 py-1.5 rounded font-label text-label-md transition-colors',
                    isActive
                      ? 'bg-[#0022B8] text-white'
                      : 'text-on-surface-muted hover:bg-surface-muted hover:text-on-surface',
                  )
                }
              >
                <Icon className="w-4 h-4" aria-hidden="true" />
                <span>{label}</span>
              </NavLink>
            ),
          )}
        </nav>

        {/* Degraded / Offline Banner */}
        <ConnectionBanner />
      </div>

      {/* Main Scrollable Content */}
      <main className="flex-1 min-w-0 px-4 py-4 pb-24 md:pb-10 flex flex-col gap-3.5">
        <Suspense fallback={<ModuleLoader className="min-h-[220px]" />}>
          <Outlet />
        </Suspense>
      </main>

      {/* Bottom Navigation Bar (shown on mobile viewports) */}
      <nav
        aria-label="Navigasi utama karyawan"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 max-w-md mx-auto bg-surface-card border-t border-border px-1 py-2 safe-bottom grid grid-cols-5"
      >
          {MOBILE_NAV_ITEMS.map(({ to, label, icon: Icon, disabled, disabledReason }) =>
            disabled ? (
              <div
                key={to}
                aria-disabled="true"
                title={disabledReason ?? `${label} belum tersedia di API`}
                className="flex flex-col items-center justify-center gap-1 py-1 rounded text-outline/40 cursor-not-allowed select-none"
              >
                <Icon className="w-5 h-5" aria-hidden="true" />
                <span className="font-label text-label-sm">{label}</span>
              </div>
            ) : (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  cn(
                    'flex flex-col items-center justify-center gap-1 py-1 rounded transition-colors duration-state-change ease-state-change',
                    isActive ? 'text-accent' : 'text-outline hover:text-on-surface',
                  )
                }
              >
                <Icon className="w-5 h-5" aria-hidden="true" />
                <span className="font-label text-label-sm">{label}</span>
              </NavLink>
            ),
          )}
      </nav>
    </div>
  );
}
