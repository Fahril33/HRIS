import { useState, type ReactNode } from 'react';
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

export interface DataTableProps<TData> {
  columns: ColumnDef<TData, unknown>[];
  data: TData[];
  isLoading?: boolean;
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

  const table = useReactTable({
    data,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getRowId,
  });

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

  if (data.length === 0) {
    return (
      <EmptyState
        title={emptyTitle}
        description={emptyDescription}
        action={emptyAction}
        className={className}
      />
    );
  }

  return (
    <div className={cn('flex flex-col', className)}>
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
                onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                className={cn(
                  'bg-surface-card even:bg-table-hover/45 hover:bg-table-hover transition-colors duration-state-change',
                  onRowClick && 'cursor-pointer',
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

      {pagination && pagination.total_pages > 1 && onPageChange && (
        <div className="px-4 py-3 border-t border-border bg-surface/50 flex flex-wrap items-center justify-between gap-3">
          <span className="font-body text-body-sm text-outline tabular-nums">
            Halaman {pagination.page} dari {pagination.total_pages} ({pagination.total} data)
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={pagination.page <= 1}
              onClick={() => onPageChange(pagination.page - 1)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-border bg-surface-card font-label text-label-sm text-on-surface hover:bg-surface-muted disabled:opacity-40 disabled:pointer-events-none"
            >
              <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sebelumnya</span>
            </button>
            <button
              type="button"
              disabled={pagination.page >= pagination.total_pages}
              onClick={() => onPageChange(pagination.page + 1)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-border bg-surface-card font-label text-label-sm text-on-surface hover:bg-surface-muted disabled:opacity-40 disabled:pointer-events-none"
            >
              <span>Berikutnya</span>
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
