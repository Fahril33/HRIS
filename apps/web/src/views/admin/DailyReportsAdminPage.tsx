import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ColumnDef } from '@tanstack/react-table';
import { Eye, FileDown, FileText, RefreshCw, Search } from 'lucide-react';
import { Badge, Button, Card, CardContent, DataTable, InfoTooltip, Input, Modal, QueryErrorState, useToast } from '@/components/ui';
import { useAuth } from '@/core/auth/AuthContext';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import { useRegionFilter } from '@/core/region/RegionFilterContext';
import { downloadBlob, formatDateShort } from '@/features/admin-ops/format';
import type { DailyReportDTO, DailyReportSettingsData } from '@/features/daily-reports/types';

export function DailyReportsAdminPage() {
  const { hasRole } = useAuth();
  const { regionId } = useRegionFilter();
  const [searchParams] = useSearchParams();
  const toast = useToast();
  const queryClient = useQueryClient();

  const isSuperAdmin = hasRole('super_admin');
  const [dateFrom, setDateFrom] = useState(() => searchParams.get('date_from') ?? '');
  const [dateTo, setDateTo] = useState(() => searchParams.get('date_to') ?? '');
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  useEffect(() => {
    const trimmed = searchTerm.trim().slice(0, 100);
    const timer = window.setTimeout(() => {
      setDebouncedSearch(trimmed);
      setPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchTerm]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [backdateConfirmNext, setBackdateConfirmNext] = useState<boolean | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  useEffect(() => {
    setPage(1);
    setSelectedId(null);
  }, [regionId]);

  const settingsQuery = useQuery({
    queryKey: ['daily-reports', 'settings'],
    queryFn: () => apiClient.get<DailyReportSettingsData>('/daily-reports/settings'),
  });

  const reportsQuery = useQuery({
    queryKey: ['daily-reports', 'admin-list', { regionId, dateFrom, dateTo, debouncedSearch, page, pageSize }],
    queryFn: () =>
      apiClient.getPaginated<DailyReportDTO[]>('/daily-reports', {
        query: {
          satker_id: regionId ?? undefined,
          date_from: dateFrom || undefined,
          date_to: dateTo || undefined,
          search: debouncedSearch || undefined,
          page,
          limit: pageSize,
        },
      }),
  });

  const detailQuery = useQuery({
    queryKey: ['daily-reports', 'detail', selectedId],
    queryFn: () => apiClient.get<DailyReportDTO>(`/daily-reports/${selectedId}`),
    enabled: Boolean(selectedId),
  });

  const toggleBackdateMutation = useMutation({
    mutationFn: (nextEnabled: boolean) =>
      apiClient.patch<DailyReportSettingsData>(
        '/daily-reports/settings',
        { backdate_enabled: nextEnabled },
        { criticalOperation: 'mutation' },
      ),
    onSuccess: (updated) => {
      toast.success(
        updated.backdate_enabled
          ? 'Mode backdate laporan harian diaktifkan'
          : 'Mode backdate laporan harian dimatikan',
      );
      void queryClient.invalidateQueries({ queryKey: ['daily-reports', 'settings'] });
    },
    onError: (err) => {
      toast.error(
        'Gagal mengubah pengaturan backdate',
        err instanceof ApiClientError ? err.message : 'Terjadi kesalahan.',
      );
    },
  });

  const handleDownloadPdf = async (id: string) => {
    if (downloadingId) return;
    setDownloadingId(id);
    try {
      const { blob, filename } = await (await import('@/features/documents/pdf')).daily(id);
      downloadBlob(blob, filename ?? `laporan-harian-${id}.pdf`);
      toast.success('PDF siap', 'Unduhan dimulai. Periksa daftar unduhan browser.');
    } catch (err) {
      toast.error(
        'Gagal mengunduh PDF',
        err instanceof ApiClientError ? err.message : 'Terjadi kesalahan.',
      );
    } finally {
      setDownloadingId(null);
    }
  };

  const rows = reportsQuery.data?.data ?? [];
  const pagination = reportsQuery.data?.meta;
  const settings = settingsQuery.data;
  const activeDetail = detailQuery.data;

  const columns = useMemo<ColumnDef<DailyReportDTO>[]>(
    () => [
      {
        id: 'report_date',
        header: 'Tanggal',
        accessorKey: 'report_date',
        cell: ({ row }) => (
          <span className="font-label text-label-md text-on-surface-card tabular-nums whitespace-nowrap">
            {formatDateShort(row.original.report_date)}
          </span>
        ),
      },
      {
        id: 'employee',
        header: 'Karyawan',
        accessorKey: 'employee_name',
        cell: ({ row }) => (
          <div className="flex flex-col min-w-0">
            <span className="font-label text-label-md text-on-surface-card truncate">
              {row.original.employee_name}
            </span>
            <span className="font-mono text-mono-sm text-outline">
              {row.original.employee_code ?? '—'} · {row.original.satker_name ?? '—'}
            </span>
          </div>
        ),
      },
      {
        id: 'summary',
        header: 'Ringkasan',
        accessorKey: 'summary',
        cell: ({ row }) => (
          <span className="font-body text-body-sm text-on-surface-muted line-clamp-2 max-w-md">
            {row.original.summary || '—'}
          </span>
        ),
      },
      {
        id: 'item_count',
        header: 'Foto',
        accessorKey: 'item_count',
        cell: ({ row }) => (
          <Badge variant="muted">{row.original.item_count} item</Badge>
        ),
      },
      {
        id: 'status',
        header: 'Status',
        accessorKey: 'status',
        cell: ({ row }) => (
          <Badge variant={row.original.status === 'SUBMITTED' ? 'success' : 'warning'}>
            {row.original.status}
          </Badge>
        ),
      },
      {
        id: 'actions',
        header: () => <div className="text-right">Aksi</div>,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex justify-end gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Eye className="w-3.5 h-3.5" />}
              onClick={() => setSelectedId(row.original.id)}
            >
              Detail
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={Boolean(downloadingId)}
                loading={downloadingId === row.original.id}
              leftIcon={<FileDown className="w-3.5 h-3.5" />}
              onClick={() => void handleDownloadPdf(row.original.id)}
            >
              PDF
            </Button>
          </div>
        ),
      },
    ],
    [downloadingId],
  );

  return (
    <div className="flex flex-col gap-5">
      <Card>
        <CardContent className="p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <FileText className="w-5 h-5 text-accent shrink-0" aria-hidden="true" />
            <div>
              <h2 className="font-title text-title-lg text-on-surface-card">
                Laporan Harian Kegiatan
              </h2>
              <p className="font-body text-body-sm text-outline">
                Rekap laporan kegiatan harian beserta dokumentasi foto yang telah dikirim karyawan.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {isSuperAdmin && settings && (
              <div className="inline-flex items-center gap-1.5">
                <Button
                  variant={settings.backdate_enabled ? 'dark' : 'secondary'}
                  size="md"
                  loading={toggleBackdateMutation.isPending}
                  onClick={() => setBackdateConfirmNext(!settings.backdate_enabled)}
                >
                  {settings.backdate_enabled ? 'Backdate: Aktif' : 'Backdate: Nonaktif'}
                </Button>
                <InfoTooltip
                  align="right"
                  label="Info toggle backdate laporan harian"
                  text={
                    settings.backdate_enabled
                      ? `Mode Backdate aktif: seluruh karyawan dapat membuat laporan untuk tanggal sebelumnya (${formatDateShort(settings.min_allowed_date)} s.d. ${formatDateShort(settings.max_allowed_date)}).`
                      : 'Mode Backdate nonaktif: karyawan hanya dapat membuat laporan untuk tanggal berjalan. Aktifkan untuk mengizinkan laporan tanggal sebelumnya sesuai batas server.'
                  }
                />
              </div>
            )}
            <Button
              variant="secondary"
              size="md"
              loading={reportsQuery.isFetching}
              leftIcon={<RefreshCw className="w-4 h-4" />}
              onClick={() => void reportsQuery.refetch()}
            >
              Muat Ulang
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <Input
            label="Cari Karyawan"
            placeholder="Nama, kode, NIK, atau email..."
            maxLength={100}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            leftIcon={<Search className="w-4 h-4 text-outline" />}
          />
          <Input
            label="Dari Tanggal"
            type="date"
            max={dateTo || undefined}
            value={dateFrom}
            onChange={(e) => {
              const next = e.target.value;
              setDateFrom(next);
              if (dateTo && next && next > dateTo) setDateTo(next);
              setPage(1);
            }}
          />
          <Input
            label="Sampai Tanggal"
            type="date"
            min={dateFrom || undefined}
            value={dateTo}
            onChange={(e) => {
              const next = e.target.value;
              setDateTo(next);
              if (dateFrom && next && next < dateFrom) setDateFrom(next);
              setPage(1);
            }}
          />
          {settings && (
            <div className="rounded border border-border bg-surface px-3 py-2 text-body-sm text-outline">
              Rentang input karyawan: {formatDateShort(settings.min_allowed_date)} –{' '}
              {formatDateShort(settings.max_allowed_date)}
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <DataTable
          columns={columns}
          data={rows}
          isLoading={reportsQuery.isLoading}
          isError={reportsQuery.isError}
          errorTitle="Gagal memuat laporan harian"
          errorMessage={
            reportsQuery.error instanceof ApiClientError
              ? reportsQuery.error.message
              : 'Terjadi kesalahan saat mengambil daftar laporan harian.'
          }
          onRetry={() => void reportsQuery.refetch()}
          pagination={pagination}
          onPageChange={setPage}
          getRowId={(r) => r.id}
          emptyTitle="Belum ada laporan harian"
          emptyDescription="Laporan harian yang dikirim oleh karyawan akan tampil di sini."
        />
      </Card>

      <Modal
        open={Boolean(selectedId)}
        onClose={() => setSelectedId(null)}
        title={
          activeDetail
            ? `Laporan ${activeDetail.employee_name} — ${formatDateShort(activeDetail.report_date)}`
            : 'Detail Laporan Harian'
        }
        size="lg"
      >
        {detailQuery.isLoading ? (
          <div className="py-8 text-center font-body text-body-sm text-outline">
            Memuat detail laporan...
          </div>
        ) : detailQuery.isError || !activeDetail ? (
          <QueryErrorState
            title="Gagal memuat detail laporan"
            message={
              detailQuery.error instanceof ApiClientError
                ? detailQuery.error.message
                : 'Detail laporan tidak dapat diambil. Silakan coba lagi.'
            }
            onRetry={() => void detailQuery.refetch()}
            isRetrying={detailQuery.isFetching}
          />
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <div className="text-body-sm text-outline">
                {activeDetail.satker_name ?? '—'} · {activeDetail.employee_code ?? '—'}
              </div>
              <Button
                variant="secondary"
                size="sm"
                disabled={Boolean(downloadingId)}
                loading={downloadingId === activeDetail.id}
                leftIcon={<FileDown className="w-3.5 h-3.5" />}
                onClick={() => void handleDownloadPdf(activeDetail.id)}
              >
                Unduh PDF
              </Button>
            </div>

            <div className="rounded border border-border bg-surface p-3 text-body-sm text-on-surface">
              {activeDetail.summary || 'Tidak ada ringkasan kegiatan.'}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(activeDetail.items ?? []).map((item) => (
                <div
                  key={item.id}
                  className="rounded border border-border bg-surface p-2.5 flex flex-col gap-2"
                >
                  {item.photo_url ? (
                    <img
                      src={item.photo_url}
                      alt={item.description}
                      className="w-full h-40 object-cover rounded bg-surface-muted"
                    />
                  ) : (
                    <div className="w-full h-40 rounded bg-surface-muted flex items-center justify-center text-body-sm text-outline">
                      Foto tidak tersedia
                    </div>
                  )}
                  <div>
                    {item.activity_time && (
                      <span className="font-mono text-[11px] text-accent block">
                        {item.activity_time}
                      </span>
                    )}
                    <p className="font-body text-body-sm text-on-surface">{item.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>
      {/* Backdate Toggle Confirmation Modal */}
      <Modal
        open={backdateConfirmNext !== null}
        onClose={() => !toggleBackdateMutation.isPending && setBackdateConfirmNext(null)}
        title={backdateConfirmNext ? 'Aktifkan Backdate Laporan Harian?' : 'Nonaktifkan Backdate Laporan Harian?'}
        size="sm"
        footer={
          <>
            <Button
              variant="secondary"
              disabled={toggleBackdateMutation.isPending}
              onClick={() => setBackdateConfirmNext(null)}
            >
              Batal
            </Button>
            <Button
              variant="primary"
              loading={toggleBackdateMutation.isPending}
              onClick={() => {
                if (backdateConfirmNext === null) return;
                toggleBackdateMutation.mutate(backdateConfirmNext, {
                  onSettled: () => setBackdateConfirmNext(null),
                });
              }}
            >
              {backdateConfirmNext ? 'Ya, Aktifkan' : 'Ya, Nonaktifkan'}
            </Button>
          </>
        }
      >
        <p className="font-body text-body-sm text-on-surface-muted">
          {backdateConfirmNext
            ? 'Mengaktifkan backdate mengizinkan seluruh karyawan membuat laporan harian untuk tanggal sebelumnya sesuai batas jendela server.'
            : 'Menonaktifkan backdate membatasi seluruh karyawan agar hanya dapat membuat laporan untuk tanggal berjalan.'}
        </p>
      </Modal>
    </div>
  );
}

export default DailyReportsAdminPage;
