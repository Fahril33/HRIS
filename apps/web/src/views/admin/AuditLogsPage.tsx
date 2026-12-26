import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { type ColumnDef } from '@tanstack/react-table';
import { Eye, RefreshCw, ShieldAlert } from 'lucide-react';
import { Badge, Button, Card, CardContent, DataTable, Input, Modal, Select } from '@/components/ui';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import { useAuth } from '@/core/auth/AuthContext';
import { useRegionFilter } from '@/core/region/RegionFilterContext';
import { formatDateTimeId } from '@/features/admin-hr/formatters';

export interface AuditLogItem {
  id: string;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  before_data: unknown;
  after_data: unknown;
  actor_id: string | null;
  actor_name: string | null;
  actor_email: string | null;
  ip_address: string | null;
  created_at: string;
}

const ENTITY_OPTIONS = [
  { value: '', label: 'Semua Entitas' },
  { value: 'user', label: 'Karyawan (user)' },
  { value: 'satker', label: 'Satker (satker)' },
  { value: 'position', label: 'Jabatan (position)' },
  { value: 'shift', label: 'Shift (shift)' },
  { value: 'user_schedule', label: 'Jadwal Karyawan (user_schedule)' },
  { value: 'holiday', label: 'Hari Libur (holiday)' },
  { value: 'attendance', label: 'Absensi (attendance)' },
  { value: 'leave_request', label: 'Pengajuan Cuti (leave_request)' },
  { value: 'leave_type', label: 'Jenis Cuti (leave_type)' },
  { value: 'employee_compensation', label: 'Kompensasi (employee_compensation)' },
  { value: 'payslip', label: 'Slip Gaji (payslip)' },
  { value: 'daily_report', label: 'Laporan Harian (daily_report)' },
  { value: 'daily_report_item', label: 'Item Laporan Harian (daily_report_item)' },
  { value: 'app_setting', label: 'Pengaturan (app_setting)' },
];

