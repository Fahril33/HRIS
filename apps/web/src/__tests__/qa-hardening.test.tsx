import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DataTable, Modal } from '@/components/ui';
import { sanitizeDownloadFilename, toSafeExternalUrl } from '@/lib/safeUrl';

describe('Nested Modal stack Escape & scroll-lock isolation', () => {
  afterEach(() => {
    cleanup();
    document.body.style.overflow = '';
  });

  it('closes only the topmost modal on Escape and keeps body scroll locked until all close', () => {
    const closeParent = vi.fn();
    const closeChild = vi.fn();

    const { rerender } = render(
      <>
        <Modal open title="Parent Modal" onClose={closeParent}>
          <p>Parent</p>
        </Modal>
        <Modal open title="Child Confirm" onClose={closeChild}>
          <p>Child</p>
        </Modal>
      </>,
    );

    expect(document.body.style.overflow).toBe('hidden');
    fireEvent.keyDown(window, { key: 'Escape' });

    expect(closeChild).toHaveBeenCalledTimes(1);
    expect(closeParent).not.toHaveBeenCalled();

    // Closing child while parent stays open must preserve overflow lock
    rerender(
      <>
        <Modal open title="Parent Modal" onClose={closeParent}>
          <p>Parent</p>
        </Modal>
        <Modal open={false} title="Child Confirm" onClose={closeChild}>
          <p>Child</p>
        </Modal>
      </>,
    );
    expect(document.body.style.overflow).toBe('hidden');

    // Second Escape closes parent
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(closeParent).toHaveBeenCalledTimes(1);
  });

  it('respects closeOnEscape=false on topmost modal without leaking Escape to parent', () => {
    const closeParent = vi.fn();
    const closeChild = vi.fn();

    render(
      <>
        <Modal open title="Parent" onClose={closeParent}>
          <p>Parent</p>
        </Modal>
        <Modal open title="Busy Child" closeOnEscape={false} onClose={closeChild}>
          <p>Saving...</p>
        </Modal>
      </>,
    );

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(closeChild).not.toHaveBeenCalled();
    expect(closeParent).not.toHaveBeenCalled();
  });
});

describe('DataTable error state & pagination anti-stranding', () => {
  afterEach(() => cleanup());

  const columns = [{ id: 'name', header: 'Nama', accessorKey: 'name' }];

  it('renders QueryErrorState with Retry instead of EmptyState on query error', () => {
    const onRetry = vi.fn();
    render(
      <DataTable
        columns={columns}
        data={[]}
        isError
        errorTitle="Gagal memuat karyawan"
        errorMessage="Server 500"
        onRetry={onRetry}
        emptyTitle="Belum ada karyawan"
      />,
    );

    expect(screen.getByText('Gagal memuat karyawan')).toBeTruthy();
    expect(screen.queryByText('Belum ada karyawan')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Coba Muat Ulang/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('auto-clamps stranded page > total_pages and keeps pagination footer visible on empty filtered page', () => {
    const onPageChange = vi.fn();
    render(
      <DataTable
        columns={columns}
        data={[]}
        pagination={{ page: 3, limit: 20, total: 25, total_pages: 2 }}
        onPageChange={onPageChange}
      />,
    );

    expect(onPageChange).toHaveBeenCalledWith(2);
    expect(screen.getByRole('button', { name: /Sebelumnya/i })).toBeTruthy();
  });

  it('activates onRowClick via keyboard Enter on clickable table rows', () => {
    const onRowClick = vi.fn();
    render(<DataTable columns={columns} data={[{ name: 'Budi' }]} onRowClick={onRowClick} />);
    const row = screen.getByText('Budi').closest('tr')!;
    expect(row.getAttribute('tabindex')).toBe('0');
    fireEvent.keyDown(row, { key: 'Enter' });
    expect(onRowClick).toHaveBeenCalledWith({ name: 'Budi' });
  });
});

describe('safeUrl & filename sanitization helpers', () => {
  it('blocks javascript:, data:, and protocol-relative URLs while allowing https/http/relative', () => {
    expect(toSafeExternalUrl('javascript:alert(1)')).toBeNull();
    expect(toSafeExternalUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(toSafeExternalUrl('//evil.example.com/a.pdf')).toBeNull();
    expect(toSafeExternalUrl('https://cdn.example.com/file.pdf')).toBe('https://cdn.example.com/file.pdf');
    expect(toSafeExternalUrl('/api/documents/test.pdf')).toBe('/api/documents/test.pdf');
  });

  it('sanitizes path traversal and OS-forbidden characters in download filenames', () => {
    expect(sanitizeDownloadFilename('../../evil:name*?.pdf')).toBe('_._evil_name__.pdf');
    expect(sanitizeDownloadFilename('   ', 'fallback.pdf')).toBe('fallback.pdf');
  });
});
