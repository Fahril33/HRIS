import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Camera,
  ChevronDown,
  ChevronRight,
  Globe,
  Lock,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from 'lucide-react';
import { REGION_TIMEZONE_ABBR, USER_ROLE_LABELS } from '@hris/shared';
import { cn } from '@/lib/cn';
import { useAuth } from '@/core/auth/AuthContext';
import { apiClient } from '@/core/connection/apiClient';
import {
  ADMIN_WARMUP_ROUTES,
  prefetchRouteChunk,
  prefetchRouteData,
  warmUpRoutesOnIdle,
} from '@/core/navigation/routePreload';
import { useOverlayBackGuard } from '@/core/navigation/useOverlayBackGuard';
import { useRegionFilter } from '@/core/region/RegionFilterContext';
import { routeToQueryGroup } from '@/core/query/realtimeSync';
import { ConnectionBanner } from '@/core/connection/ConnectionBanner';
import { useConnection } from '@/core/connection/ConnectionProvider';
import { Button, Modal, ModuleLoader, RefreshButton, RouteErrorBoundary, UserAvatar, YnLogo, useToast } from '@/components/ui';
import { AvatarUploadModal } from '@/features/profile/AvatarUploadModal';
import {
  ADMIN_NAV_ITEMS,
  NAV_GROUP_LABELS,
  NAV_GROUP_ORDER,
  type AdminNavItem,
  type NavGroupId,
} from './adminNavConfig';

export { ADMIN_NAV_ITEMS };

const SIDEBAR_COLLAPSED_KEY = 'absensipro.sidebar.collapsed';

function readSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true';
  } catch {
    return false;
  }
}

function BrandLogo({ compact = false }: { compact?: boolean }) {
  return <YnLogo variant={compact ? 'icon' : 'full'} size={compact ? 'md' : 'lg'} />;
}

