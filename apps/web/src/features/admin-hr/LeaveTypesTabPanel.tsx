import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Power } from 'lucide-react';
import { LeaveTypeRequestSchema, type LeaveType } from '@hris/shared';
import { Badge, Button, Card, EmptyState, Input, Modal, QueryErrorState, useToast } from '@/components/ui';
import { apiClient } from '@/core/connection/apiClient';
import { useAuth } from '@/core/auth/AuthContext';
import {
  clearFormDraft,
  hasFormDraft,
  loadFormDraft,
  saveFormDraft,
} from '@/core/storage/formDraftCache';
import { getErrorMessage } from '@/features/admin-hr/formatters';

interface LeaveTypeFormState {
  id: string | null;
  code: string;
  name: string;
  default_annual_quota: string;
  is_paid: boolean;
  requires_superadmin: boolean;
  is_active: boolean;
}

const INITIAL_FORM: LeaveTypeFormState = {
  id: null,
  code: '',
  name: '',
  default_annual_quota: '12',
  is_paid: true,
  requires_superadmin: true,
  is_active: true,
};

export function LeaveTypesTabPanel() {
  const { isSuperAdmin } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [activeFilter, setActiveFilter] = useState<'active' | 'inactive' | 'all'>('active');
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<LeaveTypeFormState>(INITIAL_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [toggleTarget, setToggleTarget] = useState<LeaveType | null>(null);
  const ltDraftKey = form.id ? `modal:leave-type:edit:${form.id}` : 'modal:leave-type:create';
  const ltHydratedRef = useRef<string | null>(null);
  const ltBaselineRef = useRef<string>('');

  useEffect(() => {
    if (!modalOpen || ltHydratedRef.current !== ltDraftKey) return;
    if (JSON.stringify(form) === ltBaselineRef.current) {
      clearFormDraft(ltDraftKey);
    } else {
      saveFormDraft(ltDraftKey, form as unknown as Record<string, unknown>);
    }
  }, [modalOpen, ltDraftKey, form]);

  const leaveTypesQuery = useQuery({
    queryKey: ['leave-types', activeFilter],
    queryFn: () =>
      apiClient.get<LeaveType[]>('/leave-types', {
        query:
          activeFilter === 'all'
            ? { include_inactive: true }
            : { is_active: activeFilter === 'active' },
      }),
  });

  const saveMutation = useMutation({
    mutationFn: async (state: LeaveTypeFormState) => {
      const payload = LeaveTypeRequestSchema.parse({
        code: state.code.trim().toUpperCase(),
        name: state.name.trim(),
        default_annual_quota: Number(state.default_annual_quota),
        is_paid: state.is_paid,
        requires_superadmin: state.requires_superadmin,
        is_active: state.is_active,
      });

      if (state.id) {
        return apiClient.put<LeaveType>(`/leave-types/${state.id}`, payload, {
          criticalOperation: 'mutation',
        });
      }
      return apiClient.post<LeaveType>('/leave-types', payload, {
        criticalOperation: 'mutation',
      });
    },
    onSuccess: (_saved, vars) => {
      clearFormDraft(vars.id ? `modal:leave-type:edit:${vars.id}` : 'modal:leave-type:create');
      toast.success(vars.id ? 'Jenis cuti diperbarui' : 'Jenis cuti ditambahkan');
      setModalOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['leave-types'] });
      void queryClient.invalidateQueries({ queryKey: ['leave-requests', 'quota'] });
    },
    onError: (err) => {
      toast.error('Gagal menyimpan jenis cuti', getErrorMessage(err));
    },
  });

  const toggleMutation = useMutation({
    mutationFn: (item: LeaveType) =>
      apiClient.put<LeaveType>(
        `/leave-types/${item.id}`,
        {
          code: item.code,
          name: item.name,
          default_annual_quota: item.default_annual_quota,
          is_paid: item.is_paid,
          requires_superadmin: item.requires_superadmin,
          is_active: !item.is_active,
        },
        { criticalOperation: 'mutation' },
      ),
    onSuccess: (updated) => {
      toast.success(updated.is_active ? 'Jenis cuti diaktifkan' : 'Jenis cuti dinonaktifkan');
      setToggleTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['leave-types'] });
      void queryClient.invalidateQueries({ queryKey: ['leave-requests', 'quota'] });
    },
    onError: (err) => {
      toast.error('Gagal mengubah status jenis cuti', getErrorMessage(err));
    },
  });

  const handleOpenCreate = () => {
    const key = 'modal:leave-type:create';
    ltBaselineRef.current = JSON.stringify(INITIAL_FORM);
    setForm(hasFormDraft(key) ? loadFormDraft(key, INITIAL_FORM) : INITIAL_FORM);
    ltHydratedRef.current = key;
    setFormError(null);
    setModalOpen(true);
  };

  const handleOpenEdit = (item: LeaveType) => {
    const key = `modal:leave-type:edit:${item.id}`;
    const base: LeaveTypeFormState = {
      id: item.id,
      code: item.code,
      name: item.name,
      default_annual_quota: String(item.default_annual_quota),
      is_paid: item.is_paid,
      requires_superadmin: item.requires_superadmin,
      is_active: item.is_active,
    };
    ltBaselineRef.current = JSON.stringify(base);
    setForm(hasFormDraft(key) ? loadFormDraft(key, base) : base);
    ltHydratedRef.current = key;
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (saveMutation.isPending) return;
    const parsed = LeaveTypeRequestSchema.safeParse({
      code: form.code.trim().toUpperCase(),
      name: form.name.trim(),
      default_annual_quota: Number(form.default_annual_quota),
      is_paid: form.is_paid,
      requires_superadmin: form.requires_superadmin,
      is_active: form.is_active,
    });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Periksa kembali isian jenis cuti.');
      return;
    }
    setFormError(null);
    saveMutation.mutate(form);
  };

  const items = leaveTypesQuery.data ?? [];

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-title text-title-md text-on-surface">Master Jenis Cuti</h2>
            <p className="font-body text-body-sm text-outline">
              Atur kode jenis cuti, kuota tahunan default, dan status aktif pengajuan.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="tablist"
              aria-label="Filter status jenis cuti"
              className="inline-flex bg-surface-muted p-0.5 rounded border border-border gap-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeFilter === 'active'}
                data-testid="leave-types-filter-active"
                onClick={() => setActiveFilter('active')}
                className={`px-3 py-1 rounded-sm font-label text-label-sm transition-colors ${
                  activeFilter === 'active'
                    ? 'bg-surface-card text-on-surface-card shadow-sm'
                    : 'text-on-surface-muted hover:text-on-surface'
                }`}
              >
                Aktif
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeFilter === 'inactive'}
                data-testid="leave-types-filter-inactive"
                onClick={() => setActiveFilter('inactive')}
                className={`px-3 py-1 rounded-sm font-label text-label-sm transition-colors ${
                  activeFilter === 'inactive'
                    ? 'bg-surface-card text-on-surface-card shadow-sm'
                    : 'text-on-surface-muted hover:text-on-surface'
                }`}
              >
                Nonaktif
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeFilter === 'all'}
                data-testid="leave-types-filter-all"
                onClick={() => setActiveFilter('all')}
                className={`px-3 py-1 rounded-sm font-label text-label-sm transition-colors ${
                  activeFilter === 'all'
                    ? 'bg-surface-card text-on-surface-card shadow-sm'
                    : 'text-on-surface-muted hover:text-on-surface'
                }`}
              >
                Semua
              </button>
            </div>
            {isSuperAdmin ? (
              <Button
                variant="primary"
                size="sm"
                data-testid="admin-ess-create-leave-type-btn"
                leftIcon={<Plus className="w-4 h-4" />}
                onClick={handleOpenCreate}
              >
                Tambah Jenis Cuti
              </Button>
            ) : (
              <div className="flex items-center gap-2">
                <Badge variant="muted">Read Only</Badge>
                <span className="font-body text-body-sm text-outline hidden sm:inline">
                  Dikelola khusus Super Admin
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="overflow-x-auto border-t border-border">
          {leaveTypesQuery.isLoading ? (
            <div className="p-6 space-y-2">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-11 rounded bg-surface-muted animate-pulse" />
              ))}
            </div>
          ) : leaveTypesQuery.isError ? (
            <QueryErrorState
              title="Gagal memuat master jenis cuti"
              message={getErrorMessage(leaveTypesQuery.error, 'Daftar jenis cuti tidak dapat diambil dari server.')}
              onRetry={() => void leaveTypesQuery.refetch()}
              isRetrying={leaveTypesQuery.isFetching}
            />
          ) : items.length === 0 ? (
            <EmptyState
              title="Belum ada jenis cuti"
              description="Tambahkan master jenis cuti agar karyawan dapat mengajukan cuti tahunan atau izin khusus."
            />
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-border bg-surface text-label-sm font-label text-outline">
                  <th className="py-3 px-4">Kode</th>
                  <th className="py-3 px-4">Nama Jenis Cuti</th>
                  <th className="py-3 px-4">Kuota Tahunan</th>
                  <th className="py-3 px-4">Sifat</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border font-body text-body-sm">
                {items.map((item) => (
                  <tr key={item.id} className="hover:bg-surface/70">
                    <td className="py-3 px-4 font-mono text-mono-sm text-on-surface-card">
                      {item.code}
                    </td>
                    <td className="py-3 px-4 font-label text-on-surface-card">{item.name}</td>
                    <td className="py-3 px-4 tabular-nums">{item.default_annual_quota} hari/thn</td>
                    <td className="py-3 px-4">
                      <div className="flex flex-wrap gap-1.5">
                        <Badge variant={item.is_paid ? 'success' : 'muted'}>
                          {item.is_paid ? 'Berbayar' : 'Tidak Dibayar'}
                        </Badge>
                        {item.requires_superadmin && (
                          <Badge variant="accent">Perlu Super Admin</Badge>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <Badge variant={item.is_active ? 'success' : 'muted'} dot>
                        {item.is_active ? 'Aktif' : 'Nonaktif'}
                      </Badge>
                    </td>
                    <td className="py-3 px-4">
                      {isSuperAdmin ? (
                        <div className="flex items-center justify-end gap-2">
                          <Button
                            variant="ghost"
                            size="sm"
                            data-testid={`leave-type-edit-${item.id}`}
                            leftIcon={<Pencil className="w-3.5 h-3.5" />}
                            onClick={() => handleOpenEdit(item)}
                          >
                            Edit
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            data-testid={`leave-type-toggle-${item.id}`}
                            className={
                              item.is_active
                                ? 'text-warning hover:bg-warning-bg'
                                : 'text-success hover:bg-success-bg'
                            }
                            leftIcon={<Power className="w-3.5 h-3.5" />}
                            onClick={() => setToggleTarget(item)}
                          >
                            {item.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                          </Button>
                        </div>
                      ) : (
                        <div className="text-right font-body text-body-sm text-outline">—</div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Card>

      {/* Create / Edit Leave Type Modal */}
      <Modal
        open={modalOpen}
        onClose={() => !saveMutation.isPending && setModalOpen(false)}
        title={form.id ? 'Edit Jenis Cuti' : 'Tambah Jenis Cuti Baru'}
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              disabled={saveMutation.isPending}
              onClick={() => setModalOpen(false)}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="leave-type-form"
              variant="primary"
              data-testid="modal-leave-type-submit-btn"
              loading={saveMutation.isPending}
            >
              {form.id ? 'Simpan Perubahan' : 'Tambah Jenis Cuti'}
            </Button>
          </>
        }
      >
        <form id="leave-type-form" noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Kode Jenis Cuti"
              required
              maxLength={20}
              placeholder="Contoh: ANNUAL"
              value={form.code}
              onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
            />
            <Input
              label="Kuota Tahunan (Hari)"
              type="number"
              inputMode="numeric"
              step={1}
              required
              min={0}
              max={365}
              value={form.default_annual_quota}
              onChange={(e) => setForm((f) => ({ ...f, default_annual_quota: e.target.value }))}
            />
          </div>

          <Input
            label="Nama Jenis Cuti"
            required
            maxLength={80}
            placeholder="Contoh: Cuti Tahunan"
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          />

          <div className="flex flex-col gap-2.5 pt-1">
            <label className="inline-flex items-center gap-2 font-body text-body-sm text-on-surface cursor-pointer">
              <input
                type="checkbox"
                className="rounded border-border text-accent focus:ring-accent"
                checked={form.is_paid}
                onChange={(e) => setForm((f) => ({ ...f, is_paid: e.target.checked }))}
              />
              <span>Cuti berbayar (tidak memotong gaji pokok)</span>
            </label>
            <label className="inline-flex items-center gap-2 font-body text-body-sm text-on-surface cursor-pointer">
              <input
                type="checkbox"
                className="rounded border-border text-accent focus:ring-accent"
                checked={form.requires_superadmin}
                onChange={(e) => setForm((f) => ({ ...f, requires_superadmin: e.target.checked }))}
              />
              <span>Persetujuan berjenjang hingga Super Admin</span>
            </label>
            {form.id && (
              <label className="inline-flex items-center gap-2 font-body text-body-sm text-on-surface cursor-pointer">
                <input
                  type="checkbox"
                  className="rounded border-border text-accent focus:ring-accent"
                  checked={form.is_active}
                  onChange={(e) => setForm((f) => ({ ...f, is_active: e.target.checked }))}
                />
                <span>Aktif digunakan pada form pengajuan karyawan</span>
              </label>
            )}
          </div>

          {formError && (
            <div className="rounded bg-error-bg border border-error/30 px-3 py-2 text-body-sm text-on-error-bg">
              {formError}
            </div>
          )}
        </form>
      </Modal>

      {/* Toggle Status Confirmation Modal */}
      <Modal
        open={Boolean(toggleTarget)}
        onClose={() => !toggleMutation.isPending && setToggleTarget(null)}
        title={toggleTarget?.is_active ? 'Nonaktifkan Jenis Cuti?' : 'Aktifkan Jenis Cuti?'}
        size="sm"
        footer={
          <>
            <Button
              variant="ghost"
              size="sm"
              disabled={toggleMutation.isPending}
              onClick={() => setToggleTarget(null)}
            >
              Batal
            </Button>
            <Button
              variant={toggleTarget?.is_active ? 'danger' : 'primary'}
              size="sm"
              data-testid="modal-leave-type-toggle-confirm-btn"
              loading={toggleMutation.isPending}
              onClick={() => toggleTarget && toggleMutation.mutate(toggleTarget)}
            >
              {toggleTarget?.is_active ? 'Nonaktifkan' : 'Aktifkan'}
            </Button>
          </>
        }
      >
        <p className="font-body text-body-sm text-on-surface-muted">
          {toggleTarget?.is_active
            ? `Jenis cuti ${toggleTarget.name} (${toggleTarget.code}) akan dinonaktifkan dan tidak muncul pada pengajuan baru. Data historis tetap terjaga.`
            : `Jenis cuti ${toggleTarget?.name ?? ''} (${toggleTarget?.code ?? ''}) akan diaktifkan kembali.`}
        </p>
      </Modal>
    </div>
  );
}
