import './test-shims';
import React, { type ReactNode } from 'react';
import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '@/core/auth/AuthContext';
import { ConnectionProvider } from '@/core/connection/ConnectionProvider';
import { RegionFilterProvider } from '@/core/region/RegionFilterContext';
import { setConnectionStatus } from '@/core/connection/connectionState';
import { ToastProvider } from '@/components/ui/ToastProvider';
import { EmployeeMobileShell } from '@/layouts/EmployeeMobileShell';
import { AdminDesktopShell } from '@/layouts/AdminDesktopShell';
import LoginPage from '@/views/LoginPage';
import CareersPage from '@/views/public/CareersPage';
import AttendanceHomePage from '@/views/mobile/AttendanceHomePage';
import AttendanceHistoryPage from '@/views/mobile/AttendanceHistoryPage';
import EssRequestPage from '@/views/mobile/EssRequestPage';
import PayslipLoansPage from '@/views/mobile/PayslipLoansPage';
import ProfilePage from '@/views/mobile/ProfilePage';
import DashboardPage from '@/views/admin/DashboardPage';
import RegionsGeofencingPage from '@/views/admin/RegionsGeofencingPage';
import EmployeesShiftsPage from '@/views/admin/EmployeesShiftsPage';
import AttendanceRecapPage from '@/views/admin/AttendanceRecapPage';
import MonthlyDeductionsPage from '@/views/admin/MonthlyDeductionsPage';
import RecruitmentPage from '@/views/admin/RecruitmentPage';
import LoansPayslipsPage from '@/views/admin/LoansPayslipsPage';
import EssApprovalsPage from '@/views/admin/EssApprovalsPage';
import AuditLogPage from '@/views/admin/AuditLogPage';
import { resetTestShims } from './test-shims';

const SESSION_KEY = 'absensipro.auth.session';
const REGION_A = 'aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const LOC_A = 'ccccccc1-cccc-4ccc-8ccc-ccccccccccc1';

function seedSession(role: 'super_admin' | 'branch_admin' | 'employee') {
  const session = {
    access_token: 'test-access-token',
    refresh_token: 'test-refresh-token',
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: {
      id:
        role === 'super_admin'
          ? '11111111-1111-4111-8111-111111111111'
          : role === 'branch_admin'
            ? '22222222-2222-4222-8222-222222222222'
            : '33333333-3333-4333-8333-333333333333',
      employee_code: role === 'super_admin' ? 'SUP001' : role === 'branch_admin' ? 'ADM-JKT' : 'JKT001',
      full_name: role === 'super_admin' ? 'Super Admin' : role === 'branch_admin' ? 'Admin JKT' : 'Budi Santoso',
      email: 'user@absensipro.id',
      role,
      region_id: role === 'super_admin' ? null : REGION_A,
      work_location_id: role === 'employee' ? LOC_A : null,
    },
  };
  globalThis.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

function renderWithProviders(ui: ReactNode, initialPath = '/') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: 0 } },
  });

  const origErr = console.error;
  console.error = (...args: unknown[]) => {
    if (typeof args[0] === 'string' && args[0].includes('useLayoutEffect does nothing on the server')) {
      return;
    }
    origErr(...args);
  };

  try {
    return renderToStaticMarkup(
      <MemoryRouter initialEntries={[initialPath]}>
        <QueryClientProvider client={queryClient}>
          <ToastProvider>
            <ConnectionProvider>
              <AuthProvider>{ui}</AuthProvider>
            </ConnectionProvider>
          </ToastProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );
  } finally {
    queryClient.clear();
    console.error = origErr;
  }
}

