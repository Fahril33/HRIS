import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';
import type { Region } from '@hris/shared';
import { Button, Input, Modal, Select, useToast } from '@/components/ui';
import { useAuth } from '@/core/auth/AuthContext';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import {
  clearFormDraft,
  hasFormDraft,
  loadFormDraft,
  saveFormDraft,
} from '@/core/storage/formDraftCache';
import { generateEmployeeCode } from './codeGenerators';
import type { EmployeeCreateResponse, EmployeeWithRelations, WorkLocationWithRegion } from './types';

export interface EmployeeFormModalProps {
  open: boolean;
  employee: EmployeeWithRelations | null;
  regions: Region[];
  workLocations: WorkLocationWithRegion[];
  defaultRegionId: string | null;
  onClose: () => void;
}

type BackendRole = 'EMPLOYEE' | 'HRD' | 'SUPER_ADMIN';
type BackendAccountStatus = 'ACTIVE' | 'PENDING_APPROVAL' | 'INACTIVE' | 'REJECTED';

interface PositionOption {
  id: string;
  code: string;
  name: string;
}

interface ShiftOption {
  id: string;
  code: string;
  name: string;
  start_time: string;
  end_time: string;
}

interface FormState {
  nik: string;
  employee_code: string;
  full_name: string;
  email: string;
  phone: string;
  password: string;
  role: BackendRole;
  account_status: BackendAccountStatus;
  satker_id: string;
  position_id: string;
  default_shift_id: string;
  is_location_locked: boolean;
  is_shift_locked: boolean;
  join_date: string;
  contract_start: string;
  contract_end: string;
  bank_name: string;
  bank_account_number: string;
  bank_account_name: string;
}

function normalizeBackendRole(role?: string | null): BackendRole {
  const upper = (role ?? '').toUpperCase();
  if (upper === 'SUPER_ADMIN') return 'SUPER_ADMIN';
  if (upper === 'HRD' || upper === 'BRANCH_ADMIN') return 'HRD';
  return 'EMPLOYEE';
}

