import { Suspense, useEffect } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Banknote, Camera, ClipboardList, FileText, Home, LayoutDashboard, User } from 'lucide-react';
import { cn } from '@/lib/cn';
import { ModuleLoader, RouteErrorBoundary } from '@/components/ui';
import { useAuth } from '@/core/auth/AuthContext';
import { ConnectionBanner } from '@/core/connection/ConnectionBanner';
import {
  MOBILE_WARMUP_ROUTES,
  prefetchRouteChunk,
  prefetchRouteData,
  warmUpRoutesOnIdle,
} from '@/core/navigation/routePreload';

interface MobileNavItem {
  to: string;
  label: string;
  icon: typeof Camera;
  disabled?: boolean;
  disabledReason?: string;
}

const MOBILE_NAV_ITEMS: MobileNavItem[] = [
  { to: '/m/absen', label: 'Absen', icon: Camera },
  { to: '/m/riwayat', label: 'Beranda', icon: Home },
  { to: '/m/laporan', label: 'Laporan', icon: ClipboardList },
  { to: '/m/ess', label: 'ESS', icon: FileText },
  { to: '/m/slip', label: 'Slip', icon: Banknote },
  { to: '/m/profil', label: 'Profil', icon: User },
];

export function EmployeeMobileShell() {
  const { isAdmin } = useAuth();
  const queryClient = useQueryClient();
  const location = useLocation();

  // Warm up sibling mobile route chunks during browser idle time for instant tab switching.
  useEffect(() => {
    return warmUpRoutesOnIdle(MOBILE_WARMUP_ROUTES, location.pathname);
  }, [location.pathname]);

  const handleNavIntent = (to: string) => {
    prefetchRouteChunk(to);
    prefetchRouteData(queryClient, to);
  };

  return (
    <div className="min-h-screen min-h-[100dvh] flex flex-col mx-auto bg-surface-user overflow-x-clip max-w-md md:max-w-5xl md:px-4 safe-x">
      <div className="sticky top-0 z-30 shrink-0 safe-top bg-surface-card md:bg-transparent">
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
                onMouseEnter={() => handleNavIntent(to)}
                onFocus={() => handleNavIntent(to)}
                onTouchStart={() => handleNavIntent(to)}
                className={({ isActive }) =>
                  cn(
                    'inline-flex items-center gap-1.5 px-3 py-1.5 rounded font-label text-label-md select-none',
                    isActive
                      ? 'bg-accent text-on-accent'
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
        <RouteErrorBoundary resetKey={location.pathname}>
          <Suspense fallback={<ModuleLoader className="min-h-[220px]" />}>
            <Outlet />
          </Suspense>
        </RouteErrorBoundary>
      </main>

      {/* Bottom Navigation Bar (shown on mobile viewports) */}
      <nav
        aria-label="Navigasi utama karyawan"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 max-w-md mx-auto bg-surface-card border-t border-border px-1 py-2 safe-bottom grid grid-cols-6"
      >
          {MOBILE_NAV_ITEMS.map(({ to, label, icon: Icon, disabled, disabledReason }) =>
            disabled ? (
              <div
                key={to}
                aria-disabled="true"
                title={disabledReason ?? `${label} belum tersedia di API`}
                className="flex flex-col items-center justify-center gap-1 py-1 px-0.5 min-w-0 rounded text-outline/40 cursor-not-allowed select-none"
              >
                <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span className="font-label text-[11px] sm:text-label-sm truncate max-w-full">{label}</span>
              </div>
            ) : (
              <NavLink
                key={to}
                to={to}
                onMouseEnter={() => handleNavIntent(to)}
                onFocus={() => handleNavIntent(to)}
                onTouchStart={() => handleNavIntent(to)}
                className={({ isActive }) =>
                  cn(
                    'relative flex flex-col items-center justify-center gap-0.5 py-1.5 px-0.5 min-w-0 rounded-md select-none',
                    isActive
                      ? 'bg-accent-bg text-accent'
                      : 'text-outline active:bg-surface-muted',
                  )
                }
              >
                <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span className="font-label text-[11px] sm:text-label-sm truncate max-w-full">{label}</span>
              </NavLink>
            ),
          )}
      </nav>
    </div>
  );
}
