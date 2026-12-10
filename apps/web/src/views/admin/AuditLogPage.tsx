import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { Download, Eye, Filter, Search } from 'lucide-react';
import { AUDIT_ACTIONS, type AuditLog } from '@hris/shared';
import { useRegionFilter } from '@/core/region/RegionFilterContext';
import { apiClient } from '@/core/connection/apiClient';
import {
  Badge,
  Button,
  Card,
  CardContent,
  DataTable,
  Input,
  Modal,
  Select,
  useToast,
} from '@/components/ui';
import { formatDateTimeId } from '@/features/admin-hr/formatters';
import { JsonDiffViewer } from '@/features/admin-hr/JsonDiffViewer';

const TABLE_OPTIONS = [
  { value: '', label: 'Semua Tabel / Modul' },
  { value: 'users_profile', label: 'users_profile (Karyawan)' },
  { value: 'attendances', label: 'attendances (Absensi)' },
  { value: 'ess_requests', label: 'ess_requests (ESS)' },
  { value: 'monthly_deductions', label: 'monthly_deductions (Potongan)' },
  { value: 'deduction_rules', label: 'deduction_rules (Aturan Potongan)' },
  { value: 'regions', label: 'regions (Wilayah)' },
  { value: 'work_locations', label: 'work_locations (Site Geofence)' },
  { value: 'shifts', label: 'shifts (Shift)' },
  { value: 'employee_shifts', label: 'employee_shifts (Jadwal Shift)' },
  { value: 'holidays', label: 'holidays (Hari Libur)' },
  { value: 'job_postings', label: 'job_postings (Lowongan)' },
  { value: 'applicants', label: 'applicants (Pelamar)' },
];

const ACTION_BADGE_VARIANT: Record<string, 'success' | 'warning' | 'error' | 'accent' | 'default'> = {
  INSERT: 'success',
  CONVERT: 'success',
  UPDATE: 'warning',
  CORRECTION: 'warning',
  DELETE: 'error',
  FINALIZE: 'accent',
};

