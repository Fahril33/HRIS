import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Cloud, Database, HardDrive, RefreshCw, ShieldCheck, AlertTriangle } from 'lucide-react';
import type { BackupStatusItem } from '@hris/shared';
import { Badge, Button, Card, CardContent, useToast } from '@/components/ui';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import { formatDateTimeId } from '@/features/admin-hr/formatters';

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function BackupStatusPanel() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [endpointReady, setEndpointReady] = useState(true);

  const backupsQuery = useQuery({
    queryKey: ['admin', 'backups'],
    queryFn: async (): Promise<BackupStatusItem[]> => {
      try {
        const res = await apiClient.get<BackupStatusItem[]>('/admin/backups');
        setEndpointReady(true);
        return Array.isArray(res) ? res : [];
      } catch (err) {
        if (err instanceof ApiClientError && (err.status === 404 || err.status === 501)) {
          setEndpointReady(false);
          return [];
        }
        throw err;
      }
    },
    retry: false,
    staleTime: 60_000,
  });

  const triggerMutation = useMutation({
    mutationFn: () =>
      apiClient.post<BackupStatusItem>(
        '/admin/backups/trigger',
        { backup_type: 'FULL' },
        { criticalOperation: 'mutation' },
      ),
    onSuccess: () => {
      toast.success('Backup manual dimulai', 'Riwayat akan diperbarui otomatis setelah selesai.');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'backups'] });
    },
    onError: (err) => {
      if (err instanceof ApiClientError && (err.status === 404 || err.status === 501)) {
        setEndpointReady(false);
        toast.warning(
          'Endpoint backup belum aktif',
          'Menunggu deployment endpoint /api/v1/admin/backups dari tim Backend.',
        );
        return;
      }
      toast.error(
        'Gagal memicu backup',
        err instanceof ApiClientError ? err.message : 'Terjadi kesalahan.',
      );
    },
  });

  const backups = backupsQuery.data ?? [];
  const latestDb = backups.find((b) => b.backup_type === 'DATABASE' || b.backup_type === 'FULL');
  const latestMedia = backups.find((b) => b.backup_type === 'MEDIA' || b.backup_type === 'FULL');

  return (
    <div className="flex flex-col gap-4" data-testid="admin-backup-status-panel">
      <Card>
        <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-md bg-accent-bg text-accent flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-title text-title-md text-on-surface-card">
                  Status &amp; Pemulihan Backup Sistem
                </h2>
                <Badge variant={endpointReady ? 'success' : 'warning'} size="sm">
                  {endpointReady ? 'Terhubung ke Server' : 'Shell UI — Menunggu Endpoint BE'}
                </Badge>
              </div>
              <p className="font-body text-body-sm text-outline mt-0.5">
                Pemantauan pencadangan otomatis Database PostgreSQL dan Object Storage (selfie, avatar, laporan, lampiran ESS, TTD).
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              loading={backupsQuery.isFetching}
              leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={() => void backupsQuery.refetch()}
            >
              Segarkan
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!endpointReady}
              loading={triggerMutation.isPending}
              leftIcon={<Cloud className="w-3.5 h-3.5" />}
              onClick={() => triggerMutation.mutate()}
            >
              Jalankan Backup Manual
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card>
          <CardContent className="p-4 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 font-label text-label-md text-on-surface-card">
                <Database className="w-4 h-4 text-accent" aria-hidden="true" />
                Database PostgreSQL
              </span>
              <Badge variant={latestDb?.status === 'SUCCESS' ? 'success' : 'muted'} size="sm">
                {latestDb ? latestDb.status : 'Terjadwal Harian'}
              </Badge>
            </div>
            <p className="font-body text-body-sm text-outline">
              Backup terkompresi &amp; terenkripsi (retensi 7 hari harian / 30 hari bulanan) ke off-site storage.
            </p>
            <div className="text-[12px] font-mono text-on-surface-muted pt-1 border-t border-border flex items-center justify-between">
              <span>Terakhir: {latestDb ? formatDateTimeId(latestDb.created_at) : 'Belum ada log'}</span>
              <span>{formatBytes(latestDb?.size_bytes)}</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 font-label text-label-md text-on-surface-card">
                <HardDrive className="w-4 h-4 text-accent" aria-hidden="true" />
                Media &amp; Dokumen Storage
              </span>
              <Badge variant={latestMedia?.status === 'SUCCESS' ? 'success' : 'muted'} size="sm">
                {latestMedia ? latestMedia.status : 'Sinkronisasi Berkala'}
              </Badge>
            </div>
            <p className="font-body text-body-sm text-outline">
              Mencakup foto selfie absensi, foto profil, foto laporan harian, lampiran surat sakit, dan TTD digital.
            </p>
            <div className="text-[12px] font-mono text-on-surface-muted pt-1 border-t border-border flex items-center justify-between">
              <span>Terakhir: {latestMedia ? formatDateTimeId(latestMedia.created_at) : 'Belum ada log'}</span>
              <span>{formatBytes(latestMedia?.size_bytes)}</span>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent className="p-4 flex flex-col gap-3">
          <h3 className="font-title text-title-sm text-on-surface-card">Riwayat Eksekusi Backup</h3>
          {backups.length === 0 ? (
            <div className="rounded-md border border-dashed border-border bg-surface p-5 text-center flex flex-col items-center gap-1.5">
              {endpointReady ? (
                <CheckCircle2 className="w-6 h-6 text-outline/60" aria-hidden="true" />
              ) : (
                <AlertTriangle className="w-6 h-6 text-warning" aria-hidden="true" />
              )}
              <p className="font-label text-label-md text-on-surface-card">
                {endpointReady
                  ? 'Belum ada riwayat backup tercatat'
                  : 'Endpoint /api/v1/admin/backups sedang disiapkan tim Backend'}
              </p>
              <p className="font-body text-body-sm text-outline max-w-md">
                {endpointReady
                  ? 'Klik "Jalankan Backup Manual" untuk memulai snapshot pertama atau tunggu jadwal cron otomatis.'
                  : 'Panel ini akan otomatis menampilkan riwayat checksum, lokasi off-site, dan tombol trigger begitu layanan backup BE aktif.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-body-sm">
                <thead>
                  <tr className="border-b border-border text-outline font-label text-label-sm">
                    <th className="py-2 pr-3">Waktu</th>
                    <th className="py-2 px-3">Tipe</th>
                    <th className="py-2 px-3">Status</th>
                    <th className="py-2 px-3">Ukuran</th>
                    <th className="py-2 pl-3">Lokasi / Checksum</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {backups.map((b) => (
                    <tr key={b.id}>
                      <td className="py-2 pr-3 font-mono text-[12px] tabular-nums">
                        {formatDateTimeId(b.created_at)}
                      </td>
                      <td className="py-2 px-3 font-label">{b.backup_type}</td>
                      <td className="py-2 px-3">
                        <Badge
                          variant={
                            b.status === 'SUCCESS'
                              ? 'success'
                              : b.status === 'FAILED'
                                ? 'error'
                                : 'warning'
                          }
                          size="sm"
                        >
                          {b.status}
                        </Badge>
                      </td>
                      <td className="py-2 px-3 font-mono text-[12px] tabular-nums">
                        {formatBytes(b.size_bytes)}
                      </td>
                      <td className="py-2 pl-3 font-mono text-[11px] text-outline truncate max-w-[220px]">
                        {b.storage_location || b.checksum || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