export function EmployeeFormModal({
  open,
  employee,
  regions,
  workLocations,
  defaultRegionId,
  onClose,
}: EmployeeFormModalProps) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { user, isSuperAdmin } = useAuth();

  const satkerOptions = workLocations.length > 0 ? workLocations : regions;

  const { data: positionsRes } = useQuery({
    queryKey: ['positions', 'modal-options'],
    queryFn: () =>
      apiClient.getPaginated<PositionOption[]>('/positions', {
        query: { is_active: true, limit: 100 },
      }),
    enabled: open,
    staleTime: 60_000,
  });
  const positions = positionsRes?.data ?? [];

  const { data: shiftsRes } = useQuery({
    queryKey: ['shifts', 'modal-options'],
    queryFn: () =>
      apiClient.getPaginated<ShiftOption[]>('/shifts', {
        query: { limit: 100 },
      }),
    enabled: open,
    staleTime: 60_000,
  });
  const shifts = shiftsRes?.data ?? [];

  const [form, setForm] = useState<FormState>({
    nik: '',
    employee_code: '',
    full_name: '',
    email: '',
    phone: '',
    password: '',
    role: 'EMPLOYEE',
    account_status: 'ACTIVE',
    satker_id: '',
    position_id: '',
    default_shift_id: '',
    is_location_locked: true,
    is_shift_locked: true,
    join_date: '',
    contract_start: '',
    contract_end: '',
    bank_name: '',
    bank_account_number: '',
    bank_account_name: '',
  });

  const draftKey = employee ? `modal:employee:edit:${employee.id}` : 'modal:employee:create';
  const hydratedKeyRef = useRef<string | null>(null);
  const baselineRef = useRef<string>('');

  useEffect(() => {
    if (!open) {
      hydratedKeyRef.current = null;
      return;
    }
    const base: FormState = employee
      ? (() => {
          const posObj = typeof employee.position === 'object' && employee.position ? employee.position : null;
          return {
            nik: employee.nik ?? '',
            employee_code: employee.employee_code ?? '',
            full_name: employee.full_name,
            email: employee.email ?? '',
            phone: employee.phone ?? '',
            password: '',
            role: normalizeBackendRole(employee.role),
            account_status: (employee.account_status as BackendAccountStatus) ?? (employee.is_active ? 'ACTIVE' : 'INACTIVE'),
            satker_id: employee.satker?.id ?? employee.work_location_id ?? employee.region_id ?? '',
            position_id: posObj?.id ?? '',
            default_shift_id: employee.default_shift?.id ?? '',
            is_location_locked: employee.is_location_locked ?? true,
            is_shift_locked: employee.is_shift_locked ?? true,
            join_date: employee.join_date ?? '',
            contract_start: employee.contract_start ?? '',
            contract_end: employee.contract_end ?? '',
            bank_name: employee.bank_name ?? '',
            bank_account_number: employee.bank_account_number ?? '',
            bank_account_name: employee.bank_account_name ?? '',
          };
        })()
      : {
          nik: '',
          employee_code: '',
          full_name: '',
          email: '',
          phone: '',
          password: '',
          role: 'EMPLOYEE',
          account_status: 'ACTIVE',
          satker_id: defaultRegionId ?? user?.region_id ?? satkerOptions[0]?.id ?? '',
          position_id: '',
          default_shift_id: '',
          is_location_locked: true,
          is_shift_locked: true,
          join_date: '',
          contract_start: '',
          contract_end: '',
          bank_name: '',
          bank_account_number: '',
          bank_account_name: '',
        };
    const { password: _pw, ...baseNoPw } = base;
    baselineRef.current = JSON.stringify(baseNoPw);
    const next = hasFormDraft(draftKey)
      ? { ...loadFormDraft(draftKey, baseNoPw), password: '' }
      : base;
    setForm(next);
    hydratedKeyRef.current = draftKey;
  }, [open, employee, isSuperAdmin, defaultRegionId, user, draftKey]);

  useEffect(() => {
    if (!open || hydratedKeyRef.current !== draftKey) return;
    const { password: _pw, ...draftable } = form;
    if (JSON.stringify(draftable) === baselineRef.current) {
      clearFormDraft(draftKey);
    } else {
      saveFormDraft(draftKey, draftable);
    }
  }, [open, draftKey, form]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (employee) {
        const currentStatus: BackendAccountStatus =
          (employee.account_status as BackendAccountStatus) ??
          (employee.is_active ? 'ACTIVE' : 'INACTIVE');
        const updatePayload: Record<string, unknown> = {
          nik: form.nik.trim() || null,
          employee_code: form.employee_code.trim() || null,
          full_name: form.full_name.trim(),
          email: form.email.trim(),
          phone: form.phone.trim() || null,
          role: form.role,
          ...(form.account_status !== currentStatus ? { account_status: form.account_status } : {}),
          satker_id: form.satker_id || null,
          position_id: form.position_id || null,
          default_shift_id: form.default_shift_id || null,
          is_location_locked: form.is_location_locked,
          is_shift_locked: form.is_shift_locked,
          join_date: form.join_date || null,
          contract_start: form.contract_start || null,
          contract_end: form.contract_end || null,
          bank_name: form.bank_name.trim() || null,
          bank_account_number: form.bank_account_number.replace(/\D/g, '') || null,
          bank_account_name: form.bank_account_name.trim() || null,
          ...(form.password.trim() ? { password: form.password.trim() } : {}),
        };
        return apiClient.put<EmployeeCreateResponse>(`/employees/${employee.id}`, updatePayload);
      }

      const createPayload = {
        nik: form.nik.trim() || undefined,
        employee_code: form.employee_code.trim() || undefined,
        full_name: form.full_name.trim(),
        email: form.email.trim(),
        phone: form.phone.trim() || undefined,
        password: form.password.trim(),
        role: form.role,
        satker_id: form.satker_id || undefined,
        position_id: form.position_id || undefined,
        default_shift_id: form.default_shift_id || undefined,
        is_location_locked: form.is_location_locked,
        is_shift_locked: form.is_shift_locked,
        join_date: form.join_date || undefined,
        contract_start: form.contract_start || undefined,
        contract_end: form.contract_end || undefined,
        ...(form.bank_name.trim() ? { bank_name: form.bank_name.trim() } : {}),
        ...(form.bank_account_number.replace(/\D/g, '')
          ? { bank_account_number: form.bank_account_number.replace(/\D/g, '') }
          : {}),
        ...(form.bank_account_name.trim()
          ? { bank_account_name: form.bank_account_name.trim() }
          : {}),
      };
      return apiClient.post<EmployeeCreateResponse>('/employees', createPayload, {
        criticalOperation: 'mutation',
      });
    },
    onSuccess: () => {
      clearFormDraft(draftKey);
      void queryClient.invalidateQueries({ queryKey: ['employees'] });
      toast.success(employee ? 'Data karyawan diperbarui' : 'Karyawan berhasil didaftarkan');
      onClose();
    },
    onError: (err) => {
      const detailMsg =
        err instanceof ApiClientError && err.details
          ? (Object.values(err.details).find((v) => typeof v === 'string') as string | undefined)
          : undefined;
      toast.error(
        'Gagal menyimpan karyawan',
        detailMsg ?? (err instanceof ApiClientError ? err.message : 'Periksa isian form'),
      );
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.full_name.trim()) {
      toast.error('Validasi gagal', 'Nama lengkap wajib diisi.');
      return;
    }
    if (!form.email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      toast.error('Validasi gagal', 'Format email wajib diisi dengan benar.');
      return;
    }
    if (!employee && form.password.trim().length < 8) {
      toast.error('Validasi gagal', 'Password awal wajib diisi minimal 8 karakter (spasi awal/akhir tidak dihitung).');
      return;
    }
    if (employee && form.password.trim() && form.password.trim().length < 8) {
      toast.error('Validasi gagal', 'Password baru minimal 8 karakter (spasi awal/akhir tidak dihitung).');
      return;
    }
    if (form.contract_start && form.contract_end && form.contract_end < form.contract_start) {
      toast.error('Validasi gagal', 'Tanggal berakhir kontrak tidak boleh lebih awal dari tanggal mulai.');
      return;
    }
    if (saveMutation.isPending) return;
    saveMutation.mutate();
  };

  const roleOptions: Array<{ value: BackendRole; label: string }> = isSuperAdmin
    ? [
        { value: 'EMPLOYEE', label: 'Karyawan' },
        { value: 'HRD', label: 'Admin HRD' },
        { value: 'SUPER_ADMIN', label: 'Admin' },
      ]
    : [
        { value: 'EMPLOYEE', label: 'Karyawan' },
        { value: 'HRD', label: 'Admin HRD' },
      ];

  return (
    <Modal
      open={open}
      onClose={() => !saveMutation.isPending && onClose()}
      preventClose={saveMutation.isPending}
      size="lg"
      title={employee ? 'Edit Data Karyawan' : 'Tambah Karyawan Baru'}
      description={
        employee
          ? `Perbarui profil ${employee.full_name} (${employee.nik ?? employee.employee_code ?? employee.email}).`
          : 'Daftarkan akun karyawan baru ke dalam Satker.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saveMutation.isPending}>
            Batal
          </Button>
          <Button
            type="submit"
            form="employee-form"
            data-testid="modal-employee-save-btn"
            loading={saveMutation.isPending}
          >
            {employee ? 'Simpan Perubahan' : 'Daftarkan Karyawan'}
          </Button>
        </>
      }
    >
      <form id="employee-form" noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <Input
            label="NIK / No. KTP"
            inputMode="numeric"
            maxLength={30}
            placeholder="Contoh: 7271010101950001"
            value={form.nik}
            onChange={(e) => setForm((p) => ({ ...p, nik: e.target.value }))}
          />
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="emp-code-input"
                className="font-label text-label-md text-on-surface"
              >
                Kode Karyawan (Opsional)
              </label>
              <button
                type="button"
                data-testid="emp-autogen-code-btn"
                title="Generate kode karyawan otomatis"
                onClick={() => {
                  const regionMatch = regions.find((r) => r.id === form.satker_id);
                  const locMatch = workLocations.find((w) => w.id === form.satker_id);
                  const satkerCode =
                    regionMatch?.code ??
                    (locMatch && 'code' in locMatch ? (locMatch as { code?: string }).code : undefined) ??
                    locMatch?.region?.code;
                  setForm((p) => ({ ...p, employee_code: generateEmployeeCode(satkerCode) }));
                }}
                className="inline-flex items-center gap-1 font-label text-[11px] text-accent hover:underline"
              >
                <Sparkles className="w-3 h-3" aria-hidden="true" />
                Auto-Generate
              </button>
            </div>
            <Input
              id="emp-code-input"
              maxLength={30}
              placeholder="Contoh: EMP-001"
              value={form.employee_code}
              onChange={(e) => setForm((p) => ({ ...p, employee_code: e.target.value }))}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <Input
            label="Nama Lengkap"
            required
            maxLength={120}
            placeholder="Contoh: Budi Santoso"
            value={form.full_name}
            onChange={(e) => setForm((p) => ({ ...p, full_name: e.target.value }))}
          />
          <Input
            label="Email"
            type="email"
            required
            maxLength={150}
            placeholder="nama@perusahaan.id"
            value={form.email}
            onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <Input
            label="Nomor HP / WhatsApp"
            type="tel"
            inputMode="tel"
            maxLength={25}
            placeholder="081234567890"
            value={form.phone}
            onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
          />
          <Select
            label="Peran Akun"
            required
            value={form.role}
            onChange={(e) => setForm((p) => ({ ...p, role: e.target.value as BackendRole }))}
            options={roleOptions}
          />
          <Input
            label="Tanggal Bergabung"
            type="date"
            value={form.join_date}
            onChange={(e) => setForm((p) => ({ ...p, join_date: e.target.value }))}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <Input
            label="Nama Bank (Opsional)"
            maxLength={100}
            placeholder="Contoh: BRI / Mandiri"
            value={form.bank_name}
            onChange={(e) => setForm((p) => ({ ...p, bank_name: e.target.value }))}
          />
          <Input
            label="Nomor Rekening (Opsional)"
            inputMode="numeric"
            maxLength={32}
            placeholder="Contoh: 123456789012"
            value={form.bank_account_number}
            onChange={(e) =>
              setForm((p) => ({ ...p, bank_account_number: e.target.value.replace(/[^0-9]/g, '') }))
            }
          />
          <Input
            label="Nama Pemilik Rekening"
            maxLength={120}
            placeholder="Sesuai buku tabungan"
            value={form.bank_account_name}
            onChange={(e) => setForm((p) => ({ ...p, bank_account_name: e.target.value }))}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <Input
            label="Awal Kontrak"
            type="date"
            value={form.contract_start}
            onChange={(e) => setForm((p) => ({ ...p, contract_start: e.target.value }))}
          />
          <Input
            label="Akhir Kontrak"
            type="date"
            min={form.contract_start || undefined}
            value={form.contract_end}
            onChange={(e) => setForm((p) => ({ ...p, contract_end: e.target.value }))}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <Select
            label="Satker Penempatan"
            value={form.satker_id}
            onChange={(e) => setForm((p) => ({ ...p, satker_id: e.target.value }))}
            options={[
              { value: '', label: '— Pilih Satker —' },
              ...satkerOptions.map((s) => ({
                value: s.id,
                label: 'code' in s && s.code ? `${s.code} — ${s.name}` : s.name,
              })),
            ]}
          />
          <Select
            label="Jabatan"
            value={form.position_id}
            onChange={(e) => setForm((p) => ({ ...p, position_id: e.target.value }))}
            options={[
              { value: '', label: '— Pilih Jabatan —' },
              ...positions.map((pos) => ({ value: pos.id, label: `${pos.code} — ${pos.name}` })),
            ]}
          />
          <Select
            label="Shift Default"
            value={form.default_shift_id}
            onChange={(e) => setForm((p) => ({ ...p, default_shift_id: e.target.value }))}
            options={[
              { value: '', label: '— Pilih Shift —' },
              ...shifts.map((sh) => ({
                value: sh.id,
                label: `${sh.name} (${sh.start_time.slice(0, 5)}–${sh.end_time.slice(0, 5)})`,
              })),
            ]}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <Input
            label={employee ? 'Password Baru (Opsional)' : 'Password Awal'}
            type="password"
            required={!employee}
            minLength={8}
            placeholder={employee ? 'Kosongkan jika tidak diubah' : 'Minimal 8 karakter'}
            hint="Minimal 8 karakter."
            value={form.password}
            onChange={(e) => setForm((p) => ({ ...p, password: e.target.value }))}
          />
          {employee && (
            <Select
              label="Status Akun"
              value={form.account_status}
              onChange={(e) =>
                setForm((p) => ({ ...p, account_status: e.target.value as BackendAccountStatus }))
              }
              options={[
                { value: 'ACTIVE', label: 'Aktif' },
                { value: 'PENDING_APPROVAL', label: 'Menunggu Verifikasi' },
                { value: 'INACTIVE', label: 'Nonaktif' },
                { value: 'REJECTED', label: 'Ditolak' },
              ]}
            />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-6 pt-1">
          <label className="inline-flex items-center gap-2 font-body text-body-sm text-on-surface cursor-pointer">
            <input
              type="checkbox"
              checked={form.is_location_locked}
              onChange={(e) => setForm((p) => ({ ...p, is_location_locked: e.target.checked }))}
              className="rounded border-border text-accent focus:ring-accent"
            />
            <span>Kunci absensi pada radius Satker</span>
          </label>
          <label className="inline-flex items-center gap-2 font-body text-body-sm text-on-surface cursor-pointer">
            <input
              type="checkbox"
              checked={form.is_shift_locked}
              onChange={(e) => setForm((p) => ({ ...p, is_shift_locked: e.target.checked }))}
              className="rounded border-border text-accent focus:ring-accent"
            />
            <span>Kunci jadwal shift default</span>
          </label>
        </div>
      </form>
    </Modal>
  );
}
