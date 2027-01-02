import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  Eye,
  EyeOff,
  KeyRound,
  Pencil,
  Plus,
  Search,
  Upload,
  UserX,
} from 'lucide-react';
import {
  APP_CONSTANTS,
  AdminResetPasswordSchema,
  USER_ROLE_LABELS,
} from '@hris/shared';
import { Badge, Button, Card, DataTable, Input, Modal, RefreshButton, Select, UserAvatar, useToast } from '@/components/ui';
import { useAuth } from '@/core/auth/AuthContext';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import { useRegionFilter } from '@/core/region/RegionFilterContext';
import { BulkImportModal } from '@/features/admin-ops/BulkImportModal';
import { EmployeeFormModal } from '@/features/admin-ops/EmployeeFormModal';
import { formatEmployeeIdentityCode, formatPositionLabel } from '@/features/admin-ops/format';
import { ShiftsTabPanel } from '@/features/admin-ops/ShiftsTabPanel';
import { RegistrationVerifyTabPanel } from '@/features/admin-ops/RegistrationVerifyTabPanel';
import type { EmployeeWithRelations, WorkLocationWithRegion } from '@/features/admin-ops/types';

type ActiveTab = 'employees' | 'shifts' | 'verification';

export function EmployeesShiftsPage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { user: currentUser } = useAuth();
  const { regionId, regions, activeTimezone } = useRegionFilter();

  const [searchParams, setSearchParams] = useSearchParams();
  const urlTab = searchParams.get('tab');
  const initialTab: ActiveTab =
    urlTab === 'shifts' || urlTab === 'verification' ? urlTab : 'employees';
  const [activeTab, setActiveTabState] = useState<ActiveTab>(initialTab);

  useEffect(() => {
    if (urlTab === 'employees' || urlTab === 'shifts' || urlTab === 'verification') {
      setActiveTabState(urlTab);
    }
  }, [urlTab]);

  const setActiveTab = (next: ActiveTab) => {
    setActiveTabState(next);
    setSearchParams(
      (prev) => {
        const updated = new URLSearchParams(prev);
        if (next === 'employees') updated.delete('tab');
        else updated.set('tab', next);
        return updated;
      },
      { replace: true },
    );
  };

  // Employee Directory filters + server pagination
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [siteFilter, setSiteFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'ACTIVE' | 'PENDING_APPROVAL' | 'INACTIVE' | 'REJECTED'
  >('all');
  const [roleFilter, setRoleFilter] = useState<'all' | 'EMPLOYEE' | 'HRD' | 'SUPER_ADMIN'>('all');
  const [incompleteOnly, setIncompleteOnly] = useState(false);

  // Modals
  const [empModalOpen, setEmpModalOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<EmployeeWithRelations | null>(null);
  const [bulkImportOpen, setBulkImportOpen] = useState(false);
  const [deactivateTarget, setDeactivateTarget] = useState<EmployeeWithRelations | null>(null);
  const [resetPwdTarget, setResetPwdTarget] = useState<EmployeeWithRelations | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [showResetPwd, setShowResetPwd] = useState(false);

  // Satkers dropdown
  const { data: sitesRes } = useQuery({
    queryKey: ['satkers', 'employees-filter', regionId],
    queryFn: () =>
      apiClient.getPaginated<WorkLocationWithRegion[]>('/satkers', {
        query: { limit: 100 },
      }),
    staleTime: 60_000,
  });
  const workLocations = sitesRes?.data ?? [];

  // Pending registration count for tab badge
  const { data: pendingCountRes } = useQuery({
    queryKey: ['employees', 'pending-count', regionId],
    queryFn: () =>
      apiClient.getPaginated<EmployeeWithRelations[]>('/employees', {
        query: { satker_id: regionId ?? undefined, account_status: 'PENDING_APPROVAL', limit: 1 },
      }),
    staleTime: 30_000,
    retry: false,
  });
  const pendingApprovalCount = pendingCountRes?.meta?.total ?? pendingCountRes?.data?.length ?? 0;

  // Reset local site filter & page when global Satker filter changes
  useEffect(() => {
    setSiteFilter('');
    setPage(1);
  }, [regionId]);

  // Paginated Employees query (aligned with BE GET /employees)
  const {
    data: employeesRes,
    isLoading: isLoadingEmployees,
    isError: isErrorEmployees,
    error: employeesError,
    refetch: refetchEmployees,
  } = useQuery({
    queryKey: [
      'employees',
      'directory',
      regionId,
      siteFilter,
      statusFilter,
      roleFilter,
      incompleteOnly,
      search,
      page,
    ],
    queryFn: () =>
      apiClient.getPaginated<EmployeeWithRelations[]>('/employees', {
        query: {
          satker_id: regionId || siteFilter || undefined,
          account_status: statusFilter === 'all' ? undefined : statusFilter,
          role: roleFilter === 'all' ? undefined : roleFilter,
          incomplete_only: incompleteOnly ? true : undefined,
          search: search.trim() || undefined,
          page,
          limit: APP_CONSTANTS.DEFAULT_PAGE_SIZE,
        },
      }),
  });
  const employees = employeesRes?.data ?? [];
  const paginationMeta = employeesRes?.meta;

  // Unpaginated employee list for Shift Scheduling tab dropdowns
  const { data: allEmployeesRes } = useQuery({
    queryKey: ['employees', 'shift-select', regionId],
    queryFn: () =>
      apiClient.getPaginated<EmployeeWithRelations[]>('/employees', {
        query: {
          satker_id: regionId ?? undefined,
          account_status: 'ACTIVE',
          page: 1,
          limit: 100,
        },
      }),
    enabled: activeTab === 'shifts',
  });
  const shiftEligibleEmployees = allEmployeesRes?.data ?? employees;

  const deactivateMutation = useMutation({
    mutationFn: (id: string) =>
      apiClient.del(`/employees/${id}`, { criticalOperation: 'mutation' }),
    onSuccess: () => {
      toast.success('Akun karyawan dinonaktifkan');
      setDeactivateTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['employees'] });
    },
    onError: (err) => {
      toast.error('Gagal menonaktifkan', err instanceof ApiClientError ? err.message : 'Terjadi kesalahan');
    },
  });

  const reactivateMutation = useMutation({
    mutationFn: (emp: EmployeeWithRelations) =>
      apiClient.put(
        `/employees/${emp.id}`,
        {
          nik: emp.nik ?? undefined,
          employee_code: emp.employee_code ?? undefined,
          full_name: emp.full_name,
          email: emp.email ?? undefined,
          phone: emp.phone ?? undefined,
          account_status: 'ACTIVE',
        },
        { criticalOperation: 'mutation' },
      ),
    onSuccess: () => {
      toast.success('Akun karyawan diaktifkan kembali');
      void queryClient.invalidateQueries({ queryKey: ['employees'] });
    },
    onError: (err) => {
      toast.error(
        'Gagal mengaktifkan kembali',
        err instanceof ApiClientError ? err.message : 'Terjadi kesalahan',
      );
    },
  });

  const resetPasswordMutation = useMutation({
    mutationFn: ({ target, password }: { target: EmployeeWithRelations; password: string }) => {
      const check = AdminResetPasswordSchema.parse({ new_password: password });
      // Include existing nik/employee_code/phone to avoid wiping them on partial PUT /employees/{id}.
      return apiClient.put(
        `/employees/${target.id}`,
        {
          nik: target.nik ?? undefined,
          employee_code: target.employee_code ?? undefined,
          phone: target.phone ?? undefined,
          password: check.new_password,
        },
        { criticalOperation: 'mutation' },
      );
    },
    onSuccess: () => {
      toast.success('Password karyawan berhasil direset');
      setResetPwdTarget(null);
      setNewPassword('');
    },
    onError: (err) => {
      toast.error('Reset password gagal', err instanceof ApiClientError ? err.message : 'Terjadi kesalahan');
    },
  });

  const columns = useMemo<ColumnDef<EmployeeWithRelations, unknown>[]>(
    () => [
      {
        id: 'employee',
        header: 'Karyawan',
        accessorFn: (row) => row.full_name,
        cell: ({ row }) => {
          const emp = row.original;
          const identityCode = formatEmployeeIdentityCode(emp);
          return (
            <div className="flex items-center gap-2.5 min-w-[190px] max-w-[240px]">
              <UserAvatar
                src={emp.avatar_url}
                name={emp.full_name}
                size="sm"
                variant="muted"
              />
              <div className="flex flex-col min-w-0">
                <span className="font-label text-label-md text-on-surface-card truncate" title={emp.full_name}>
                  {emp.full_name}
                </span>
                <span className="font-mono text-[12px] text-outline tabular-nums truncate">
                  {identityCode}
                </span>
              </div>
            </div>
          );
        },
      },
      {
        id: 'contact',
        header: 'Kontak',
        accessorFn: (row) => row.email ?? '',
        cell: ({ row }) => {
          const emp = row.original;
          return (
            <div className="flex flex-col min-w-[150px] max-w-[210px]">
              <span className="font-body text-body-sm text-on-surface-card truncate" title={emp.email || undefined}>
                {emp.email || '—'}
              </span>
              <span className="font-mono text-[12px] text-outline tabular-nums truncate">
                {emp.phone || '—'}
              </span>
            </div>
          );
        },
      },
      {
        id: 'position',
        header: 'Jabatan & Peran',
        accessorFn: (row) => formatPositionLabel(row.position, row.role),
        cell: ({ row }) => {
          const emp = row.original;
          const rawRole = emp.role?.toUpperCase();
          const normalizedRole = (
            rawRole === 'HRD'
              ? 'branch_admin'
              : rawRole === 'SUPER_ADMIN'
                ? 'super_admin'
                : rawRole === 'EMPLOYEE'
                  ? 'employee'
                  : emp.role?.toLowerCase()
          ) as keyof typeof USER_ROLE_LABELS;
          const roleLabel = USER_ROLE_LABELS[normalizedRole] ?? emp.role;
          const posLabel = formatPositionLabel(emp.position);
          return (
            <div className="flex flex-col min-w-[140px] max-w-[200px]">
              <span className="font-body text-body-sm text-on-surface-card truncate" title={posLabel}>
                {posLabel}
              </span>
              <span className="font-label text-[12px] text-outline truncate">
                {roleLabel}
              </span>
            </div>
          );
        },
      },
      {
        id: 'location',
        header: 'Satker & Shift',
        accessorFn: (row) => row.satker?.name ?? row.work_location?.name ?? row.region?.name ?? '',
        cell: ({ row }) => {
          const emp = row.original;
          const satkerLabel = emp.satker?.name ?? emp.work_location?.name ?? emp.region?.name ?? '—';
          const shiftLabel = emp.default_shift?.name ?? (emp.is_location_locked === false ? 'Lokasi Fleksibel' : 'Shift Default');
          return (
            <div className="flex flex-col min-w-[140px] max-w-[200px]">
              <span className="font-body text-body-sm text-on-surface-card truncate" title={satkerLabel}>
                {satkerLabel}
              </span>
              <span className="font-body text-[12px] text-outline truncate" title={shiftLabel}>
                {shiftLabel}
              </span>
            </div>
          );
        },
      },
      {
        id: 'completeness',
        header: 'Kelengkapan',
        enableSorting: false,
        cell: ({ row }) => {
          const emp = row.original;
          // Prefer server-computed Wave 7B completeness when available; fallback to client check.
          if (typeof emp.profile_completeness_pct === 'number' && Array.isArray(emp.missing_fields)) {
            if (emp.missing_fields.length === 0 || emp.profile_completeness_pct >= 100) {
              return (
                <Badge variant="success" size="sm" className="whitespace-nowrap">
                  Lengkap (100%)
                </Badge>
              );
            }
            return (
              <Badge
                variant={emp.missing_fields.length >= 3 ? 'warning' : 'muted'}
                size="sm"
                title={`Belum lengkap (${emp.profile_completeness_pct}%): ${emp.missing_fields.join(', ')}`}
                className="whitespace-nowrap cursor-help"
              >
                {emp.profile_completeness_pct}% · Kurang {emp.missing_fields.length}
              </Badge>
            );
          }

          const isAdminAccount = String(emp.role ?? '').toUpperCase() === 'SUPER_ADMIN';
          const missing: string[] = [];
          if (!emp.nik) missing.push('NIK');
          if (!emp.employee_code) missing.push('Kode Karyawan');
          if (!emp.phone) missing.push('Telepon');
          if (!isAdminAccount && !emp.satker && !emp.work_location && !emp.region) missing.push('Satker');
          if (!emp.position) missing.push('Jabatan');
          if (!isAdminAccount && !emp.default_shift) missing.push('Shift');
          if (!emp.join_date) missing.push('Tgl Masuk');

          if (missing.length === 0) {
            return (
              <Badge variant="success" size="sm" className="whitespace-nowrap">
                Lengkap
              </Badge>
            );
          }
          return (
            <Badge
              variant={missing.length >= 3 ? 'warning' : 'muted'}
              size="sm"
              title={`Belum lengkap: ${missing.join(', ')}`}
              className="whitespace-nowrap cursor-help"
            >
              Kurang {missing.length}
            </Badge>
          );
        },
      },
      {
        id: 'status',
        header: 'Status',
        accessorFn: (row) => row.account_status ?? (row.is_active ? 'ACTIVE' : 'INACTIVE'),
        cell: ({ row }) => {
          const emp = row.original;
          const status = emp.account_status ?? (emp.is_active ? 'ACTIVE' : 'INACTIVE');
          const statusMap: Record<string, { label: string; variant: 'success' | 'warning' | 'error' | 'muted' }> = {
            ACTIVE: { label: 'Aktif', variant: 'success' },
            PENDING_APPROVAL: { label: 'Menunggu Verifikasi', variant: 'warning' },
            REJECTED: { label: 'Ditolak', variant: 'error' },
            INACTIVE: { label: 'Nonaktif', variant: 'muted' },
          };
          const badge = statusMap[status] ?? { label: status, variant: 'muted' as const };
          return (
            <Badge variant={badge.variant} size="sm" dot className="whitespace-nowrap">
              {badge.label}
            </Badge>
          );
        },
      },
      {
        id: 'actions',
        header: () => <div className="text-right">Aksi</div>,
        enableSorting: false,
        cell: ({ row }) => {
          const emp = row.original;
          const isSelf = emp.id === currentUser?.id;
          const isActiveAccount = emp.account_status ? emp.account_status === 'ACTIVE' : emp.is_active;
          return (
            <div className="flex items-center justify-end gap-1 whitespace-nowrap">
              <Button
                variant="ghost"
                size="sm"
                title="Edit karyawan"
                aria-label={`Edit karyawan ${emp.full_name}`}
                onClick={() => {
                  setEditingEmployee(emp);
                  setEmpModalOpen(true);
                }}
              >
                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                title="Reset password"
                aria-label={`Reset password ${emp.full_name}`}
                onClick={() => {
                  setResetPwdTarget(emp);
                  setNewPassword('');
                }}
              >
                <KeyRound className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
              </Button>
              {isActiveAccount && !isSelf && (
                <Button
                  variant="ghost"
                  size="sm"
                  title="Nonaktifkan karyawan"
                  aria-label={`Nonaktifkan karyawan ${emp.full_name}`}
                  className="text-error hover:bg-error-bg"
                  onClick={() => setDeactivateTarget(emp)}
                >
                  <UserX className="w-3.5 h-3.5" />
                </Button>
              )}
              {!isActiveAccount && (emp.account_status ?? (emp.is_active ? 'ACTIVE' : 'INACTIVE')) === 'INACTIVE' && (
                <Button
                  variant="secondary"
                  size="sm"
                  title="Aktifkan kembali akun ini"
                  disabled={reactivateMutation.isPending}
                  loading={reactivateMutation.isPending && reactivateMutation.variables?.id === emp.id}
                  onClick={() => reactivateMutation.mutate(emp)}
                >
                  Aktifkan
                </Button>
              )}
            </div>
          );
        },
      },
    ],
    [currentUser?.id, reactivateMutation.isPending, reactivateMutation.variables?.id],
  );

  return (
    <div className="flex flex-col gap-5">
      {/* Header matching Stitch D6 */}
      <div className="bg-surface-card border border-border rounded-md p-4 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div role="tablist" className="inline-flex bg-surface-muted p-1 rounded border border-border gap-1">
          <button
            type="button"
            role="tab"
            data-testid="admin-employees-tab-list"
            aria-selected={activeTab === 'employees'}
            onClick={() => setActiveTab('employees')}
            className={`px-3.5 py-1.5 rounded-sm font-label text-label-md transition-colors ${
              activeTab === 'employees'
                ? 'bg-surface-card text-on-surface-card shadow-sm'
                : 'text-on-surface-muted hover:text-on-surface'
            }`}
          >
            Direktori Karyawan
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'shifts'}
            data-testid="admin-employees-tab-shifts"
            onClick={() => setActiveTab('shifts')}
            className={`px-3.5 py-1.5 rounded-sm font-label text-label-md transition-colors ${
              activeTab === 'shifts'
                ? 'bg-surface-card text-on-surface-card shadow-sm'
                : 'text-on-surface-muted hover:text-on-surface'
            }`}
          >
            Master Shift & Jadwal
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'verification'}
            data-testid="admin-employees-tab-verification"
            onClick={() => setActiveTab('verification')}
            className={`px-3.5 py-1.5 rounded-sm font-label text-label-md transition-colors inline-flex items-center gap-2 ${
              activeTab === 'verification'
                ? 'bg-surface-card text-on-surface-card shadow-sm'
                : 'text-on-surface-muted hover:text-on-surface'
            }`}
          >
            <span>Verifikasi & Registrasi</span>
            {pendingApprovalCount > 0 && (
              <Badge variant="warning" size="sm">
                {pendingApprovalCount}
              </Badge>
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <RefreshButton group="employees" data-testid="admin-employees-refresh-btn" />
          {activeTab === 'employees' && (
            <>
              <Button
                variant="secondary"
                size="md"
                data-testid="admin-employees-import-btn"
                leftIcon={<Upload className="w-4 h-4" />}
                onClick={() => setBulkImportOpen(true)}
              >
                Bulk Import
              </Button>
              <Button
                variant="primary"
                size="md"
                leftIcon={<Plus className="w-4 h-4" />}
                onClick={() => {
                  setEditingEmployee(null);
                  setEmpModalOpen(true);
                }}
              >
                Tambah Karyawan
              </Button>
            </>
          )}
        </div>
      </div>

      {activeTab === 'employees' ? (
        <>
          {/* Filter Bar */}
          <Card className="p-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-center">
              <Input
                type="search"
                placeholder="Cari nama, NIK, email, atau jabatan..."
                leftIcon={<Search className="w-4 h-4" />}
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />

              <Select
                aria-label="Filter Satker"
                value={siteFilter}
                onChange={(e) => {
                  setSiteFilter(e.target.value);
                  setPage(1);
                }}
                options={[
                  { value: '', label: `Semua Satker (${workLocations.length})` },
                  ...workLocations.map((loc) => ({
                    value: loc.id,
                    label: 'code' in loc && (loc as { code?: string }).code ? `${(loc as { code?: string }).code} — ${loc.name}` : loc.name,
                  })),
                ]}
              />

              <Select
                aria-label="Filter status akun"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(
                    e.target.value as 'all' | 'ACTIVE' | 'PENDING_APPROVAL' | 'INACTIVE' | 'REJECTED',
                  );
                  setPage(1);
                }}
                options={[
                  { value: 'all', label: 'Semua Status' },
                  { value: 'ACTIVE', label: 'Aktif' },
                  { value: 'PENDING_APPROVAL', label: 'Menunggu Verifikasi' },
                  { value: 'INACTIVE', label: 'Nonaktif' },
                  { value: 'REJECTED', label: 'Ditolak' },
                ]}
              />

              <Select
                aria-label="Filter peran"
                value={roleFilter}
                onChange={(e) => {
                  setRoleFilter(e.target.value as 'all' | 'EMPLOYEE' | 'HRD' | 'SUPER_ADMIN');
                  setPage(1);
                }}
                options={[
                  { value: 'all', label: 'Semua Peran' },
                  { value: 'EMPLOYEE', label: 'Karyawan' },
                  { value: 'HRD', label: 'Admin HRD' },
                  { value: 'SUPER_ADMIN', label: 'Admin' },
                ]}
              />

              <label className="inline-flex items-center gap-2 px-3 py-2 rounded border border-border bg-surface text-body-sm text-on-surface cursor-pointer select-none whitespace-nowrap">
                <input
                  type="checkbox"
                  data-testid="admin-employees-incomplete-only"
                  checked={incompleteOnly}
                  onChange={(e) => {
                    setIncompleteOnly(e.target.checked);
                    setPage(1);
                  }}
                  className="rounded border-border text-accent focus:ring-accent"
                />
                <span>Hanya Belum Lengkap</span>
              </label>
            </div>
          </Card>

          {/* Employee DataTable */}
          <Card className="overflow-hidden">
            <DataTable
              columns={columns}
              data={employees}
              isLoading={isLoadingEmployees}
              isError={isErrorEmployees}
              errorTitle="Gagal memuat daftar karyawan"
              errorMessage={
                employeesError instanceof ApiClientError
                  ? employeesError.message
                  : 'Terjadi gangguan saat memuat direktori karyawan.'
              }
              onRetry={() => void refetchEmployees()}
              pagination={paginationMeta}
              onPageChange={setPage}
              getRowId={(row) => row.id}
              emptyTitle="Belum ada karyawan"
              emptyDescription="Tidak ditemukan data karyawan yang cocok dengan filter saat ini."
              emptyAction={
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setEditingEmployee(null);
                    setEmpModalOpen(true);
                  }}
                >
                  + Tambah Karyawan
                </Button>
              }
            />
          </Card>
        </>
      ) : activeTab === 'verification' ? (
        <RegistrationVerifyTabPanel />
      ) : (
        <ShiftsTabPanel
          regionId={regionId}
          regions={regions}
          employees={shiftEligibleEmployees}
        />
      )}

      {/* Create / Edit Employee Modal */}
      <EmployeeFormModal
        open={empModalOpen}
        employee={editingEmployee}
        regions={regions}
        workLocations={workLocations}
        defaultRegionId={regionId}
        onClose={() => setEmpModalOpen(false)}
      />

      {/* Bulk Import Excel/CSV Modal */}
      <BulkImportModal open={bulkImportOpen} onClose={() => setBulkImportOpen(false)} />

      {/* Deactivate Confirmation Modal */}
      <Modal
        open={Boolean(deactivateTarget)}
        onClose={() => !deactivateMutation.isPending && setDeactivateTarget(null)}
        preventClose={deactivateMutation.isPending}
        size="sm"
        title="Nonaktifkan Akun Karyawan"
        description={`Yakin ingin menonaktifkan ${deactivateTarget?.full_name ?? ''} (${deactivateTarget?.nik ?? deactivateTarget?.employee_code ?? deactivateTarget?.email ?? ''})?`}
        footer={
          <>
            <Button
              variant="secondary"
              disabled={deactivateMutation.isPending}
              onClick={() => setDeactivateTarget(null)}
            >
              Batal
            </Button>
            <Button
              variant="danger"
              loading={deactivateMutation.isPending}
              onClick={() => {
                if (deactivateMutation.isPending || !deactivateTarget) return;
                deactivateMutation.mutate(deactivateTarget.id);
              }}
            >
              Ya, Nonaktifkan
            </Button>
          </>
        }
      >
        <p className="font-body text-body-sm text-on-surface-muted">
          Karyawan yang dinonaktifkan tidak akan bisa login atau melakukan absensi, namun riwayat absensi dan slip gajinya tetap tersimpan.
        </p>
      </Modal>

      {/* Reset Password Modal */}
      <Modal
        open={Boolean(resetPwdTarget)}
        onClose={() => !resetPasswordMutation.isPending && setResetPwdTarget(null)}
        preventClose={resetPasswordMutation.isPending}
        size="sm"
        title="Reset Password Karyawan"
        description={
          resetPwdTarget
            ? `${resetPwdTarget.full_name} (${resetPwdTarget.nik ?? resetPwdTarget.employee_code ?? resetPwdTarget.email})`
            : undefined
        }
        footer={
          <>
            <Button
              variant="secondary"
              disabled={resetPasswordMutation.isPending}
              onClick={() => setResetPwdTarget(null)}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="admin-reset-password-form"
              variant="primary"
              loading={resetPasswordMutation.isPending}
            >
              Simpan Password Baru
            </Button>
          </>
        }
      >
        <form
          id="admin-reset-password-form"
          noValidate
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!resetPwdTarget) return;
            const check = AdminResetPasswordSchema.safeParse({ new_password: newPassword });
            if (!check.success) {
              toast.error('Password tidak valid', check.error.issues[0]?.message ?? 'Minimal 8 karakter');
              return;
            }
            resetPasswordMutation.mutate({ target: resetPwdTarget, password: newPassword });
          }}
        >
          <div className="rounded border border-warning/30 bg-warning-bg px-3 py-2 text-body-sm text-on-warning-bg">
            Password aktif karyawan akan langsung diganti setelah disimpan.
          </div>
          <Input
            label="Password Baru"
            type={showResetPwd ? 'text' : 'password'}
            autoComplete="new-password"
            minLength={8}
            maxLength={72}
            required
            placeholder="Minimal 8 karakter"
            hint="Berikan password baru ini secara langsung kepada karyawan."
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            rightElement={
              <button
                type="button"
                aria-label={showResetPwd ? 'Sembunyikan password' : 'Tampilkan password'}
                onClick={() => setShowResetPwd((prev) => !prev)}
                className="p-1 text-outline hover:text-on-surface rounded"
              >
                {showResetPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            }
          />
        </form>
      </Modal>
    </div>
  );
}

export default EmployeesShiftsPage;
