import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { ADMIN_ROLES, isAdminRole } from '@hris/shared';
import { RequireAuth, RequireRole, useAuth } from '@/core/auth/AuthContext';
import { ModuleLoader } from '@/components/ui';
import { EmployeeMobileShell } from '@/layouts/EmployeeMobileShell';
import { AdminDesktopShell } from '@/layouts/AdminDesktopShell';

const LoginPage = lazy(() => import('@/views/LoginPage'));
const RegisterPage = lazy(() => import('@/views/RegisterPage'));

const AttendanceHomePage = lazy(() => import('@/views/mobile/AttendanceHomePage'));
const AttendanceHistoryPage = lazy(() => import('@/views/mobile/AttendanceHistoryPage'));
const EssRequestPage = lazy(() => import('@/views/mobile/EssRequestPage'));
const PayslipLoansPage = lazy(() => import('@/views/mobile/PayslipLoansPage'));
const ProfilePage = lazy(() => import('@/views/mobile/ProfilePage'));

const DashboardPage = lazy(() => import('@/views/admin/DashboardPage'));
const RegionsGeofencingPage = lazy(() => import('@/views/admin/RegionsGeofencingPage'));
const EmployeesShiftsPage = lazy(() => import('@/views/admin/EmployeesShiftsPage'));
const AttendanceRecapPage = lazy(() => import('@/views/admin/AttendanceRecapPage'));
const EssApprovalsPage = lazy(() => import('@/views/admin/EssApprovalsPage'));
const MonthlyDeductionsPage = lazy(() => import('@/views/admin/MonthlyDeductionsPage'));
const LoansPayslipsPage = lazy(() => import('@/views/admin/LoansPayslipsPage'));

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

function RouteLoader({ children }: { children: ReactNode }) {
  return <Suspense fallback={<ModuleLoader label="Memuat halaman..." />}>{children}</Suspense>;
}

function RootRedirect() {
  const { isAuthenticated, isLoading, user } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen bg-surface flex items-center justify-center p-6">
        <div className="w-8 h-8 rounded-full border-2 border-accent border-t-transparent animate-spin" />
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace />;
  }

  return <Navigate to={isAdminRole(user.role) ? '/admin/dashboard' : '/m/absen'} replace />;
}

export function AppRoutes() {
  return (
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

      {/* Employee Mobile AppShell (M2..M6) */}
      <Route
        path="/m"
        element={
          <RequireAuth>
            <RequireRole roles={['employee']}>
              <EmployeeMobileShell />
            </RequireRole>
          </RequireAuth>
        }
      >
        <Route index element={<Navigate to="/m/absen" replace />} />
        <Route path="absen" element={<AttendanceHomePage />} />
        <Route path="riwayat" element={<AttendanceHistoryPage />} />
        <Route path="ess" element={<EssRequestPage />} />
        <Route path="slip" element={<PayslipLoansPage />} />
        <Route path="profil" element={<ProfilePage />} />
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
        <Route path="ess" element={<EssApprovalsPage />} />
        <Route path="potongan" element={<MonthlyDeductionsPage />} />
        <Route path="kasbon-slip" element={<LoansPayslipsPage />} />
        <Route path="rekrutmen" element={<FeatureDisabled title="Rekrutmen (Dinonaktifkan)" />} />
        <Route
          path="audit"
          element={
            <RequireRole roles={['super_admin']}>
              <FeatureDisabled title="Audit Log (Belum Tersedia di API)" />
            </RequireRole>
          }
        />
      </Route>

      <Route path="*" element={<RootRedirect />} />
    </Routes>
  );
}