function formatJsonPreview(value: unknown): string {
  if (value === null || value === undefined) return '—';
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function AuditLogsPage() {
  const { hasRole } = useAuth();
  const { activeRegion, activeTimezone } = useRegionFilter();
  const isSuperAdmin = hasRole('super_admin');
  const displayTz = activeRegion ? activeTimezone : undefined;

  const [actionFilter, setActionFilter] = useState('');
  const [entityType, setEntityType] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const [selectedLog, setSelectedLog] = useState<AuditLogItem | null>(null);

  const auditQuery = useQuery({
    queryKey: ['audit-logs', { actionFilter, entityType, fromDate, toDate, page, pageSize }],
    queryFn: () =>
      apiClient.getPaginated<AuditLogItem[]>('/audit-logs', {
        query: {
          page,
          limit: pageSize,
          action: actionFilter.trim() || undefined,
          entity_type: entityType || undefined,
          from: fromDate || undefined,
          to: toDate || undefined,
        },
      }),
  });

  const rows = auditQuery.data?.data ?? [];
  const pagination = auditQuery.data?.meta;

  const columns = useMemo<ColumnDef<AuditLogItem>[]>(
    () => [
      {
        id: 'created_at',
        header: 'Waktu (UTC/Lokal)',
        accessorKey: 'created_at',
        cell: ({ row }) => (
          <span className="font-mono text-mono-sm text-on-surface-card tabular-nums whitespace-nowrap">
            {formatDateTimeId(row.original.created_at, displayTz)}
          </span>
        ),
      },
      {
        id: 'action',
        header: 'Aksi',
        accessorKey: 'action',
        cell: ({ row }) => (
          <Badge variant="dark" className="font-mono text-[11px]">
            {row.original.action}
          </Badge>
        ),
      },
      {
        id: 'entity',
        header: 'Entitas',
        accessorFn: (row) => row.entity_type ?? '',
        cell: ({ row }) => (
          <div className="flex flex-col min-w-0">
            <span className="font-label text-label-md text-on-surface-card">
              {row.original.entity_type ?? '—'}
            </span>
            {row.original.entity_id && (
              <span className="font-mono text-[11px] text-outline truncate max-w-[180px]">
                {row.original.entity_id}
              </span>
            )}
          </div>
        ),
      },
      {
        id: 'actor',
        header: 'Aktor',
        accessorFn: (row) => row.actor_name ?? row.actor_email ?? '',
        cell: ({ row }) => (
          <div className="flex flex-col min-w-0">
            <span className="font-label text-label-md text-on-surface-card truncate">
              {row.original.actor_name ?? 'Sistem'}
            </span>
            <span className="font-body text-body-sm text-outline truncate">
              {row.original.actor_email ?? row.original.ip_address ?? '—'}
            </span>
          </div>
        ),
      },
      {
        id: 'ip',
        header: 'IP',
        accessorKey: 'ip_address',
        cell: ({ row }) => (
          <span className="font-mono text-mono-sm text-outline tabular-nums">
            {row.original.ip_address ?? '—'}
          </span>
        ),
      },
      {
        id: 'actions',
        header: () => <div className="text-right">Detail</div>,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex justify-end">
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Eye className="w-3.5 h-3.5" />}
              onClick={() => setSelectedLog(row.original)}
            >
              Lihat Data
            </Button>
          </div>
        ),
      },
    ],
    [],
  );

  return (
    <div className="flex flex-col gap-5">
      <Card>
        <CardContent className="p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-5 h-5 text-accent shrink-0" aria-hidden="true" />
            <div>
              <h2 className="font-title text-title-lg text-on-surface-card">Audit Log Sistem</h2>
              <p className="font-body text-body-sm text-outline">
                {isSuperAdmin
                  ? 'Catatan perubahan data seluruh Satker secara kronologis (read-only).'
                  : 'Catatan perubahan data pada Satker Anda (read-only).'}
              </p>
            </div>
          </div>

          <Button
            variant="secondary"
            size="md"
            loading={auditQuery.isFetching}
            leftIcon={<RefreshCw className="w-4 h-4" />}
            onClick={() => void auditQuery.refetch()}
          >
            Muat Ulang
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Input
            label="Filter Aksi"
            list="audit-action-suggestions"
            placeholder="cth: EMPLOYEE_CREATED"
            value={actionFilter}
            onChange={(e) => {
              setActionFilter(e.target.value);
              setPage(1);
            }}
          />
          <datalist id="audit-action-suggestions">
            <option value="EMPLOYEE_CREATED" />
            <option value="EMPLOYEE_UPDATED" />
            <option value="ATTENDANCE_CORRECTED" />
            <option value="LEAVE_APPROVED" />
            <option value="LEAVE_REJECTED" />
            <option value="LEAVE_REVOKED" />
            <option value="COMPENSATION_UPDATED" />
            <option value="PAYSLIP_GENERATED" />
            <option value="PAYSLIP_PUBLISHED" />
            <option value="DAILY_REPORT_SUBMITTED" />
            <option value="SATKER_UPDATED" />
            <option value="SHIFT_UPDATED" />
            <option value="HOLIDAY_CREATED" />
          </datalist>
          <Select
            id="audit-entity-select"
            label="Tipe Entitas"
            value={entityType}
            onChange={(e) => {
              setEntityType(e.target.value);
              setPage(1);
            }}
            options={ENTITY_OPTIONS}
          />
          <Input
            label="Dari Tanggal"
            type="date"
            max={toDate || undefined}
            value={fromDate}
            onChange={(e) => {
              const next = e.target.value;
              setFromDate(next);
              if (toDate && next && next > toDate) setToDate(next);
              setPage(1);
            }}
          />
          <Input
            label="Sampai Tanggal"
            type="date"
            min={fromDate || undefined}
            value={toDate}
            onChange={(e) => {
              const next = e.target.value;
              setToDate(next);
              if (fromDate && next && next < fromDate) setFromDate(next);
              setPage(1);
            }}
          />
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <DataTable
          columns={columns}
          data={rows}
          isLoading={auditQuery.isLoading}
          isError={auditQuery.isError}
          errorTitle="Gagal memuat log audit"
          errorMessage={
            auditQuery.error instanceof ApiClientError
              ? auditQuery.error.message
              : 'Terjadi kesalahan saat mengambil catatan audit.'
          }
          onRetry={() => void auditQuery.refetch()}
          pagination={pagination}
          onPageChange={setPage}
          getRowId={(r) => r.id}
          emptyTitle="Belum ada catatan audit"
          emptyDescription="Tidak ada riwayat aktivitas yang cocok dengan filter saat ini."
        />
      </Card>

      <Modal
        open={Boolean(selectedLog)}
        onClose={() => setSelectedLog(null)}
        title={selectedLog ? `Detail Audit — ${selectedLog.action}` : 'Detail Audit'}
        size="lg"
      >
        {selectedLog && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-body-sm">
              <div className="rounded border border-border bg-surface p-3">
                <span className="font-label text-label-sm text-outline block">Aktor</span>
                <span className="font-label text-label-md text-on-surface">
                  {selectedLog.actor_name ?? 'Sistem'} ({selectedLog.actor_email ?? '—'})
                </span>
              </div>
              <div className="rounded border border-border bg-surface p-3">
                <span className="font-label text-label-sm text-outline block">Waktu &amp; IP</span>
                <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                  {formatDateTimeId(selectedLog.created_at, displayTz)} · {selectedLog.ip_address ?? '—'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <span className="font-label text-label-md text-on-surface-card">Before Data</span>
                <pre className="rounded border border-border bg-surface p-3 font-mono text-[11px] text-on-surface overflow-auto max-h-72 whitespace-pre-wrap break-all">
                  {formatJsonPreview(selectedLog.before_data)}
                </pre>
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="font-label text-label-md text-on-surface-card">After Data</span>
                <pre className="rounded border border-border bg-surface p-3 font-mono text-[11px] text-on-surface overflow-auto max-h-72 whitespace-pre-wrap break-all">
                  {formatJsonPreview(selectedLog.after_data)}
                </pre>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

export default AuditLogsPage;
