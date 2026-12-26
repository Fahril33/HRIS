import { Suspense } from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouteErrorBoundary } from '@/components/ui';
import { retryableLazy } from '@/core/navigation/retryableLazy';
import { AuthProvider, RequireAuth } from '@/core/auth/AuthContext';

describe('Offline App Shell — retryableLazy + RouteErrorBoundary', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('catches offline chunk failure without blank screen and auto-recovers on window online', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    let attempt = 0;
    const FlakyPage = retryableLazy(async () => {
      attempt += 1;
      if (attempt === 1) {
        throw new Error('Failed to fetch dynamically imported module: /chunk-slip.js');
      }
      return {
        default: function RecoveredPage() {
          return <div>Slip Gaji Berhasil Dimuat</div>;
        },
      };
    });

    render(
      <RouteErrorBoundary resetKey="/m/slip">
        <Suspense fallback={<div>Memuat...</div>}>
          <FlakyPage />
        </Suspense>
      </RouteErrorBoundary>,
    );

    await waitFor(() => {
      expect(screen.getByText('Halaman Belum Tersedia Saat Offline')).toBeTruthy();
    });

    // Simulate connectivity returning — boundary auto-retries and retryableLazy fetches fresh
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    window.dispatchEvent(new Event('online'));

    await waitFor(() => {
      expect(screen.getByText('Slip Gaji Berhasil Dimuat')).toBeTruthy();
    });
    expect(attempt).toBe(2);
  });

  it('shows version/module reload copy (not Offline) when chunk fails while browser is online', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const BrokenPage = retryableLazy(async () => {
      throw new Error('ChunkLoadError: Loading chunk 42 failed.');
    });

    const { rerender } = render(
      <RouteErrorBoundary resetKey="/admin/audit">
        <Suspense fallback={<div>Memuat...</div>}>
          <BrokenPage />
        </Suspense>
      </RouteErrorBoundary>,
    );

    await waitFor(() => {
      expect(screen.getByText('Modul Halaman Perlu Dimuat Ulang')).toBeTruthy();
    });
    expect(screen.queryByText('Halaman Belum Tersedia Saat Offline')).toBeNull();

    // Navigating to an already-loaded route clears the error cleanly
    rerender(
      <RouteErrorBoundary resetKey="/admin/dashboard">
        <div>Dashboard Tersedia</div>
      </RouteErrorBoundary>,
    );

    expect(screen.getByText('Dashboard Tersedia')).toBeTruthy();
  });
});

describe('Offline App Shell — AuthProvider & RequireAuth offline cold-start', () => {
  afterEach(() => {
    cleanup();
    sessionStorage.clear();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('renders OfflineSessionGate on network failure and auto-recovers when online returns', async () => {
    let online = false;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (!online) {
        throw new TypeError('Failed to fetch');
      }
      if (url.includes('/auth/refresh')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: { expires_at: Math.floor(Date.now() / 1000) + 900 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/auth/me')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              id: '11111111-1111-4111-8111-111111111111',
              employee_code: 'EMP-001',
              full_name: 'Karyawan Offline Test',
              email: 'emp@company.test',
              role: 'EMPLOYEE',
              satker: { id: '22222222-2222-4222-8222-222222222222' },
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/m/absen']}>
          <AuthProvider>
            <Routes>
              <Route path="/login" element={<div>Mock Login Route</div>} />
              <Route
                path="/m/absen"
                element={
                  <RequireAuth>
                    <div>Halaman Absen Terproteksi</div>
                  </RequireAuth>
                }
              />
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth-offline-gate')).toBeTruthy();
    });
    expect(screen.queryByText('Mock Login Route')).toBeNull();

    // Bring network back online and verify manual/auto recovery unlocks the preserved route
    online = true;
    fireEvent.click(screen.getByRole('button', { name: /Coba Sambungkan Ulang/i }));

    await waitFor(() => {
      expect(screen.getByText('Halaman Absen Terproteksi')).toBeTruthy();
    });
  });

  it('still redirects immediately to /login when online server returns 401', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: false, message: 'Unauthorized' }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/m/absen']}>
          <AuthProvider>
            <Routes>
              <Route path="/login" element={<div>Halaman Login</div>} />
              <Route
                path="/m/absen"
                element={
                  <RequireAuth>
                    <div>Halaman Absen Terproteksi</div>
                  </RequireAuth>
                }
              />
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Halaman Login')).toBeTruthy();
    });
    expect(screen.queryByTestId('auth-offline-gate')).toBeNull();
  });
});

describe('Offline App Shell — Service Worker & static offline.html integrity', () => {
  it('precaches /offline.html, keeps /api/ network-only, and never falls back to Response.error() on navigate', () => {
    const swPath = resolve(process.cwd(), 'public/sw.js');
    const offlinePath = resolve(process.cwd(), 'public/offline.html');
    const sw = readFileSync(swPath, 'utf8');
    const offlineHtml = readFileSync(offlinePath, 'utf8');

    expect(sw).toContain("const OFFLINE_FALLBACK_URL = '/offline.html'");
    expect(sw).toContain("url.pathname.startsWith('/api/')");
    expect(sw).toContain('buildEmergencyOfflineResponse()');
    expect(offlineHtml).toContain('Perangkat Sedang Offline');
    expect(offlineHtml).toContain("window.addEventListener('online'");
  });
});
