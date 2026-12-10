import { Suspense, useMemo } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Banknote, CalendarCheck, Camera, FileText, LayoutDashboard, MapPin, User } from 'lucide-react';
import {
  DEFAULT_TIMEZONE,
  REGION_TIMEZONE_ABBR,
  type Region,
  type RegionTimezone,
  type WorkLocation,
} from '@hris/shared';
import { cn } from '@/lib/cn';
import { ModuleLoader, YnLogo } from '@/components/ui';
import { useAuth } from '@/core/auth/AuthContext';
import { apiClient } from '@/core/connection/apiClient';
import { ConnectionBanner } from '@/core/connection/ConnectionBanner';
import { useConnection } from '@/core/connection/ConnectionProvider';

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

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0];
  const second = parts[1];
  if (!first) return 'KR';
  if (!second) return first.slice(0, 2).toUpperCase();
  return `${first.charAt(0)}${second.charAt(0)}`.toUpperCase();
}

export function EmployeeMobileShell() {
  const { user, isAdmin } = useAuth();
  const { status: connectionStatus, latencyMs } = useConnection();

  const connectionRingClass =
    connectionStatus === 'online'
      ? 'ring-2 ring-[#1E7E5A]'
      : connectionStatus === 'degraded'
        ? 'ring-2 ring-[#B87A14]'
        : 'ring-2 ring-[#D92638]';
  const connectionTitle =
    connectionStatus === 'online'
      ? `Terhubung ke server${latencyMs ? ` (${latencyMs} ms)` : ''}`
      : connectionStatus === 'degraded'
        ? 'Koneksi ke server lambat'
        : 'Perangkat sedang offline';

  const { data: regions = [] } = useQuery({
    queryKey: ['satkers', 'mobile-shell'],
    queryFn: () => apiClient.get<Region[]>('/satkers'),
    enabled: Boolean(user?.region_id),
    staleTime: 10 * 60 * 1000,
    retry: false,
  });

  const { data: locations = [] } = useQuery({
    queryKey: ['satkers', 'mobile-shell-list', user?.region_id],
    queryFn: () =>
      apiClient.get<WorkLocation[]>('/satkers', {
        query: user?.region_id ? { satker_id: user.region_id } : undefined,
      }),
    enabled: Boolean(user?.work_location_id),
    staleTime: 10 * 60 * 1000,
    retry: false,
  });

  const activeRegion = useMemo(
    () => regions.find((r) => r.id === user?.region_id) ?? null,
    [regions, user?.region_id],
  );

  const activeLocation = useMemo(
    () => locations.find((loc) => loc.id === user?.work_location_id) ?? null,
    [locations, user?.work_location_id],
  );

  const timezone: RegionTimezone = activeRegion?.timezone ?? DEFAULT_TIMEZONE;
  const tzAbbr = REGION_TIMEZONE_ABBR[timezone];
  const displayName = user?.full_name ?? 'Karyawan';

  return (
    <div className="min-h-screen flex flex-col mx-auto bg-surface-user overflow-x-clip max-w-md md:max-w-5xl md:px-4">
      {/* Sticky Top App Bar (#FFFFFF with #DCE3EC border & crisp YN Monogram) + Connection Banner */}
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
        <header className="bg-surface-card text-on-surface border-b border-border px-4 py-3 flex items-center justify-between gap-3 md:border-x">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <YnLogo variant="icon" size="sm" />
            <div className="flex flex-col min-w-0 flex-1">
              <h1 className="font-title text-title-md text-on-surface truncate">
                Halo, {displayName}
              </h1>
              <div className="flex items-center gap-1.5 text-on-surface-muted font-body text-body-sm min-w-0">
                <span className="font-mono text-mono-sm tabular-nums truncate max-w-[96px]">
                  {user?.employee_code ?? '-'}
                </span>
                <span aria-hidden="true">•</span>
                <span className="inline-flex items-center gap-1 min-w-0 truncate">
                  <MapPin className="w-3.5 h-3.5 shrink-0 text-brand-yn-blue" aria-hidden="true" />
                  <span className="truncate">
                    {activeLocation?.name ?? activeRegion?.name ?? 'Penempatan Aktif'}
                  </span>
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              title={`Zona waktu ${timezone}`}
              className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-full bg-surface-muted text-on-surface-muted border border-border font-label text-label-sm"
            >
              {tzAbbr}
            </span>
            <Link
              to="/m/profil"
              title={`${displayName} • ${connectionTitle}`}
              className={cn(
                'w-9 h-9 rounded-full bg-[#EBF0FF] text-[#0022B8] flex items-center justify-center font-label text-label-sm shrink-0',
                connectionRingClass,
              )}
            >
              {getInitials(displayName)}
            </Link>
          </div>
        </header>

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
