import { Suspense, useEffect, type ReactNode } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { ADMIN_ROLES, isAdminRole } from '@hris/shared';
import { OfflineSessionGate, RequireAuth, RequireRole, useAuth } from '@/core/auth/AuthContext';
import { routeImporters } from '@/core/navigation/routePreload';
import { retryableLazy } from '@/core/navigation/retryableLazy';
import { ModuleLoader, RouteErrorBoundary } from '@/components/ui';
import { EmployeeMobileShell } from '@/layouts/EmployeeMobileShell';
import { AdminDesktopShell } from '@/layouts/AdminDesktopShell';

const LoginPage = retryableLazy(routeImporters['/login']);
const RegisterPage = retryableLazy(routeImporters['/register']);

const AttendanceHomePage = retryableLazy(routeImporters['/m/absen']);
const AttendanceHistoryPage = retryableLazy(routeImporters['/m/riwayat']);
const DailyReportsPage = retryableLazy(routeImporters['/m/laporan']);
const LeaderboardPage = retryableLazy(routeImporters['/admin/leaderboard']);
const EssRequestPage = retryableLazy(routeImporters['/m/ess']);
const PayslipLoansPage = retryableLazy(routeImporters['/m/slip']);
const ProfilePage = retryableLazy(routeImporters['/m/profil']);

const DashboardPage = retryableLazy(routeImporters['/admin/dashboard']);
const RegionsGeofencingPage = retryableLazy(routeImporters['/admin/wilayah']);
const EmployeesShiftsPage = retryableLazy(routeImporters['/admin/karyawan']);
const AttendanceRecapPage = retryableLazy(routeImporters['/admin/rekap']);
const DailyReportsAdminPage = retryableLazy(routeImporters['/admin/laporan']);
const EssApprovalsPage = retryableLazy(routeImporters['/admin/ess']);
const MonthlyDeductionsPage = retryableLazy(routeImporters['/admin/potongan']);
const LoansPayslipsPage = retryableLazy(routeImporters['/admin/kasbon-slip']);
const AuditLogsPage = retryableLazy(routeImporters['/admin/audit']);

function FeatureDisabled({ title }: { title: string }) {
  return (
    <div className="p-6 max-w-lg mx-auto">
      <div className="rounded-md border border-border bg-surface-card p-6 text-center flex flex-col gap-2">
        <h2 className="font-title text-title-md text-on-surface">{title}</h2>
        <p className="font-body text-body-sm text-outline">
          Fitur ini dinonaktifkan sementara karena endpoint API belum tersedia pada backend saat ini.
        </p>
      </div>
    </div>
  );
}

function UnauthorizedUrlPage() {
  const { isAuthenticated, user } = useAuth();
  const location = useLocation();
  const homePath =
    isAuthenticated && user
      ? isAdminRole(user.role)
        ? '/admin/dashboard'
        : '/m/absen'
      : '/login';
  const homeLabel = isAuthenticated ? 'Kembali ke Beranda Resmi' : 'Kembali ke Halaman Login';

  return (
    <main className="min-h-[100dvh] bg-surface flex items-center justify-center p-6">
      <div
        role="alert"
        data-testid="unauthorized-url-gate"
        className="w-full max-w-md rounded-md border border-border bg-surface-card p-6 text-center shadow-sm flex flex-col items-center gap-3"
      >
        <div className="w-12 h-12 rounded-md bg-error-bg border border-error/30 text-on-error-bg flex items-center justify-center">
          <ShieldAlert className="w-6 h-6" aria-hidden="true" />
        </div>
        <span className="font-mono text-mono-sm text-error uppercase tracking-wider">
          403 / 404 · Akses Ditolak
        </span>
        <h1 className="font-title text-title-lg text-on-surface-card">
          URL Tidak Diizinkan atau Tidak Ditemukan
        </h1>
        <p className="font-body text-body-sm text-outline">
          Alamat <code className="font-mono text-[12px] text-on-surface">{location.pathname}</code> tidak tersedia atau tidak dapat diakses secara langsung.
        </p>
        <Link
          to={homePath}
          replace
          className="mt-1 inline-flex items-center justify-center rounded px-4 py-2 bg-accent text-on-accent font-label text-label-md hover:bg-accent-hover transition-colors"
        >
          {homeLabel}
        </Link>
      </div>
    </main>
  );
}

function RouteLoader({ children }: { children: ReactNode }) {
  const location = useLocation();
  return (
    <RouteErrorBoundary resetKey={location.pathname} scope="app">
      <Suspense fallback={<ModuleLoader label="Memuat halaman..." />}>{children}</Suspense>
    </RouteErrorBoundary>
  );
}