describe('All 15 Stitch Screens, Dual Shells & Public Portal SSR Smoke Tests', () => {
  beforeEach(() => {
    resetTestShims();
    setConnectionStatus('online');
  });

  it('renders M1 LoginPage & Public /karir CareersPage cleanly', () => {
    const loginHtml = renderWithProviders(<LoginPage />, '/login');
    assert.match(loginHtml, /AbsensiPro/);
    assert.match(loginHtml, /NIK|Email/i);
    assert.match(loginHtml, /karir/);

    const careersHtml = renderWithProviders(<CareersPage />, '/karir');
    assert.match(careersHtml, /Karir|Lowongan/i);
  });

  it('renders ConnectionBanner offline warning when navigator is offline', () => {
    Object.defineProperty(globalThis.navigator, 'onLine', { value: false, configurable: true });
    setConnectionStatus('offline');
    seedSession('employee');

    const html = renderWithProviders(
      <Routes>
        <Route path="/m" element={<EmployeeMobileShell />}>
          <Route path="absen" element={<AttendanceHomePage />} />
        </Route>
      </Routes>,
      '/m/absen',
    );
    assert.match(html, /Coba Lagi/);
  });

  it('renders EmployeeMobileShell and all mobile screens M2..M6', () => {
    seedSession('employee');
    const mobileCases: Array<{ path: string; element: ReactNode; expected: RegExp }> = [
      { path: '/m/absen', element: <AttendanceHomePage />, expected: /Absen|Kamera|Lokasi/i },
      { path: '/m/riwayat', element: <AttendanceHistoryPage />, expected: /Riwayat/i },
      { path: '/m/ess', element: <EssRequestPage />, expected: /Cuti|Sakit|ESS/i },
      { path: '/m/slip', element: <PayslipLoansPage />, expected: /Slip Gaji/i },
      { path: '/m/profil', element: <ProfilePage />, expected: /Budi Santoso|JKT001/ },
    ];

    for (const item of mobileCases) {
      const html = renderWithProviders(
        <Routes>
          <Route path="/m" element={<EmployeeMobileShell />}>
            <Route path="*" element={item.element} />
          </Route>
        </Routes>,
        item.path,
      );
      // Bottom navigation tabs always present
      assert.match(html, /Absen/);
      assert.match(html, /Riwayat/);
      assert.match(html, /ESS/);
      assert.match(html, /Slip/);
      assert.match(html, /Profil/);
      assert.match(html, item.expected);
    }
  });

  it('renders AdminDesktopShell with RBAC nav isolation & all admin screens D1..D9', () => {
    // branch_admin should NOT see Audit Log in sidebar
    seedSession('branch_admin');
    const branchHtml = renderWithProviders(
      <RegionFilterProvider>
        <Routes>
          <Route path="/admin" element={<AdminDesktopShell />}>
            <Route path="dashboard" element={<DashboardPage />} />
          </Route>
        </Routes>
      </RegionFilterProvider>,
      '/admin/dashboard',
    );
    assert.match(branchHtml, /Dashboard Utama/);
    assert.match(branchHtml, /lg:sticky lg:top-0 lg:h-screen/);
    assert.match(branchHtml, /max-w-\[1600px\]/);
    assert.match(branchHtml, /Utama/);
    assert.match(branchHtml, /Operasional/);
    assert.match(branchHtml, /HR &amp; Payroll/);
    assert.doesNotMatch(branchHtml, /href="\/admin\/audit"/);

    // super_admin sees all 9 admin pages + Audit Log
    seedSession('super_admin');
    const adminCases: Array<{ path: string; element: ReactNode; expected: RegExp }> = [
      { path: '/admin/dashboard', element: <DashboardPage />, expected: /Dashboard/i },
      { path: '/admin/wilayah', element: <RegionsGeofencingPage />, expected: /Wilayah|Geofencing|Hari Libur/i },
      { path: '/admin/karyawan', element: <EmployeesShiftsPage />, expected: /Karyawan|Shift/i },
      { path: '/admin/rekap', element: <AttendanceRecapPage />, expected: /Rekap Absensi/i },
      { path: '/admin/potongan', element: <MonthlyDeductionsPage />, expected: /Kompensasi|BPJS/i },
      { path: '/admin/rekrutmen', element: <RecruitmentPage />, expected: /Rekrutmen|Lowongan|Pipeline/i },
      { path: '/admin/kasbon-slip', element: <LoansPayslipsPage />, expected: /Slip Gaji|Kasbon/i },
      { path: '/admin/ess', element: <EssApprovalsPage />, expected: /ESS/i },
      { path: '/admin/audit', element: <AuditLogPage />, expected: /Audit Log/i },
    ];

    for (const item of adminCases) {
      const html = renderWithProviders(
        <RegionFilterProvider>
          <Routes>
            <Route path="/admin" element={<AdminDesktopShell />}>
              <Route path="*" element={item.element} />
            </Route>
          </Routes>
        </RegionFilterProvider>,
        item.path,
      );
      assert.match(html, /href="\/admin\/audit"/);
      assert.match(html, item.expected);
    }
  });
});