function escapeCsvCell(val: unknown): string {
  const str = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function AuditLogPage() {
  const { regionId, regions, activeTimezone } = useRegionFilter();
  const toast = useToast();

  const [tableName, setTableName] = useState('');
  const [action, setAction] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const [selectedLog, setSelectedLog] = useState<AuditLog | null>(null);

  const regionNameById = useMemo(() => {
    const map = new Map<string, string>();
    regions.forEach((r) => map.set(r.id, r.name));
    return map;
  }, [regions]);

  const auditQuery = useQuery({
    queryKey: [
      'audit-logs',
      { regionId, tableName, action, dateFrom, dateTo, search, page, pageSize },
    ],
    queryFn: () =>
      apiClient.getPaginated<AuditLog[]>('/audit-logs', {
        query: {
          region_id: regionId ?? undefined,
          table_name: tableName || undefined,
          action: action || undefined,
          date_from: dateFrom || undefined,
          date_to: dateTo || undefined,
          search: search.trim() || undefined,
          page,
          page_size: pageSize,
        },
      }),
  });

  const rows = auditQuery.data?.data ?? [];
  const pagination = auditQuery.data?.meta;

  const handleExportCsv = () => {
    if (rows.length === 0) {
      toast.warning('Tidak ada log untuk diunduh');
      return;
    }

    const header = [
      'id',
      'created_at',
      'actor_id',
      'region',
      'table_name',
      'action',
      'record_id',
      'old_data',
      'new_data',
    ];
    const lines = [
      header.join(','),
      ...rows.map((r) =>
        [
          r.id,
          r.created_at,
          r.actor_id ?? '',
          r.region_id ? (regionNameById.get(r.region_id) ?? r.region_id) : 'Global',
          r.table_name,
          r.action,
          r.record_id ?? '',
          r.old_data ? JSON.stringify(r.old_data) : '',
          r.new_data ? JSON.stringify(r.new_data) : '',
        ]
          .map(escapeCsvCell)
          .join(','),
      ),
    ];

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `audit-logs-page-${page}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success('CSV audit log diunduh');
  };

  const columns = useMemo<ColumnDef<AuditLog, unknown>[]>(
    () => [
      {
        id: 'created_at',
        header: 'Waktu',
        accessorKey: 'created_at',
        cell: ({ row }) => (
          <span className="font-mono text-mono-sm text-on-surface-muted tabular-nums whitespace-nowrap">
            {formatDateTimeId(row.original.created_at, activeTimezone)}
          </span>
        ),
      },
      {
        id: 'actor',
        header: 'Aktor & Wilayah',
        accessorKey: 'actor_id',
        cell: ({ row }) => (
          <div className="flex flex-col">
            <span className="font-mono text-mono-sm text-on-surface-card tabular-nums">
              {row.original.actor_id ? row.original.actor_id.slice(0, 12) + '…' : 'System'}
            </span>
            <span className="font-body text-body-sm text-outline">
              {row.original.region_id
                ? (regionNameById.get(row.original.region_id) ?? row.original.region_id.slice(0, 8))
                : 'Global'}
            </span>
          </div>
        ),
      },
      {
        id: 'table_name',
        header: 'Tabel / Modul',
        accessorKey: 'table_name',
        cell: ({ row }) => (
          <Badge variant="accent" className="font-mono">
            {row.original.table_name}
          </Badge>
        ),
      },
      {
        id: 'action',
        header: 'Aksi',
        accessorKey: 'action',
        cell: ({ row }) => (
          <Badge variant={ACTION_BADGE_VARIANT[row.original.action] ?? 'default'}>
            {row.original.action}
          </Badge>
        ),
      },
      {
        id: 'record_id',
        header: 'Record ID',
        accessorKey: 'record_id',
        cell: ({ row }) => (
          <span className="font-mono text-mono-sm text-outline tabular-nums">
            {row.original.record_id ?? '—'}
          </span>
        ),
      },
      {
        id: 'diff',
        header: () => <div className="text-right">Perubahan Data</div>,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="text-right">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setSelectedLog(row.original)}
              leftIcon={<Eye className="w-3.5 h-3.5 text-accent" />}
            >
              Lihat Diff JSON
            </Button>
          </div>
        ),
      },
    ],
    [activeTimezone, regionNameById],
  );

  return (
    <div className="flex flex-col gap-5">
      {/* Filter Control Bar matching Stitch D9 */}
      <Card>
        <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <Filter className="w-4 h-4 text-outline hidden sm:block" aria-hidden="true" />
            <Input
              aria-label="Cari record ID atau tabel"
              placeholder="Cari record ID, tabel, aksi..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              leftIcon={<Search className="w-4 h-4" />}
              wrapperClassName="w-56"
            />
            <Select
              aria-label="Filter tabel"
              value={tableName}
              onChange={(e) => {
                setTableName(e.target.value);
                setPage(1);
              }}
              options={TABLE_OPTIONS}
              wrapperClassName="w-56"
            />
            <Select
              aria-label="Filter aksi"
              value={action}
              onChange={(e) => {
                setAction(e.target.value);
                setPage(1);
              }}
              options={[
                { value: '', label: 'Semua Aksi' },
                ...AUDIT_ACTIONS.map((a) => ({ value: a, label: a })),
              ]}
              wrapperClassName="w-40"
            />
            <Input
              type="date"
              aria-label="Tanggal awal"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              wrapperClassName="w-40"
            />
            <Input
              type="date"
              aria-label="Tanggal akhir"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              wrapperClassName="w-40"
            />
            {(tableName || action || dateFrom || dateTo || search) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setTableName('');
                  setAction('');
                  setDateFrom('');
                  setDateTo('');
                  setSearch('');
                  setPage(1);
                }}
              >
                Reset
              </Button>
            )}
          </div>

          <Button
            variant="dark"
            disabled={rows.length === 0}
            onClick={handleExportCsv}
            leftIcon={<Download className="w-4 h-4" />}
          >
            Unduh Log CSV
          </Button>
        </CardContent>
      </Card>

      {/* Audit Logs DataTable */}
      <Card className="overflow-hidden">
        <DataTable
          columns={columns}
          data={rows}
          isLoading={auditQuery.isLoading}
          pagination={pagination}
          onPageChange={setPage}
          getRowId={(r) => String(r.id)}
          emptyTitle="Tidak ada catatan audit log"
          emptyDescription="Belum ada aktivitas sensitif yang cocok dengan filter tabel, aksi, wilayah, atau rentang tanggal saat ini."
        />
      </Card>

      {/* JSON old_data / new_data Diff Modal */}
      <Modal
        open={Boolean(selectedLog)}
        onClose={() => setSelectedLog(null)}
        title={`Detail Perubahan Audit #${selectedLog?.id ?? ''}`}
        description={
          selectedLog
            ? `${selectedLog.table_name} • ${selectedLog.action} • ${formatDateTimeId(selectedLog.created_at, activeTimezone)}`
            : undefined
        }
        size="xl"
        footer={
          <Button variant="secondary" onClick={() => setSelectedLog(null)}>
            Tutup
          </Button>
        }
      >
        {selectedLog && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-md bg-surface-muted border border-border text-body-sm">
              <div>
                <span className="text-outline block">Aktor ID</span>
                <span className="font-mono text-mono-sm text-on-surface break-all">
                  {selectedLog.actor_id ?? 'System'}
                </span>
              </div>
              <div>
                <span className="text-outline block">Record ID</span>
                <span className="font-mono text-mono-sm text-on-surface break-all">
                  {selectedLog.record_id ?? '—'}
                </span>
              </div>
              <div>
                <span className="text-outline block">Wilayah</span>
                <span className="font-label text-on-surface">
                  {selectedLog.region_id
                    ? (regionNameById.get(selectedLog.region_id) ?? selectedLog.region_id)
                    : 'Global'}
                </span>
              </div>
            </div>

            <JsonDiffViewer oldData={selectedLog.old_data} newData={selectedLog.new_data} />
          </div>
        )}
      </Modal>
    </div>
  );
}

export default AuditLogPage;