function RootRedirect() {
  const { isAuthenticated, isLoading, isSessionOffline, user } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen bg-surface flex flex-col items-center justify-center gap-2.5 p-6">
        <div className="w-8 h-8 rounded-full border-2 border-accent border-t-transparent animate-spin" />
        <p className="font-label text-label-md text-outline">Memuat sesi pengguna...</p>
      </div>
    );
  }

  if (!isAuthenticated && isSessionOffline) {
    return <OfflineSessionGate />;
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace />;
  }

  return <Navigate to={isAdminRole(user.role) ? '/admin/dashboard' : '/m/absen'} replace />;
}

function HashAutoScroll() {
  const { pathname, hash, key } = useLocation();

  useEffect(() => {
    if (!hash || hash.length <= 1) return;
    const targetId = decodeURIComponent(hash.slice(1));
    let cancelled = false;
    let rafId = 0;
    const deadline = performance.now() + 2500;

    const tryScroll = () => {
      if (cancelled) return;
      const el = document.getElementById(targetId);
      if (el) {
        // Wait one extra frame so layout & sticky headers settle before scrolling.
        rafId = window.requestAnimationFrame(() => {
          if (!cancelled) {
            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        });
        return;
      }
      if (performance.now() < deadline) {
        rafId = window.requestAnimationFrame(tryScroll);
      }
    };

    tryScroll();

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [pathname, hash, key]);

  return null;
}

export function AppRoutes() {
  return (
    <>
      <HashAutoScroll />
      <Routes>
      <Route path="/" element={<RootRedirect />} />
      <Route
        path="/login"
        element={
          <RouteLoader>
            <LoginPage />
          </RouteLoader>
        }
      />
      <Route
        path="/register"
        element={
          <RouteLoader>
            <RegisterPage />
          </RouteLoader>
        }
      />
      <Route path="/karir" element={<Navigate to="/login" replace />} />
      <Route path="/karir/:jobId" element={<Navigate to="/login" replace />} />
      <Route path="/audit" element={<Navigate to="/admin/audit" replace />} />
      <Route path="/logs" element={<Navigate to="/admin/audit" replace />} />

      {/* Employee Mobile AppShell (M2..M6) — accessible to employees and admins (Mode Absensi Mobile) */}
      <Route
        path="/m"
        element={
          <RequireAuth>
            <RequireRole roles={['employee', ...ADMIN_ROLES]}>
              <EmployeeMobileShell />
            </RequireRole>
          </RequireAuth>
        }
      >
        <Route index element={<Navigate to="/m/absen" replace />} />
        <Route path="absen" element={<AttendanceHomePage />} />
        <Route path="riwayat" element={<AttendanceHistoryPage />} />
        <Route path="laporan" element={<DailyReportsPage />} />
        <Route path="leaderboard" element={<Navigate to="/m/riwayat" replace />} />
        <Route path="ess" element={<EssRequestPage />} />
        <Route path="slip" element={<PayslipLoansPage />} />
        <Route path="profil" element={<ProfilePage />} />
        <Route path="*" element={<UnauthorizedUrlPage />} />
      </Route>

      {/* Admin Desktop AppShell (D1..D9) */}
      <Route
        path="/admin"
        element={
          <RequireAuth>
            <RequireRole roles={ADMIN_ROLES}>
              <AdminDesktopShell />
            </RequireRole>
          </RequireAuth>
        }
      >
        <Route index element={<Navigate to="/admin/dashboard" replace />} />
        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="wilayah" element={<RegionsGeofencingPage />} />
        <Route path="karyawan" element={<EmployeesShiftsPage />} />
        <Route path="rekap" element={<AttendanceRecapPage />} />
        <Route path="laporan" element={<DailyReportsAdminPage />} />
        <Route path="leaderboard" element={<LeaderboardPage />} />
        <Route path="ess" element={<EssApprovalsPage />} />
        <Route path="potongan" element={<MonthlyDeductionsPage />} />
        <Route path="kasbon-slip" element={<LoansPayslipsPage />} />
        <Route path="rekrutmen" element={<FeatureDisabled title="Rekrutmen (Dinonaktifkan)" />} />
        <Route path="logs" element={<Navigate to="/admin/audit" replace />} />
        <Route
          path="audit"
          element={
            <RequireRole roles={['super_admin']}>
              <AuditLogsPage />
            </RequireRole>
          }
        />
        <Route path="*" element={<UnauthorizedUrlPage />} />
      </Route>

      <Route path="*" element={<UnauthorizedUrlPage />} />
      </Routes>
    </>
  );
}
