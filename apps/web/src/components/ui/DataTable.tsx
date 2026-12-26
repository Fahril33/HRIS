import { useEffect, useState, type ReactNode } from 'react';
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react';
import type { PaginationMeta } from '@hris/shared';
import { cn } from '@/lib/cn';
import { EmptyState } from './EmptyState';
import { QueryErrorState } from './QueryErrorState';

export interface DataTableProps<TData> {
  columns: ColumnDef<TData, unknown>[];
  data: TData[];
  isLoading?: boolean;
  isError?: boolean;
  errorTitle?: string;
  errorMessage?: string;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  pagination?: PaginationMeta;
  onPageChange?: (page: number) => void;
  onRowClick?: (row: TData) => void;
  getRowId?: (row: TData, index: number) => string;
  className?: string;
}

export function DataTable<TData>({
  columns,
  data,
  isLoading = false,
  isError = false,
  errorTitle,
  errorMessage,
  onRetry,
  emptyTitle = 'Belum ada data',
  emptyDescription = 'Data tidak ditemukan atau belum tersedia untuk filter saat ini.',
  emptyAction,
  pagination,
  onPageChange,
  onRowClick,
  getRowId,
  className,
}: DataTableProps<TData>) {
  const [sorting, setSorting] = useState<SortingState>([]);

  // Prevent pagination stranding: automatically clamp back when current page exceeds total pages
  // (e.g., after deleting/approving the last row on page > 1 or narrowing a global Satker filter).
  useEffect(() => {
    if (isLoading || isError || !pagination || !onPageChange) return;
    if (pagination.page > 1) {
      if (pagination.total === 0) {
        onPageChange(1);
      } else if (pagination.total_pages >= 1 && pagination.page > pagination.total_pages) {
        onPageChange(pagination.total_pages);
      }
    }
  }, [isLoading, isError, pagination, onPageChange]);

  const table = useReactTable({
    data,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getRowId,
  });

  const showPagination =
    Boolean(pagination && onPageChange) &&
    (pagination!.total_pages > 1 || pagination!.page > 1);

  const paginationBar = showPagination && pagination && onPageChange ? (
    <div className="px-4 py-3 border-t border-border bg-surface/50 flex flex-wrap items-center justify-between gap-3">
      <span className="font-body text-body-sm text-outline tabular-nums">
        Halaman {pagination.page} dari {Math.max(1, pagination.total_pages)} ({pagination.total} data)
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={pagination.page <= 1}
          onClick={() => onPageChange(Math.max(1, pagination.page - 1))}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-border bg-surface-card font-label text-label-sm text-on-surface hover:bg-surface-muted disabled:opacity-40 disabled:pointer-events-none"
        >
          <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Sebelumnya</span>
        </button>
        <button
          type="button"
          disabled={pagination.page >= Math.max(1, pagination.total_pages)}
          onClick={() => onPageChange(pagination.page + 1)}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-border bg-surface-card font-label text-label-sm text-on-surface hover:bg-surface-muted disabled:opacity-40 disabled:pointer-events-none"
        >
          <span>Berikutnya</span>
          <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  ) : null;

  if (isLoading) {
    return (
      <div className={cn('overflow-x-auto', className)}>
        <table className="w-full text-left border-collapse">
          <thead className="bg-table-hover/70 border-b border-table-border">
            <tr>
              {columns.map((_, idx) => (
                <th key={idx} className="px-3 py-3 font-label text-label-md text-on-surface-muted">
                  <div className="h-4 w-24 bg-border/70 rounded animate-pulse" />
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-table-border bg-surface-card">
            {Array.from({ length: 5 }).map((_, rIdx) => (
              <tr key={rIdx}>
                {columns.map((__, cIdx) => (
                  <td key={cIdx} className="px-3 py-3.5">
                    <div className="h-4 w-full max-w-[160px] bg-surface-muted rounded animate-pulse" />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (isError && data.length === 0) {
    return (
      <QueryErrorState
        title={errorTitle}
        message={errorMessage}
        onRetry={onRetry}
        className={className}
      />
    );
  }

  if (data.length === 0) {
    return (
      <div className={cn('flex flex-col', className)}>
        <EmptyState
          title={emptyTitle}
          description={emptyDescription}
          action={emptyAction}
        />
        {paginationBar}
      </div>
    );
  }

  return (
    <div className={cn('flex flex-col', className)}>
      {isError && (
        <div className="p-3 border-b border-border">
          <QueryErrorState
            variant="banner"
            title={errorTitle ?? 'Gagal memperbarui data'}
            message={errorMessage}
            onRetry={onRetry}
          />
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead className="bg-table-hover/70 border-b border-table-border">
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id}>
                {headerGroup.headers.map((header) => {
                  const canSort = header.column.getCanSort();
                  const sorted = header.column.getIsSorted();
                  return (
                    <th
                      key={header.id}
                      scope="col"
                      className="px-3 py-3 font-label text-label-md text-on-surface-muted whitespace-nowrap"
                    >
                      {header.isPlaceholder ? null : canSort ? (
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          className="inline-flex items-center gap-1 hover:text-on-surface transition-colors duration-state-change"
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          {sorted === 'asc' ? (
                            <ArrowUp className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                          ) : sorted === 'desc' ? (
                            <ArrowDown className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                          ) : (
                            <ArrowUpDown className="w-3.5 h-3.5 text-outline/60" aria-hidden="true" />
                          )}
                        </button>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody className="divide-y divide-table-border bg-surface-card">
            {table.getRowModel().rows.map((row) => (
              <tr
                key={row.id}
                tabIndex={onRowClick ? 0 : undefined}
                onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                onKeyDown={
                  onRowClick
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onRowClick(row.original);
                        }
                      }
                    : undefined
                }
                className={cn(
                  'bg-surface-card even:bg-table-hover/45 hover:bg-table-hover transition-colors duration-state-change',
                  onRowClick && 'cursor-pointer focus:outline-none focus:ring-2 focus:ring-inset focus:ring-accent/40',
                )}
              >
                {row.getVisibleCells().map((cell) => (
                  <td key={cell.id} className="px-3 py-3 font-body text-body-sm text-on-surface-card">
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {paginationBar}
    </div>
  );
}