export function AdminDesktopShell() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { user, logout, hasRole, isAuthenticated } = useAuth();
  const { status: connectionStatus, latencyMs } = useConnection();
  const {
    regionId,
    setRegionId,
    regions,
    isRegionsError,
    refetchRegions,
    activeRegion,
    activeTimezone,
    isRegionLocked,
  } = useRegionFilter();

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
  const location = useLocation();
  const navigate = useNavigate();

  const [collapsed, setCollapsed] = useState<boolean>(() => readSidebarCollapsed());
  const [mobileOpen, setMobileOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [avatarModalOpen, setAvatarModalOpen] = useState(false);
  const desktopUserMenuRef = useRef<HTMLDivElement>(null);
  const mobileUserMenuRef = useRef<HTMLDivElement>(null);
  const drawerSwipeStartRef = useRef<{ x: number; y: number } | null>(null);

  useOverlayBackGuard({
    open: mobileOpen,
    onClose: () => setMobileOpen(false),
  });

  const roleAllowedNavItems = useMemo(
    () => ADMIN_NAV_ITEMS.filter((item) => !item.roles || hasRole(...item.roles)),
    [hasRole],
  );

  const visibleNavItems = useMemo(
    () => roleAllowedNavItems.filter((item) => !item.hiddenInNav),
    [roleAllowedNavItems],
  );

  const groupedNav = useMemo(() => {
    return NAV_GROUP_ORDER.map((groupId) => ({
      id: groupId,
      label: NAV_GROUP_LABELS[groupId],
      items: visibleNavItems.filter((item) => item.group === groupId),
    })).filter((g) => g.items.length > 0);
  }, [visibleNavItems]);

  const currentNav =
    roleAllowedNavItems.find((item) => location.pathname.startsWith(item.to)) ??
    visibleNavItems[0] ??
    ADMIN_NAV_ITEMS[0]!;
  const ActiveNavIcon = currentNav.icon;

  // Warm up sibling admin route chunks during browser idle time for instant menu switching.
  useEffect(() => {
    return warmUpRoutesOnIdle(ADMIN_WARMUP_ROUTES, location.pathname);
  }, [location.pathname]);

  const handleNavIntent = (to: string) => {
    prefetchRouteChunk(to);
    prefetchRouteData(queryClient, to, regionId);
  };

  // Pending ESS count badge in sidebar matching role approval stage
  const pendingEssStage = hasRole('super_admin') ? 'PENDING_SUPERADMIN' : 'PENDING_HRD';
  const { data: pendingEssMeta } = useQuery({
    queryKey: ['leave-requests', 'pending-nav-count', pendingEssStage, regionId],
    queryFn: async () => {
      const res = await apiClient.getPaginated<unknown[]>('/leave-requests', {
        query: { status: pendingEssStage, satker_id: regionId ?? undefined, page: 1, limit: 1 },
      });
      return res.meta?.total ?? 0;
    },
    enabled: isAuthenticated && (hasRole('super_admin') || hasRole('branch_admin')),
    staleTime: 60_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    retry: false,
  });
  const pendingEssCount = pendingEssMeta ?? 0;

  const toggleCollapsed = () => {
    setUserMenuOpen(false);
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  useEffect(() => {
    setMobileOpen(false);
    setUserMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleEsc);
    };
  }, [mobileOpen]);

  useEffect(() => {
    if (!userMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      const inDesktop = desktopUserMenuRef.current?.contains(target) ?? false;
      const inMobile = mobileUserMenuRef.current?.contains(target) ?? false;
      if (!inDesktop && !inMobile) {
        setUserMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setUserMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [userMenuOpen]);

  const buildNavTarget = (to: string) => {
    if (!regionId) return to;
    return `${to}?region_id=${encodeURIComponent(regionId)}`;
  };

  const activeQueryGroup = routeToQueryGroup(location.pathname) ?? 'dashboard';

  const handleLogout = async () => {
    setUserMenuOpen(false);
    try {
      await logout();
      navigate('/login', { replace: true });
    } catch {
      toast.error('Gagal keluar', 'Sesi belum dicabut. Periksa koneksi lalu coba lagi.');
    }
  };

  const renderSidebarContent = (isCompact: boolean, isMobileDrawer = false) => (
    <div className="flex flex-col h-full min-h-0 bg-surface-card text-on-surface">
      {/* Brand Bar (64px fixed height to align flush with top workspace header) */}
      <div
        className={cn(
          'h-16 shrink-0 flex items-center border-b border-border',
          isCompact ? 'px-2 justify-center' : 'px-4 justify-between gap-2',
        )}
      >
        <Link
          to={buildNavTarget('/admin/dashboard')}
          className="flex items-center min-w-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
        >
          <BrandLogo compact={isCompact} />
        </Link>

        {isMobileDrawer ? (
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Tutup menu"
            className="p-1.5 rounded text-on-surface-muted hover:text-on-surface hover:bg-surface-muted transition-colors duration-state-change"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        ) : (
          !isCompact && (
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label="Perkecil sidebar"
              title="Perkecil sidebar"
              className="hidden lg:inline-flex p-1.5 rounded text-on-surface-muted hover:text-on-surface hover:bg-surface-muted transition-colors duration-state-change shrink-0"
            >
              <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
            </button>
          )
        )}
      </div>

      {/* Scrollable Navigation Groups */}
      <nav
        aria-label="Menu Admin HRIS"
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 py-4 flex flex-col gap-4"
      >
        {groupedNav.map((group, groupIdx) => (
          <div
            key={group.id}
            className={cn(
              'flex flex-col gap-1',
              isCompact && groupIdx > 0 && 'pt-2 border-t border-border',
            )}
          >
            {!isCompact && (
              <span className="px-3 pb-1 font-label text-label-sm uppercase tracking-wider text-outline select-none">
                {group.label}
              </span>
            )}
            {group.items.map(({ to, shortLabel, label, icon: Icon, disabled, disabledReason }) => {
              if (disabled) {
                return (
                  <div
                    key={to}
                    aria-disabled="true"
                    title={disabledReason ?? `${label} belum tersedia di API`}
                    className={cn(
                      'relative flex items-center gap-3 px-3 py-2.5 rounded-md font-label text-label-md text-[#8A96A8] cursor-not-allowed select-none',
                      isCompact && 'justify-center px-2',
                    )}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    {!isCompact && (
                      <>
                        <span className="flex-1 truncate">{shortLabel}</span>
                        <span className="px-1.5 py-0.5 rounded bg-[#EDF2F8] text-[#8A96A8] font-label text-[10px]">
                          Segera
                        </span>
                      </>
                    )}
                  </div>
                );
              }
              const showEssBadge = to === '/admin/ess' && pendingEssCount > 0;
              return (
                <NavLink
                  key={to}
                  to={buildNavTarget(to)}
                  title={isCompact ? label : undefined}
                  aria-label={isCompact ? label : undefined}
                  onMouseEnter={() => handleNavIntent(to)}
                  onFocus={() => handleNavIntent(to)}
                  onTouchStart={() => handleNavIntent(to)}
                  className={({ isActive }) =>
                    cn(
                      'relative flex items-center gap-3 px-3 py-2.5 rounded-md font-label text-label-md select-none',
                      isCompact && 'justify-center px-2',
                      isActive
                        ? 'bg-accent text-on-accent'
                        : 'text-[#5B677A] hover:bg-[#EDF2F8] hover:text-[#162032]',
                    )
                  }
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  {!isCompact && (
                    <span className="flex-1 truncate">{shortLabel}</span>
                  )}
                  {showEssBadge &&
                    (isCompact ? (
                      <span
                        className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-warning"
                        aria-hidden="true"
                      />
                    ) : (
                      <span className="inline-flex items-center justify-center min-w-[20px] px-1.5 py-0.5 rounded-full bg-accent-bg text-brand-yn-blue font-label text-label-sm tabular-nums">
                        {pendingEssCount > 99 ? '99+' : pendingEssCount}
                      </span>
                    ))}
                </NavLink>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Pinned Bottom User Profile Card + Account Menu */}
      <div
        className="relative shrink-0 border-t border-border bg-surface-card"
        ref={isMobileDrawer ? mobileUserMenuRef : desktopUserMenuRef}
      >
        {userMenuOpen && (
          <div
            role="menu"
            className={cn(
              'absolute bg-surface-card border border-border rounded-md shadow-lg py-1.5 z-50',
              isCompact ? 'bottom-2 left-full ml-2 w-60' : 'bottom-full left-2 right-2 mb-2',
            )}
          >
            <div className="px-3.5 py-2 border-b border-border">
              <p className="font-label text-label-md text-on-surface truncate">
                {user?.full_name}
              </p>
              <p className="font-mono text-mono-sm text-outline truncate mt-0.5">
                {user?.email ?? user?.employee_code}
              </p>
            </div>
            <button
              type="button"
              role="menuitem"
              data-testid="shell-admin-avatar-btn"
              onClick={() => {
                setUserMenuOpen(false);
                setAvatarModalOpen(true);
              }}
              className="w-full flex items-center gap-2.5 px-3.5 py-2 font-label text-label-md text-on-surface hover:bg-surface-muted transition-colors duration-state-change"
            >
              <Camera className="w-4 h-4 shrink-0 text-brand-yn-blue" aria-hidden="true" />
              <span>Foto Profil</span>
            </button>
            <button
              type="button"
              role="menuitem"
              data-testid="shell-admin-logout-btn"
              onClick={() => {
                setUserMenuOpen(false);
                setLogoutConfirmOpen(true);
              }}
              className="w-full flex items-center gap-2.5 px-3.5 py-2 font-label text-label-md text-on-error-bg hover:bg-error-bg transition-colors duration-state-change"
            >
              <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Keluar</span>
            </button>
          </div>
        )}

        <button
          type="button"
          data-testid="shell-admin-user-menu-btn"
          onClick={() => setUserMenuOpen((prev) => !prev)}
          aria-label={`Menu akun ${user?.full_name ?? 'Admin'}`}
          aria-expanded={userMenuOpen}
          aria-haspopup="menu"
          title={connectionTitle}
          className={cn(
            'w-full p-3 flex items-center gap-3 hover:bg-surface-muted transition-colors duration-state-change text-left',
            isCompact && 'justify-center px-2',
          )}
        >
          <UserAvatar
            src={user?.avatar_url}
            name={user?.full_name ?? 'Admin'}
            size="md"
            variant="brand"
            previewable={false}
            className={connectionRingClass}
          />
          {!isCompact && (
            <>
              <div className="flex flex-col min-w-0 flex-1">
                <span className="font-label text-label-md text-on-surface truncate">
                  {user?.full_name ?? 'Admin HRIS'}
                </span>
                <span className="font-body text-body-sm text-on-surface-muted truncate">
                  {user ? USER_ROLE_LABELS[user.role] : 'Administrator'}
                </span>
              </div>
              <ChevronDown
                className={cn(
                  'w-4 h-4 text-outline shrink-0 transition-transform',
                  userMenuOpen && 'rotate-180',
                )}
                aria-hidden="true"
              />
            </>
          )}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-surface-admin overflow-x-clip">
      {/* Sticky Full-Height Desktop Sidebar (#FFFFFF surface for crisp full logo without border/background box) */}
      <aside
        className={cn(
          'hidden lg:flex lg:sticky lg:top-0 lg:h-screen shrink-0 bg-surface-card text-on-surface flex-col border-r border-border transition-[width] duration-surface-enter ease-surface-enter z-40',
          collapsed ? 'w-[72px]' : 'w-64',
        )}
      >
        {renderSidebarContent(collapsed, false)}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-[60] lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Menu navigasi admin"
          onKeyDown={(e) => {
            if (e.key === 'Escape') setMobileOpen(false);
          }}
        >
          <div
            className="fixed inset-0 bg-primary/50 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside
            className="relative w-64 max-w-[85vw] h-full bg-surface-card text-on-surface border-r border-border flex flex-col z-10 shadow-xl safe-top safe-bottom"
            onTouchStart={(e) => {
              const t = e.touches[0];
              if (t) drawerSwipeStartRef.current = { x: t.clientX, y: t.clientY };
            }}
            onTouchEnd={(e) => {
              const start = drawerSwipeStartRef.current;
              drawerSwipeStartRef.current = null;
              const t = e.changedTouches[0];
              if (!start || !t) return;
              const dx = t.clientX - start.x;
              const dy = Math.abs(t.clientY - start.y);
              if (dx < -60 && Math.abs(dx) > dy * 1.2) {
                setMobileOpen(false);
              }
            }}
          >
            {renderSidebarContent(false, true)}
          </aside>
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Sticky Banner + Top Header Container */}
        <div className="sticky top-0 z-30 shrink-0 safe-top bg-surface-card">
          <ConnectionBanner />

          <header className="min-h-16 bg-surface-card border-b border-border px-4 lg:px-6 py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {/* Mobile drawer trigger: icon matches the active navigation item */}
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Buka navigasi admin"
                title={currentNav.label}
                className="lg:hidden inline-flex items-center justify-center w-10 h-10 rounded-md bg-accent text-on-accent shadow-sm hover:bg-accent-hover active:scale-95 transition-transform shrink-0"
              >
                <ActiveNavIcon className="w-5 h-5" aria-hidden="true" />
              </button>

              {/* Desktop expand/collapse trigger always accessible in header when collapsed */}
              {collapsed && (
                <button
                  type="button"
                  onClick={toggleCollapsed}
                  aria-label="Perluas sidebar"
                  title="Perluas sidebar"
                  className="hidden lg:inline-flex p-2 rounded border border-border text-on-surface hover:bg-surface-muted shrink-0 transition-colors duration-state-change"
                >
                  <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
                </button>
              )}

              <div className="hidden lg:flex flex-col min-w-0">
                <nav
                  aria-label="Breadcrumb"
                  className="flex items-center gap-1.5 text-outline font-label text-label-sm"
                >
                  <span className="shrink-0">Admin HRIS</span>
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="text-on-surface-muted truncate">{currentNav.label}</span>
                </nav>
                <h1 className="font-headline text-[22px] leading-[28px] text-on-surface truncate">
                  {currentNav.label}
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-2 min-w-0 flex-1 justify-end lg:flex-initial">
              {/* Persistent Global Region Filter (?region_id=) */}
              <div className="flex items-center min-w-0 max-w-full">
                {isRegionLocked ? (
                  <div
                    title="HRD / Admin Satker terkunci ke Satker tugasnya"
                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded bg-surface-muted border border-border text-on-surface font-label text-label-md min-w-0 max-w-full"
                  >
                    <Lock className="w-3.5 h-3.5 text-outline shrink-0" aria-hidden="true" />
                    <span className="max-w-[160px] truncate">
                      {activeRegion ? activeRegion.name : 'Satker Terkunci'}
                    </span>
                    <span className="text-outline font-mono text-mono-sm shrink-0">
                      ({REGION_TIMEZONE_ABBR[activeTimezone]})
                    </span>
                  </div>
                ) : (
                  <label className="relative inline-flex items-center min-w-0 w-full sm:w-auto max-w-[240px]">
                    <Globe
                      className="w-4 h-4 text-outline pointer-events-none absolute left-3 shrink-0"
                      aria-hidden="true"
                    />
                    <select
                      aria-label="Filter Satker global"
                      value={regionId ?? ''}
                      onChange={(e) => setRegionId(e.target.value || null)}
                      className="appearance-none w-full rounded border border-border bg-surface-card pl-9 pr-8 py-2 lg:py-1.5 font-label text-label-md text-on-surface hover:bg-surface-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 truncate"
                    >
                      <option value="">
                        Semua Satker{regions.length > 0 ? ` (${regions.length})` : ''}
                      </option>
                      {regions.map((region) => (
                        <option key={region.id} value={region.id}>
                          {region.name} ({REGION_TIMEZONE_ABBR[region.timezone]})
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      className="w-4 h-4 text-outline pointer-events-none absolute right-2.5 shrink-0"
                      aria-hidden="true"
                    />
                  </label>
                )}
                {isRegionsError && !isRegionLocked && (
                  <button
                    type="button"
                    onClick={refetchRegions}
                    title="Daftar Satker gagal dimuat. Klik untuk muat ulang."
                    className="ml-1.5 px-2 py-1.5 rounded border border-error/30 bg-error-bg text-on-error-bg font-label text-label-sm hover:opacity-90 shrink-0"
                  >
                    Muat
                  </button>
                )}
              </div>
              <RefreshButton
                group={activeQueryGroup}
                iconOnly
                label="Muat ulang halaman & data terkait"
                className="hidden lg:inline-flex"
                data-testid="shell-admin-refresh-btn"
              />
            </div>
          </header>
        </div>

        {/* Centered Main Content Workspace */}
        <main className="flex-1 min-w-0 p-4 lg:p-6 flex flex-col">
          <div className="w-full max-w-[1600px] mx-auto flex-1 min-w-0 flex flex-col gap-5 lg:gap-6">
            <RouteErrorBoundary resetKey={location.pathname}>
              <Suspense fallback={<ModuleLoader className="min-h-[280px]" />}>
                <Outlet />
              </Suspense>
            </RouteErrorBoundary>
          </div>
        </main>
      </div>

      <Modal
        open={logoutConfirmOpen}
        onClose={() => setLogoutConfirmOpen(false)}
        title="Keluar dari Akun?"
        size="sm"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setLogoutConfirmOpen(false)}>
              Batal
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                setLogoutConfirmOpen(false);
                void handleLogout();
              }}
            >
              Ya, Keluar
            </Button>
          </>
        }
      >
        <p className="font-body text-body-sm text-on-surface-muted">
          Sesi admin Anda akan diakhiri dan Anda akan diarahkan ke halaman login.
        </p>
      </Modal>
      <AvatarUploadModal
        open={avatarModalOpen}
        onClose={() => setAvatarModalOpen(false)}
        currentAvatarUrl={user?.avatar_url}
        displayName={user?.full_name ?? 'Admin'}
      />
    </div>
  );
}
