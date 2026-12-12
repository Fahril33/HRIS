import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ColumnDef } from '@tanstack/react-table';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DataTable } from '@/components/ui/DataTable';
import { Modal } from '@/components/ui/Modal';
import { AuthProvider, RequireAuth, RequireRole, useAuth } from '@/core/auth/AuthContext';

const SESSION_KEY = 'absensipro.auth.session';

function AuthProbe() {
  const auth = useAuth();
  return (
    <>
      <div data-testid="identity">{auth.user?.full_name ?? 'guest'}</div>
      <div data-testid="loading">{auth.isLoading ? 'loading' : 'ready'}</div>
      <div data-testid="session">{JSON.stringify(auth.session)}</div>
      <button
        onClick={() =>
          void auth.login({ identifier: 'employee@example.test', password: 'private-password' })
        }
      >
        Login test
      </button>
      <button onClick={() => void Promise.all([auth.refreshSession(), auth.refreshSession()])}>
        Refresh test
      </button>
      <button onClick={() => void auth.logout()}>Logout test</button>
    </>
  );
}

const employee = {
  id: '33333333-3333-4333-8333-333333333333',
  employee_code: 'EMP02',
  full_name: 'Cookie Employee',
  email: 'employee@example.test',
  role: 'employee',
  region_id: null,
  work_location_id: null,
};

