import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Search, Settings2, UserCheck, XCircle } from 'lucide-react';
import { Badge, Button, Card, CardContent, Input, Modal, QueryErrorState, useToast } from '@/components/ui';
import { useAuth } from '@/core/auth/AuthContext';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import { useRegionFilter } from '@/core/region/RegionFilterContext';
import { getLocalTodayIso } from './format';

interface RegistrationWindow {
  is_open: boolean;
  ends_at?: string | null;
  require_hrd_approval: boolean;
}

interface PendingEmployee {
  id: string;
  nik?: string | null;
  full_name: string;
  email: string;
  phone?: string | null;
  account_status?: string;
  satker?: { id: string; code?: string; name: string } | null;
  position?: { id: string; code?: string; name: string } | null;
  created_at: string;
}

export function RegistrationVerifyTabPanel() {
  const { hasRole } = useAuth();
  const isSuperAdmin = hasRole('super_admin');
  const toast = useToast();
  const queryClient = useQueryClient();
  const { regionId, activeTimezone } = useRegionFilter();
  const [joinDate, setJoinDate] = useState<string>(() => getLocalTodayIso(activeTimezone));
  const [searchPending, setSearchPending] = useState('');

  const { data: regWindow } = useQuery({
    queryKey: ['settings', 'registration'],
    queryFn: () => apiClient.get<RegistrationWindow>('/settings/registration'),
    enabled: isSuperAdmin,
  });

  const [isOpen, setIsOpen] = useState(true);
  const [endsAt, setEndsAt] = useState('');
  const [requireApproval, setRequireApproval] = useState(true);
  const [verifyTarget, setVerifyTarget] = useState<{
    emp: PendingEmployee;
    action: 'APPROVE' | 'REJECT';
  } | null>(null);
  const [confirmAutoApproveOpen, setConfirmAutoApproveOpen] = useState(false);
  const lastSyncedWindowSigRef = useRef<string | null>(null);

  useEffect(() => {
    if (!regWindow) return;
    const sig = JSON.stringify({
      is_open: regWindow.is_open,
      ends_at: regWindow.ends_at ?? '',
      require_hrd_approval: regWindow.require_hrd_approval,
    });
    // Avoid overwriting unsaved local edits during window-focus background refetches.
    if (lastSyncedWindowSigRef.current === sig) return;
    lastSyncedWindowSigRef.current = sig;
    setIsOpen(regWindow.is_open);
    setEndsAt(regWindow.ends_at ? regWindow.ends_at.slice(0, 16) : '');
    setRequireApproval(regWindow.require_hrd_approval);
  }, [regWindow]);

  const saveWindowMutation = useMutation({
    mutationFn: () =>
      apiClient.put<RegistrationWindow>('/settings/registration', {
        is_open: isOpen,
        ends_at: endsAt ? new Date(endsAt).toISOString() : null,
        require_hrd_approval: requireApproval,
      }),
    onSuccess: () => {
      setConfirmAutoApproveOpen(false);
      lastSyncedWindowSigRef.current = null;
      toast.success('Pengaturan jendela registrasi disimpan');
      void queryClient.invalidateQueries({ queryKey: ['settings', 'registration'] });
    },
    onError: (err) => {
      toast.error('Gagal menyimpan pengaturan', err instanceof ApiClientError ? err.message : 'Terjadi kesalahan.');
    },
  });

  const {
    data: pendingRes,
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ['employees', 'pending-approval-list', regionId],
    queryFn: () =>
      apiClient.getPaginated<PendingEmployee[]>('/employees', {
        query: {
          satker_id: regionId ?? undefined,
          account_status: 'PENDING_APPROVAL',
          limit: 50,
        },
      }),
  });
  const pendingList = pendingRes?.data ?? [];

  const verifyMutation = useMutation({
    mutationFn: ({
      id,
      action,
      join_date,
    }: {
      id: string;
      action: 'APPROVE' | 'REJECT';
      join_date?: string | null;
    }) =>
      apiClient.patch(`/employees/${id}/verify`, {
        action,
        is_location_locked: true,
        is_shift_locked: true,
        ...(action === 'APPROVE' ? { join_date: join_date || null } : {}),
      }),
    onSuccess: (_data, vars) => {
      toast.success(vars.action === 'APPROVE' ? 'Pendaftar disetujui' : 'Pendaftar ditolak');
      setVerifyTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['employees'] });
    },
    onError: (err) => {
      toast.error('Verifikasi gagal', err instanceof ApiClientError ? err.message : 'Terjadi kesalahan.');
    },
  });

  return (
    <div className="flex flex-col gap-4">
      {isSuperAdmin && (
        <Card>
          <CardContent className="p-5 flex flex-col gap-4">
            <div className="flex items-center gap-2">
              <Settings2 className="w-4 h-4 text-accent" />
              <h2 className="font-title text-title-md text-on-surface-card">Pengaturan Jendela Registrasi Mandiri</h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
              <label className="inline-flex items-center gap-2 font-body text-body-sm text-on-surface">
                <input type="checkbox" checked={isOpen} onChange={(e) => setIsOpen(e.target.checked)} />
                Buka Pendaftaran Mandiri (`/register`)
              </label>
              <Input
                label="Batas Akhir (Opsional)"
                type="datetime-local"
                value={endsAt}
                onChange={(e) => setEndsAt(e.target.value)}
              />
              <div className="flex items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 font-body text-body-sm text-on-surface">
                  <input
                    type="checkbox"
                    checked={requireApproval}
                    onChange={(e) => setRequireApproval(e.target.checked)}
                  />
                  Wajib Verifikasi HRD
                </label>
                <Button
                  variant="primary"
                  size="sm"
                  loading={saveWindowMutation.isPending}
                  onClick={() => {
                    if (saveWindowMutation.isPending) return;
                    if (isOpen && !requireApproval) {
                      setConfirmAutoApproveOpen(true);
                      return;
                    }
                    saveWindowMutation.mutate();
                  }}
                >
                  Simpan
                </Button>
              </div>
            </div>

            {isOpen && !requireApproval && (
              <div className="rounded border border-warning/35 bg-warning-bg px-3 py-2 text-body-sm text-on-warning-bg">
                <strong>Peringatan Keamanan:</strong> Menonaktifkan Wajib Verifikasi HRD membuat setiap pendaftar publik dari halaman <code className="font-mono">/register</code> langsung aktif dan bisa login tanpa tinjauan HRD.
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
              <h2 className="font-title text-title-md text-on-surface-card">Antrean Verifikasi Pendaftar</h2>
              <Badge variant={pendingList.length > 0 ? 'warning' : 'muted'}>
                {pendingList.length} Menunggu
              </Badge>
            </div>
            {pendingList.length > 0 && (
              <div className="w-full sm:w-64">
                <Input
                  type="search"
                  aria-label="Cari pendaftar menunggu verifikasi"
                  placeholder="Cari nama, NIK, atau email..."
                  leftIcon={<Search className="w-4 h-4" />}
                  value={searchPending}
                  onChange={(e) => setSearchPending(e.target.value)}
                />
              </div>
            )}
          </div>

          {isLoading ? (
            <div className="h-24 rounded bg-surface-muted animate-pulse" />
          ) : isError ? (
            <QueryErrorState
              title="Gagal memuat antrean verifikasi"
              message={error instanceof ApiClientError ? error.message : 'Terjadi kesalahan saat mengambil daftar pendaftar.'}
              onRetry={() => void refetch()}
              isRetrying={isFetching}
            />
          ) : pendingList.length === 0 ? (
            <div className="rounded-md border border-dashed border-border bg-surface py-8 px-4 text-center flex flex-col items-center gap-1">
              <CheckCircle2 className="w-6 h-6 text-success/80" aria-hidden="true" />
              <p className="font-label text-label-md text-on-surface">
                Tidak ada pendaftar yang menunggu verifikasi
              </p>
              <p className="font-body text-body-sm text-outline">
                Semua akun baru yang mendaftar melalui halaman registrasi sudah diproses.
              </p>
            </div>
          ) : (() => {
            const q = searchPending.trim().toLowerCase();
            const filtered = q
              ? pendingList.filter(
                  (emp) =>
                    emp.full_name.toLowerCase().includes(q) ||
                    emp.email.toLowerCase().includes(q) ||
                    (emp.nik ?? '').toLowerCase().includes(q) ||
                    (emp.satker?.name ?? '').toLowerCase().includes(q),
                )
              : pendingList;

            if (filtered.length === 0) {
              return (
                <p className="font-body text-body-sm text-outline py-6 text-center">
                  Tidak ada pendaftar yang cocok dengan pencarian &ldquo;{searchPending}&rdquo;.
                </p>
              );
            }

            return (
              <div className="flex flex-col divide-y divide-border rounded-md border border-border overflow-hidden bg-surface-card">
                {filtered.map((emp) => (
                  <div key={emp.id} className="p-3.5 hover:bg-surface/60 transition-colors flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-label text-label-md text-on-surface">{emp.full_name}</span>
                        {emp.nik && (
                          <span className="font-mono text-[11px] text-outline bg-surface-muted px-1.5 py-0.5 rounded tabular-nums">
                            NIK: {emp.nik}
                          </span>
                        )}
                      </div>
                      <span className="font-body text-body-sm text-on-surface-muted">
                        {emp.email}
                        {emp.phone ? ` • ${emp.phone}` : ''}
                      </span>
                      <span className="font-body text-[12px] text-outline">
                        {emp.satker ? `${emp.satker.code ? `${emp.satker.code} — ` : ''}${emp.satker.name}` : 'Satker belum dipilih'}
                        {emp.position?.name ? ` • ${emp.position.name}` : ''}
                        {emp.created_at ? ` • Daftar: ${new Date(emp.created_at).toLocaleDateString('id-ID')}` : ''}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        variant="primary"
                        size="sm"
                        leftIcon={<CheckCircle2 className="w-4 h-4" />}
                        disabled={verifyMutation.isPending}
                        onClick={() => {
                          setJoinDate(getLocalTodayIso(activeTimezone));
                          setVerifyTarget({ emp, action: 'APPROVE' });
                        }}
                      >
                        Setujui
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        leftIcon={<XCircle className="w-4 h-4" />}
                        disabled={verifyMutation.isPending}
                        onClick={() => setVerifyTarget({ emp, action: 'REJECT' })}
                      >
                        Tolak
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            );
          })()}
        </CardContent>
      </Card>

      <Modal
        open={Boolean(verifyTarget)}
        onClose={() => !verifyMutation.isPending && setVerifyTarget(null)}
        preventClose={verifyMutation.isPending}
        title={verifyTarget?.action === 'APPROVE' ? 'Setujui Pendaftar?' : 'Tolak Pendaftar?'}
        size="sm"
        footer={
          <>
            <Button
              variant="ghost"
              size="sm"
              disabled={verifyMutation.isPending}
              onClick={() => setVerifyTarget(null)}
            >
              Batal
            </Button>
            <Button
              variant={verifyTarget?.action === 'APPROVE' ? 'primary' : 'danger'}
              size="sm"
              loading={verifyMutation.isPending}
              onClick={() => {
                if (verifyMutation.isPending || !verifyTarget) return;
                verifyMutation.mutate({
                  id: verifyTarget.emp.id,
                  action: verifyTarget.action,
                  join_date: verifyTarget.action === 'APPROVE' ? joinDate : undefined,
                });
              }}
            >
              {verifyTarget?.action === 'APPROVE' ? 'Ya, Setujui' : 'Ya, Tolak'}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="font-body text-body-sm text-on-surface-muted">
            {verifyTarget?.action === 'APPROVE'
              ? `Akun ${verifyTarget.emp.full_name} (${verifyTarget.emp.nik ?? verifyTarget.emp.email}) akan diaktifkan dan dapat langsung melakukan login serta absensi.`
              : `Pendaftaran ${verifyTarget?.emp.full_name ?? ''} (${verifyTarget?.emp.nik ?? verifyTarget?.emp.email ?? ''}) akan ditolak secara permanen. Jika diperlukan di kemudian hari, karyawan perlu didaftarkan ulang oleh HRD.`}
          </p>
          {verifyTarget?.action === 'APPROVE' && (
            <Input
              label="Tanggal Bergabung"
              type="date"
              value={joinDate}
              onChange={(e) => setJoinDate(e.target.value)}
              hint="Otomatis terisi tanggal hari ini. Ubah bila tanggal masuk berbeda."
            />
          )}
        </div>
      </Modal>

      <Modal
        open={confirmAutoApproveOpen}
        onClose={() => !saveWindowMutation.isPending && setConfirmAutoApproveOpen(false)}
        preventClose={saveWindowMutation.isPending}
        title="Aktifkan Pendaftaran Tanpa Verifikasi HRD?"
        size="sm"
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              disabled={saveWindowMutation.isPending}
              onClick={() => setConfirmAutoApproveOpen(false)}
            >
              Batal
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={saveWindowMutation.isPending}
              onClick={() => {
                if (saveWindowMutation.isPending) return;
                saveWindowMutation.mutate();
              }}
            >
              Ya, Simpan Pengaturan
            </Button>
          </>
        }
      >
        <p className="font-body text-body-sm text-on-surface-muted">
          Dengan menonaktifkan <strong>Wajib Verifikasi HRD</strong> saat jendela pendaftaran dibuka, siapa pun yang mendaftar di halaman <code className="font-mono">/register</code> akan langsung berstatus <strong>Aktif</strong> dan dapat masuk tanpa persetujuan HRD.
        </p>
      </Modal>
    </div>
  );
}
