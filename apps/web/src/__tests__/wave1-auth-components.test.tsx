import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ColumnDef } from '@tanstack/react-table';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DataTable } from '@/components/ui/DataTable';
import { Modal } from '@/components/ui/Modal';
import { AuthProvider, RequireAuth, RequireRole } from '@/core/auth/AuthContext';

const SESSION_KEY = 'absensipro.auth.session';

describe('Wave 1 — UI Components & Auth/RBAC Guards', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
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
      <DataTable columns={columns} data={[]} emptyTitle="Kosong" emptyDescription="Belum ada data" />,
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

  it('AuthProvider clears expired session without refresh_token and redirects RequireAuth to /login', async () => {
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

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: empUser }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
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
});