function mountProbe() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe('Wave 1 — UI Components & Auth/RBAC Guards', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          success: false,
          message: 'Silakan masuk',
          error_code: 'UNAUTHORIZED',
        }),
        { status: 401, headers: { 'content-type': 'application/json' } },
      ),
    );
  });

  it('DataTable renders rows, empty state, and pagination', () => {
    interface Row {
      id: string;
      name: string;
    }
    const columns: ColumnDef<Row, unknown>[] = [
      { id: 'name', header: 'Nama', accessorFn: (r) => r.name },
    ];
    const onPageChange = vi.fn();

    const { rerender } = render(
      <DataTable
        columns={columns}
        data={[]}
        emptyTitle="Kosong"
        emptyDescription="Belum ada data"
      />,
    );
    expect(screen.getByText('Kosong')).toBeInTheDocument();

    rerender(
      <DataTable
        columns={columns}
        data={[{ id: '1', name: 'Budi' }]}
        pagination={{ page: 1, page_size: 10, total: 25, total_pages: 3 }}
        onPageChange={onPageChange}
      />,
    );
    expect(screen.getByText('Budi')).toBeInTheDocument();
    const nextBtn = screen.getByRole('button', { name: /berikutnya|next/i });
    fireEvent.click(nextBtn);
    expect(onPageChange).toHaveBeenCalledWith(2);
  });

  it('Modal renders when open and invokes onClose', () => {
    const onClose = vi.fn();
    render(
      <Modal open={true} onClose={onClose} title="Judul Modal">
        <p>Konten Modal</p>
      </Modal>,
    );
    expect(screen.getByText('Judul Modal')).toBeInTheDocument();
    expect(screen.getByText('Konten Modal')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('AuthProvider removes legacy session and rejects missing cookie session and redirects RequireAuth to /login', async () => {
    window.localStorage.setItem(
      SESSION_KEY,
      JSON.stringify({
        access_token: 'expired-token',
        refresh_token: '',
        expires_at: Math.floor(Date.now() / 1000) - 600,
        user: {
          id: '11111111-1111-4111-8111-111111111111',
          employee_code: 'EMP01',
          full_name: 'Expired User',
          email: 'exp@test.local',
          role: 'employee',
          region_id: null,
          work_location_id: null,
        },
      }),
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/m/absen']}>
          <AuthProvider>
            <Routes>
              <Route path="/login" element={<div>Halaman Login</div>} />
              <Route
                path="/m/absen"
                element={
                  <RequireAuth>
                    <div>Halaman Absen</div>
                  </RequireAuth>
                }
              />
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Halaman Login')).toBeInTheDocument();
    });
    expect(window.localStorage.getItem(SESSION_KEY)).toBeNull();
  });

  it('RequireRole blocks employee from admin routes and redirects to /m/absen', async () => {
    const empUser = {
      id: '33333333-3333-4333-8333-333333333333',
      employee_code: 'EMP02',
      full_name: 'Karyawan Aktif',
      email: 'emp@test.local',
      role: 'employee',
      region_id: 'aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
      work_location_id: null,
    };
    window.localStorage.setItem(
      SESSION_KEY,
      JSON.stringify({
        access_token: 'valid-token',
        refresh_token: 'valid-refresh',
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: empUser,
      }),
    );

    vi.mocked(globalThis.fetch).mockImplementation(
      async (url) =>
        new Response(
          JSON.stringify({
            success: true,
            data: String(url).endsWith('/auth/refresh')
              ? { expires_at: Math.floor(Date.now() / 1000) + 900 }
              : empUser,
          }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' },
          },
        ),
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <AuthProvider>
            <Routes>
              <Route path="/login" element={<div>Halaman Login</div>} />
              <Route path="/m/absen" element={<div>Portal Karyawan</div>} />
              <Route
                path="/admin/dashboard"
                element={
                  <RequireAuth>
                    <RequireRole roles={['super_admin', 'branch_admin']}>
                      <div>Dashboard Admin</div>
                    </RequireRole>
                  </RequireAuth>
                }
              />
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Portal Karyawan')).toBeInTheDocument();
    });
  });

  it('uses cookie login, retains no credentials in browser session, and clears identity on logout', async () => {
    vi.mocked(fetch).mockImplementation(async (url) => {
      if (String(url).endsWith('/auth/refresh'))
        return new Response('{"success":false}', { status: 401 });
      return new Response(
        JSON.stringify({
          success: true,
          data: String(url).endsWith('/auth/login')
            ? { user: employee, expires_at: Math.floor(Date.now() / 1000) + 900 }
            : null,
        }),
        {
          headers: { 'content-type': 'application/json' },
        },
      );
    });
    mountProbe();
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByText('Login test'));
    await waitFor(() =>
      expect(screen.getByTestId('identity')).toHaveTextContent('Cookie Employee'),
    );
    expect(screen.getByTestId('session').textContent).not.toMatch(/token|password/);
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
    const loginCall = vi
      .mocked(fetch)
      .mock.calls.find(([url]) => String(url).endsWith('/auth/login'))!;
    expect(loginCall[1]?.credentials).toBe('same-origin');
    expect(new Headers(loginCall[1]?.headers).has('authorization')).toBe(false);
    fireEvent.click(screen.getByText('Logout test'));
    await waitFor(() => expect(screen.getByTestId('identity')).toHaveTextContent('guest'));
  });

  it('deduplicates concurrent refresh calls and never refreshes recursively when /me rejects', async () => {
    vi.mocked(fetch).mockImplementation(
      async (url) =>
        new Response(
          JSON.stringify({
            success: String(url).endsWith('/auth/refresh'),
            data: { expires_at: Math.floor(Date.now() / 1000) + 900 },
          }),
          {
            status: String(url).endsWith('/auth/refresh') ? 200 : 401,
            headers: { 'content-type': 'application/json' },
          },
        ),
    );
    mountProbe();
    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('ready'));
    expect(fetch).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByText('Refresh test'));
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(4));
    expect(screen.getByTestId('identity')).toHaveTextContent('guest');
    expect(
      vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith('/auth/refresh')),
    ).toHaveLength(2);
  });

  it('ignores a forged admin profile in legacy localStorage when cookie authentication fails', async () => {
    localStorage.setItem(
      SESSION_KEY,
      JSON.stringify({
        access_token: 'forged',
        refresh_token: 'forged',
        expires_at: Date.now(),
        user: { ...employee, role: 'super_admin' },
      }),
    );
    mountProbe();
    await waitFor(() => expect(localStorage.getItem(SESSION_KEY)).toBeNull());
    expect(screen.getByTestId('identity')).toHaveTextContent('guest');
  });
});
