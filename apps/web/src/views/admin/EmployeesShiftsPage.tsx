import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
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
import { Badge, Button, Card, DataTable, Input, Modal, Select, useToast } from '@/components/ui';
import { useAuth } from '@/core/auth/AuthContext';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import { useRegionFilter } from '@/core/region/RegionFilterContext';
import { BulkImportModal } from '@/features/admin-ops/BulkImportModal';
import { EmployeeFormModal } from '@/features/admin-ops/EmployeeFormModal';
import { formatEmployeeIdentityCode, formatPositionLabel, getInitials } from '@/features/admin-ops/format';
import { ShiftsTabPanel } from '@/features/admin-ops/ShiftsTabPanel';
import { RegistrationVerifyTabPanel } from '@/features/admin-ops/RegistrationVerifyTabPanel';
import type { EmployeeWithRelations, WorkLocationWithRegion } from '@/features/admin-ops/types';

type ActiveTab = 'employees' | 'shifts' | 'verification';

export function EmployeesShiftsPage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { user: currentUser } = useAuth();
  const { regionId, regions, activeTimezone } = useRegionFilter();

  const [activeTab, setActiveTab] = useState<ActiveTab>('employees');

  // Employee Directory filters + server pagination
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [siteFilter, setSiteFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'ACTIVE' | 'PENDING_APPROVAL' | 'INACTIVE' | 'REJECTED'
  >('all');
  const [roleFilter, setRoleFilter] = useState<'all' | 'EMPLOYEE' | 'HRD' | 'SUPER_ADMIN'>('all');

  // Modals
  const [empModalOpen, setEmpModalOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<EmployeeWithRelations | null>(null);
  const [bulkImportOpen, setBulkImportOpen] = useState(false);
  const [deactivateTarget, setDeactivateTarget] = useState<EmployeeWithRelations | null>(null);
  const [resetPwdTarget, setResetPwdTarget] = useState<EmployeeWithRelations | null>(null);
  const [newPassword, setNewPassword] = useState('');

  // Satkers dropdown
  const { data: sitesRes } = useQuery({
    queryKey: ['satkers', 'employees-filter', regionId],
    queryFn: () =>
      apiClient.getPaginated<WorkLocationWithRegion[]>('/satkers', {
        query: { satker_id: regionId ?? undefined, limit: 200 },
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

  // Paginated Employees query (aligned with BE GET /employees)
  const { data: employeesRes, isLoading: isLoadingEmployees } = useQuery({
    queryKey: [
      'employees',
      'directory',
      regionId,
      siteFilter,
      statusFilter,
      roleFilter,
      search,
      page,
    ],
    queryFn: () =>
      apiClient.getPaginated<EmployeeWithRelations[]>('/employees', {
        query: {
          satker_id: siteFilter || regionId || undefined,
          account_status: statusFilter === 'all' ? undefined : statusFilter,
          role: roleFilter === 'all' ? undefined : roleFilter,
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

  const resetPasswordMutation = useMutation({
    mutationFn: ({ id, password }: { id: string; password: string }) => {
      const check = AdminResetPasswordSchema.parse({ new_password: password });
      return apiClient.put(`/employees/${id}`, { password: check.new_password }, {
        criticalOperation: 'mutation',
      });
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
            <div className="flex items-center gap-2.5 min-w-[180px]">
              <div className="w-8 h-8 rounded-full bg-surface-muted text-on-surface-muted border border-border flex items-center justify-center font-label text-label-sm shrink-0">
                {getInitials(emp.full_name)}
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-label text-label-md text-on-surface-card truncate">
                  {emp.full_name}
                </span>
                <span className="font-mono text-mono-sm text-outline tabular-nums">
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
            <div className="flex flex-col min-w-[160px]">
              <span className="font-body text-body-sm text-on-surface-card truncate">
                {emp.email || '—'}
              </span>
              <span className="font-mono text-mono-sm text-outline tabular-nums">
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
          return (
            <div className="flex flex-col">
              <span className="font-body text-body-sm text-on-surface-card">
                {formatPositionLabel(emp.position)}
              </span>
              <span className="font-label text-label-sm text-outline">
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
            <div className="flex flex-col">
              <span className="font-body text-body-sm text-on-surface-card">
                {satkerLabel}
              </span>
              <span className="font-body text-body-sm text-outline">
                {shiftLabel}
              </span>
            </div>
          );
        },
      },
      {
        id: 'status',
        header: 'Status Akun',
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
            <Badge variant={badge.variant} dot>
              {badge.label}
            </Badge>
          );
        },
      },
      {
        id: 'actions',
        header: 'Aksi',
        enableSorting: false,
        cell: ({ row }) => {
          const emp = row.original;
          const isSelf = emp.id === currentUser?.id;
          const isActiveAccount = emp.account_status ? emp.account_status === 'ACTIVE' : emp.is_active;
          return (
            <div className="flex items-center justify-end gap-1">
              <Button
                variant="ghost"
                size="sm"
                title="Edit karyawan"
                onClick={() => {
                  setEditingEmployee(emp);
                  setEmpModalOpen(true);
                }}
              >
                <Pencil className="w-3.5 h-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                title="Reset password"
                onClick={() => {
                  setResetPwdTarget(emp);
                  setNewPassword('');
                }}
              >
                <KeyRound className="w-3.5 h-3.5 text-accent" />
              </Button>
              {isActiveAccount && !isSelf && (
                <Button
                  variant="ghost"
                  size="sm"
                  title="Nonaktifkan karyawan"
                  className="text-error hover:bg-error-bg"
                  onClick={() => setDeactivateTarget(emp)}
                >
                  <UserX className="w-3.5 h-3.5" />
                </Button>
              )}
            </div>
          );
        },
      },
    ],
    [currentUser?.id],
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

        {activeTab === 'employees' && (
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant="secondary"
              size="md"
              disabled
              title="Endpoint /employees/import belum tersedia di backend"
              leftIcon={<Upload className="w-4 h-4" />}
              onClick={() => setBulkImportOpen(true)}
            >
              Bulk Import (Segera)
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
          </div>
        )}
      </div>

      {activeTab === 'employees' ? (
        <>
          {/* Filter Bar */}
          <Card className="p-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-center">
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
                  { value: 'SUPER_ADMIN', label: 'Super Admin' },
                ]}
              />
            </div>
          </Card>

          {/* Employee DataTable */}
          <Card className="overflow-hidden">
            <DataTable
              columns={columns}
              data={employees}
              isLoading={isLoadingEmployees}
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
        onClose={() => setDeactivateTarget(null)}
        size="sm"
        title="Nonaktifkan Akun Karyawan"
        description={`Yakin ingin menonaktifkan ${deactivateTarget?.full_name ?? ''} (${deactivateTarget?.nik ?? deactivateTarget?.employee_code ?? deactivateTarget?.email ?? ''})?`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeactivateTarget(null)}>
              Batal
            </Button>
            <Button
              variant="danger"
              loading={deactivateMutation.isPending}
              onClick={() => deactivateTarget && deactivateMutation.mutate(deactivateTarget.id)}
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
        onClose={() => setResetPwdTarget(null)}
        size="sm"
        title="Reset Password Karyawan"
        description={
          resetPwdTarget
            ? `${resetPwdTarget.full_name} (${resetPwdTarget.nik ?? resetPwdTarget.employee_code ?? resetPwdTarget.email})`
            : undefined
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setResetPwdTarget(null)}>
              Batal
            </Button>
            <Button
              variant="primary"
              loading={resetPasswordMutation.isPending}
              onClick={() => {
                if (!resetPwdTarget) return;
                const check = AdminResetPasswordSchema.safeParse({ new_password: newPassword });
                if (!check.success) {
                  toast.error('Password tidak valid', check.error.issues[0]?.message ?? 'Minimal 8 karakter');
                  return;
                }
                resetPasswordMutation.mutate({ id: resetPwdTarget.id, password: newPassword });
              }}
            >
              Simpan Password Baru
            </Button>
          </>
        }
      >
        <Input
          label="Password Baru"
          type="text"
          required
          placeholder="Minimal 8 karakter"
          hint="Berikan password baru ini secara langsung kepada karyawan."
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
        />
      </Modal>
    </div>
  );
}

export default EmployeesShiftsPage;
