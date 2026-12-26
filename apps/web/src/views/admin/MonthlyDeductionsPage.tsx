import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Pencil,
  Search,
  Upload,
  Wallet,
} from 'lucide-react';
import {
  UpsertCompensationRequestSchema,
  type CompensationImportResult,
  type EmployeeCompensation,
} from '@hris/shared';
import { cn } from '@/lib/cn';
import { useAuth } from '@/core/auth/AuthContext';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import { useRegionFilter } from '@/core/region/RegionFilterContext';
import {
  clearFormDraft,
  hasFormDraft,
  loadFormDraft,
  saveFormDraft,
} from '@/core/storage/formDraftCache';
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
import { formatDateId, formatRupiah, getErrorMessage } from '@/features/admin-hr/formatters';
import {
  formatEmployeeIdentityCode,
  formatPositionLabel,
  getLocalTodayIso,
} from '@/features/admin-ops/format';
import type { EmployeeWithRelations } from '@/features/admin-ops/types';
import { downloadCompensationTemplateXlsx } from '@/features/payroll/payrollHelpers';

type CompTab = 'employees' | 'import';

interface CompFormState {
  base_salary_idr: string;
  fixed_allowance_idr: string;
  bpjs_kesehatan_employee_idr: string;
  bpjs_kesehatan_company_idr: string;
  bpjs_tk_employee_idr: string;
  bpjs_tk_company_idr: string;
  effective_from: string;
}

const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

function buildEmptyForm(todayIso: string): CompFormState {
  return {
    base_salary_idr: '0',
    fixed_allowance_idr: '0',
    bpjs_kesehatan_employee_idr: '0',
    bpjs_kesehatan_company_idr: '0',
    bpjs_tk_employee_idr: '0',
    bpjs_tk_company_idr: '0',
    effective_from: todayIso,
  };
}

export function MonthlyDeductionsPage() {
  const { hasRole } = useAuth();
  const { regionId } = useRegionFilter();
  const toast = useToast();
  const queryClient = useQueryClient();

  const isHrd = hasRole('branch_admin');
  const todayIso = useMemo(() => getLocalTodayIso(), []);

  const [activeTab, setActiveTab] = useState<CompTab>('employees');
  const [search, setSearch] = useState('');
  const [compStatusFilter, setCompStatusFilter] = useState<'all' | 'true' | 'false'>('all');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  useEffect(() => {
    setPage(1);
  }, [regionId]);

  // Edit Compensation Modal
  const [selectedEmp, setSelectedEmp] = useState<EmployeeWithRelations | null>(null);
  const [form, setForm] = useState<CompFormState>(() => buildEmptyForm(todayIso));
  const [formError, setFormError] = useState<string | null>(null);
  const [loadingComp, setLoadingComp] = useState(false);
  const [existingComp, setExistingComp] = useState<EmployeeCompensation | null>(null);
  const compLoadSeqRef = useRef(0);

  // Import Excel state
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importResult, setImportResult] = useState<CompensationImportResult | null>(null);
  const [importConfirmOpen, setImportConfirmOpen] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);

  const handleDownloadCompTemplate = async () => {
    if (downloadingTemplate) return;
    setDownloadingTemplate(true);
    try {
      await downloadCompensationTemplateXlsx();
      toast.success('Template berhasil diunduh', 'template-import-kompensasi.xlsx');
    } catch (err) {
      toast.error(
        'Gagal mengunduh template',
        err instanceof Error ? err.message : 'Coba ulangi kembali.',
      );
    } finally {
      setDownloadingTemplate(false);
    }
  };

  const employeesQuery = useQuery({
    queryKey: ['compensation', 'employees', { regionId, search, compStatusFilter, page, pageSize }],
    queryFn: () =>
      apiClient.getPaginated<EmployeeWithRelations[]>('/employees', {
        query: {
          satker_id: regionId ?? undefined,
          account_status: 'ACTIVE',
          search: search.trim() || undefined,
          has_compensation: compStatusFilter === 'all' ? undefined : compStatusFilter,
          page,
          limit: pageSize,
        },
      }),
  });

  const rows = employeesQuery.data?.data ?? [];
  const pagination = employeesQuery.data?.meta;

  const [compLoadError, setCompLoadError] = useState<string | null>(null);
  const compDraftKey = selectedEmp ? `modal:compensation:${selectedEmp.id}` : null;
  const compHydratedRef = useRef<string | null>(null);
  const compBaselineRef = useRef<string>('');

  useEffect(() => {
    if (!compDraftKey || compHydratedRef.current !== compDraftKey) return;
    if (JSON.stringify(form) === compBaselineRef.current) {
      clearFormDraft(compDraftKey);
    } else {
      saveFormDraft(compDraftKey, form as unknown as Record<string, unknown>);
    }
  }, [compDraftKey, form]);

  const openCompensationModal = async (emp: EmployeeWithRelations) => {
    const seq = ++compLoadSeqRef.current;
    const key = `modal:compensation:${emp.id}`;
    compHydratedRef.current = null;
    setSelectedEmp(emp);
    const emptyBase = buildEmptyForm(todayIso);
    setForm(emptyBase);
    setExistingComp(null);
    setFormError(null);
    setCompLoadError(null);
    setLoadingComp(true);

    try {
      const comp = await apiClient.get<EmployeeCompensation>(`/employees/${emp.id}/compensation`);
      if (compLoadSeqRef.current !== seq) return;
      setExistingComp(comp);
      const serverBase: CompFormState = {
        base_salary_idr: String(comp.base_salary_idr),
        fixed_allowance_idr: String(comp.fixed_allowance_idr),
        bpjs_kesehatan_employee_idr: String(comp.bpjs_kesehatan_employee_idr),
        bpjs_kesehatan_company_idr: String(comp.bpjs_kesehatan_company_idr),
        bpjs_tk_employee_idr: String(comp.bpjs_tk_employee_idr),
        bpjs_tk_company_idr: String(comp.bpjs_tk_company_idr),
        effective_from: comp.effective_from,
      };
      compBaselineRef.current = JSON.stringify(serverBase);
      setForm(hasFormDraft(key) ? loadFormDraft(key, serverBase) : serverBase);
      compHydratedRef.current = key;
    } catch (err) {
      if (compLoadSeqRef.current !== seq) return;
      if (err instanceof ApiClientError && err.status === 404) {
        setExistingComp(null);
        compBaselineRef.current = JSON.stringify(emptyBase);
        setForm(hasFormDraft(key) ? loadFormDraft(key, emptyBase) : emptyBase);
        compHydratedRef.current = key;
      } else {
        const msg = getErrorMessage(err, 'Gagal memuat data kompensasi eksisting.');
        setCompLoadError(msg);
        toast.error('Gagal memuat data kompensasi', msg);
      }
    } finally {
      if (compLoadSeqRef.current === seq) {
        setLoadingComp(false);
      }
    }
  };

  const upsertMutation = useMutation({
    mutationFn: (payload: { userId: string; data: CompFormState }) => {
      const parsed = UpsertCompensationRequestSchema.parse({
        base_salary_idr: Number(payload.data.base_salary_idr),
        fixed_allowance_idr: Number(payload.data.fixed_allowance_idr),
        bpjs_kesehatan_employee_idr: Number(payload.data.bpjs_kesehatan_employee_idr),
        bpjs_kesehatan_company_idr: Number(payload.data.bpjs_kesehatan_company_idr),
        bpjs_tk_employee_idr: Number(payload.data.bpjs_tk_employee_idr),
        bpjs_tk_company_idr: Number(payload.data.bpjs_tk_company_idr),
        effective_from: payload.data.effective_from,
      });
      return apiClient.put<EmployeeCompensation>(`/employees/${payload.userId}/compensation`, parsed, {
        criticalOperation: 'mutation',
      });
    },
    onSuccess: (saved, vars) => {
      clearFormDraft(`modal:compensation:${vars.userId}`);
      toast.success(
        'Kompensasi disimpan',
        `${selectedEmp?.full_name ?? 'Karyawan'} • Gaji Pokok ${formatRupiah(saved.base_salary_idr)}`,
      );
      setSelectedEmp(null);
      void queryClient.invalidateQueries({ queryKey: ['compensation'] });
    },
    onError: (err) => {
      const msg = getErrorMessage(err, 'Gagal menyimpan kompensasi.');
      setFormError(msg);
      toast.error('Gagal menyimpan kompensasi', msg);
    },
  });

  const importMutation = useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
      fd.append('file', file);
      return apiClient.post<CompensationImportResult>('/compensations/import', fd, {
        criticalOperation: 'mutation',
        timeoutMs: 30_000,
      });
    },
    onSuccess: (res) => {
      setImportResult(res);
      setImportFile(null);
      if (res.failed_count === 0) {
        toast.success('Import kompensasi berhasil', `${res.success_count} baris disimpan.`);
      } else {
        toast.warning(
          'Import selesai dengan catatan',
          `${res.success_count} berhasil, ${res.failed_count} baris ditolak.`,
        );
      }
      void queryClient.invalidateQueries({ queryKey: ['compensation'] });
    },
    onError: (err) => {
      toast.error('Import kompensasi gagal', getErrorMessage(err));
    },
  });

  const handleSaveSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!selectedEmp || upsertMutation.isPending) return;

    const parsed = UpsertCompensationRequestSchema.safeParse({
      base_salary_idr: Number(form.base_salary_idr),
      fixed_allowance_idr: Number(form.fixed_allowance_idr),
      bpjs_kesehatan_employee_idr: Number(form.bpjs_kesehatan_employee_idr),
      bpjs_kesehatan_company_idr: Number(form.bpjs_kesehatan_company_idr),
      bpjs_tk_employee_idr: Number(form.bpjs_tk_employee_idr),
      bpjs_tk_company_idr: Number(form.bpjs_tk_company_idr),
      effective_from: form.effective_from,
    });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Periksa nominal dan tanggal berlaku.');
      return;
    }

    setFormError(null);
    upsertMutation.mutate({ userId: selectedEmp.id, data: form });
  };

  const handleImportFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    if (!file) {
      setImportFile(null);
      return;
    }
    if (!file.name.toLowerCase().endsWith('.xlsx')) {
      toast.error('Format berkas tidak valid', 'Gunakan file Excel berformat .xlsx.');
      e.target.value = '';
      return;
    }
    if (file.size > MAX_IMPORT_BYTES) {
      toast.error('Ukuran berkas terlalu besar', 'Ukuran maksimal file import adalah 5 MB.');
      e.target.value = '';
      return;
    }
    setImportFile(file);
  };

  const columns = useMemo<ColumnDef<EmployeeWithRelations, unknown>[]>(
    () => [
      {
        id: 'employee',
        header: 'Karyawan',
        accessorFn: (row) => row.full_name,
        cell: ({ row }) => {
          const emp = row.original;
          const pos = formatPositionLabel(emp.position, '');
          return (
            <div className="flex flex-col">
              <span className="font-label text-label-md text-on-surface-card">{emp.full_name}</span>
              <span className="font-body text-body-sm text-outline">
                <span className="font-mono text-mono-sm">{formatEmployeeIdentityCode(emp)}</span>
                {pos ? ` • ${pos}` : ''}
              </span>
            </div>
          );
        },
      },
      {
        id: 'satker',
        header: 'Satker',
        accessorFn: (row) => row.satker?.name ?? '',
        cell: ({ row }) => (
          <span className="font-body text-body-sm text-on-surface-card">
            {row.original.satker?.name ?? '—'}
          </span>
        ),
      },
      {
        id: 'role',
        header: 'Peran',
        accessorKey: 'role',
        cell: ({ row }) => (
          <Badge variant={String(row.original.role).toUpperCase() === 'SUPER_ADMIN' ? 'dark' : 'muted'}>
            {String(row.original.role).toUpperCase()}
          </Badge>
        ),
      },
      {
        id: 'has_compensation',
        header: 'Status Gaji',
        accessorFn: (row) => (row.has_compensation ? 'Sudah Diatur' : 'Belum Diatur'),
        cell: ({ row }) =>
          row.original.has_compensation === undefined ? (
            <span className="font-body text-body-sm text-outline">—</span>
          ) : row.original.has_compensation ? (
            <Badge variant="success">Sudah Diatur</Badge>
          ) : (
            <Badge variant="warning">Belum Diatur</Badge>
          ),
      },
      {
        id: 'actions',
        header: () => <div className="text-right">Kompensasi &amp; BPJS</div>,
        enableSorting: false,
        cell: ({ row }) => {
          const emp = row.original;
          const isTargetSuperAdmin =
            String(emp.role).toUpperCase() === 'SUPER_ADMIN';
          const forbiddenForHrd = isHrd && isTargetSuperAdmin;

          return (
            <div className="flex justify-end">
              <Button
                variant="secondary"
                size="sm"
                data-testid={`admin-comp-edit-${emp.id}`}
                disabled={forbiddenForHrd}
                title={
                  forbiddenForHrd
                    ? 'HRD tidak diizinkan mengubah kompensasi akun Super Admin'
                    : 'Lihat & atur kompensasi karyawan'
                }
                leftIcon={<Pencil className="w-3.5 h-3.5" />}
                onClick={() => void openCompensationModal(emp)}
              >
                Atur Kompensasi
              </Button>
            </div>
          );
        },
      },
    ],
    [isHrd],
  );

  const estimatedGross =
    (Number(form.base_salary_idr) || 0) + (Number(form.fixed_allowance_idr) || 0);
  const estimatedBpjsEmp =
    (Number(form.bpjs_kesehatan_employee_idr) || 0) + (Number(form.bpjs_tk_employee_idr) || 0);

  return (
    <div className="flex flex-col gap-5">
      {/* Tab Switcher */}
      <div
        role="tablist"
        aria-label="Submenu Kompensasi & BPJS"
        className="inline-flex w-fit bg-surface-muted p-1 rounded border border-border gap-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'employees'}
          data-testid="admin-comp-tab-employees"
          onClick={() => setActiveTab('employees')}
          className={cn(
            'px-4 py-2 rounded-sm font-label text-label-md transition-colors',
            activeTab === 'employees'
              ? 'bg-surface-card text-on-surface-card shadow-sm'
              : 'text-on-surface-muted hover:text-on-surface',
          )}
        >
          Kompensasi Karyawan
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'import'}
          data-testid="admin-comp-tab-import"
          onClick={() => setActiveTab('import')}
          className={cn(
            'px-4 py-2 rounded-sm font-label text-label-md transition-colors',
            activeTab === 'import'
              ? 'bg-surface-card text-on-surface-card shadow-sm'
              : 'text-on-surface-muted hover:text-on-surface',
          )}
        >
          Import Massal (.xlsx)
        </button>
      </div>

      {activeTab === 'employees' ? (
        <>
          <Card>
            <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Wallet className="w-5 h-5 text-accent shrink-0" aria-hidden="true" />
                <div>
                  <h2 className="font-title text-title-md text-on-surface">
                    Master Kompensasi &amp; Iuran BPJS
                  </h2>
                  <p className="font-body text-body-sm text-outline">
                    Nominal gaji pokok, tunjangan tetap, dan iuran BPJS (IDR bulat) sebagai dasar pembuatan slip gaji.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
                <Select
                  aria-label="Filter status kompensasi"
                  value={compStatusFilter}
                  onChange={(e) => {
                    setCompStatusFilter(e.target.value as 'all' | 'true' | 'false');
                    setPage(1);
                  }}
                  options={[
                    { value: 'all', label: 'Semua Status Gaji' },
                    { value: 'true', label: 'Sudah Diatur' },
                    { value: 'false', label: 'Belum Diatur' },
                  ]}
                  wrapperClassName="w-44"
                />
                <div className="w-full sm:w-64">
                  <Input
                    aria-label="Cari karyawan"
                    placeholder="Cari nama, NIK, atau kode..."
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(1);
                    }}
                    leftIcon={<Search className="w-4 h-4 text-outline" />}
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="overflow-hidden">
            <DataTable
              columns={columns}
              data={rows}
              isLoading={employeesQuery.isLoading}
              isError={employeesQuery.isError}
              errorTitle="Gagal memuat data kompensasi karyawan"
              errorMessage={getErrorMessage(employeesQuery.error, 'Terjadi kesalahan saat mengambil daftar karyawan.')}
              onRetry={() => void employeesQuery.refetch()}
              pagination={pagination}
              onPageChange={setPage}
              getRowId={(r) => r.id}
              emptyTitle="Belum ada karyawan aktif"
              emptyDescription="Tambahkan karyawan aktif pada menu Karyawan & Shift untuk mengatur kompensasi."
            />
          </Card>
        </>
      ) : (
        <div className="flex flex-col gap-4">
          <Card>
            <CardContent className="p-5 flex flex-col gap-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-title text-title-md text-on-surface">
                    Import Kompensasi Massal (.xlsx)
                  </h2>
                  <p className="font-body text-body-sm text-outline mt-0.5">
                    Unggah workbook Excel dengan nama sheet <span className="font-mono">COMPENSATION</span> (maks. 5 MB). Pemetaan karyawan berurutan: NIK → Kode Karyawan → Email.
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  data-testid="admin-comp-download-template-btn"
                  loading={downloadingTemplate}
                  leftIcon={<Download className="w-4 h-4" />}
                  onClick={() => void handleDownloadCompTemplate()}
                >
                  Unduh Template .xlsx
                </Button>
              </div>

              <label className="flex items-center justify-between gap-3 rounded-md border border-dashed border-border bg-surface px-4 py-4 cursor-pointer hover:border-accent transition-colors">
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileSpreadsheet className="w-5 h-5 text-accent shrink-0" aria-hidden="true" />
                  <span className="font-body text-body-sm text-on-surface truncate">
                    {importFile ? importFile.name : 'Pilih file Excel kompensasi (.xlsx)...'}
                  </span>
                </div>
                <input
                  type="file"
                  disabled={importMutation.isPending}
                  accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  data-testid="admin-comp-import-input"
                  onChange={handleImportFileChange}
                  className="sr-only"
                />
                {importFile && (
                  <span className="font-mono text-mono-sm text-outline shrink-0">
                    {Math.round(importFile.size / 1024)} KB
                  </span>
                )}
              </label>

              <div className="flex justify-end">
                <Button
                  variant="primary"
                  data-testid="admin-comp-import-submit-btn"
                  disabled={!importFile}
                  loading={importMutation.isPending}
                  leftIcon={<Upload className="w-4 h-4" />}
                  onClick={() => importFile && setImportConfirmOpen(true)}
                >
                  Unggah &amp; Import
                </Button>
              </div>
            </CardContent>
          </Card>

          {importResult && (
            <Card>
              <CardContent className="p-5 flex flex-col gap-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="rounded border border-border bg-surface p-3">
                    <span className="font-body text-body-sm text-outline">Total Baris Data</span>
                    <p className="font-title text-title-lg text-on-surface tabular-nums">
                      {importResult.total_rows}
                    </p>
                  </div>
                  <div className="rounded border border-success/30 bg-success-bg/40 p-3">
                    <span className="inline-flex items-center gap-1 font-body text-body-sm text-on-success-bg">
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" /> Berhasil Disimpan
                    </span>
                    <p className="font-title text-title-lg text-on-success-bg tabular-nums">
                      {importResult.success_count}
                    </p>
                  </div>
                  <div className="rounded border border-error/30 bg-error-bg/40 p-3">
                    <span className="inline-flex items-center gap-1 font-body text-body-sm text-on-error-bg">
                      <AlertCircle className="w-4 h-4" aria-hidden="true" /> Ditolak
                    </span>
                    <p className="font-title text-title-lg text-on-error-bg tabular-nums">
                      {importResult.failed_count}
                    </p>
                  </div>
                </div>

                {importResult.errors.length > 0 && (
                  <div className="overflow-x-auto border border-border rounded">
                    <table className="w-full text-left border-collapse text-body-sm">
                      <thead>
                        <tr className="bg-surface border-b border-border font-label text-label-sm text-outline">
                          <th className="py-2.5 px-3">Baris Excel</th>
                          <th className="py-2.5 px-3">Identifier</th>
                          <th className="py-2.5 px-3">Keterangan Error</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {importResult.errors.map((err, idx) => (
                          <tr key={`${err.row}-${idx}`}>
                            <td className="py-2 px-3 font-mono tabular-nums">{err.row}</td>
                            <td className="py-2 px-3 font-mono">{err.identifier ?? '—'}</td>
                            <td className="py-2 px-3 text-on-error-bg">{err.message}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* Upsert Compensation Modal */}
      <Modal
        open={Boolean(selectedEmp)}
        onClose={() => !upsertMutation.isPending && setSelectedEmp(null)}
        title={selectedEmp ? `Kompensasi — ${selectedEmp.full_name}` : 'Atur Kompensasi'}
        description={
          existingComp
            ? `Terakhir diperbarui: ${formatDateId(existingComp.updated_at)}`
            : 'Nominal dalam rupiah bulat (nilai 0 diizinkan).'
        }
        size="lg"
        footer={
          <>
            <Button
              variant="secondary"
              disabled={upsertMutation.isPending}
              onClick={() => setSelectedEmp(null)}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="employee-compensation-form"
              variant="primary"
              data-testid="modal-comp-submit-btn"
              loading={upsertMutation.isPending}
              disabled={loadingComp || Boolean(compLoadError)}
            >
              Simpan Kompensasi
            </Button>
          </>
        }
      >
        {loadingComp ? (
          <div className="space-y-3 py-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-11 rounded bg-surface-muted animate-pulse" />
            ))}
          </div>
        ) : compLoadError ? (
          <div className="rounded border border-error/30 bg-error-bg px-4 py-4 flex flex-col gap-3 text-body-sm text-on-error-bg">
            <p className="font-label">Data kompensasi gagal dimuat</p>
            <p>
              {compLoadError} Penyimpanan dikunci sementara agar data gaji eksisting tidak tertimpa angka 0.
            </p>
            <div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => selectedEmp && void openCompensationModal(selectedEmp)}
              >
                Coba Muat Ulang
              </Button>
            </div>
          </div>
        ) : (
          <form
            id="employee-compensation-form"
            noValidate
            onSubmit={handleSaveSubmit}
            className="flex flex-col gap-4"
          >
            {!existingComp && (
              <div className="rounded border border-warning/30 bg-warning-bg/50 px-3 py-2 text-body-sm text-on-warning-bg">
                Kompensasi belum pernah diatur untuk karyawan ini. Isi nominal di bawah lalu simpan.
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Gaji Pokok (IDR)"
                type="number"
                inputMode="numeric"
                step={1}
                min={0}
                required
                value={form.base_salary_idr}
                onChange={(e) => setForm((f) => ({ ...f, base_salary_idr: e.target.value }))}
              />
              <Input
                label="Tunjangan Tetap (IDR)"
                type="number"
                inputMode="numeric"
                step={1}
                min={0}
                required
                value={form.fixed_allowance_idr}
                onChange={(e) => setForm((f) => ({ ...f, fixed_allowance_idr: e.target.value }))}
              />
              <Input
                label="BPJS Kesehatan Karyawan (IDR)"
                type="number"
                inputMode="numeric"
                step={1}
                min={0}
                required
                value={form.bpjs_kesehatan_employee_idr}
                onChange={(e) =>
                  setForm((f) => ({ ...f, bpjs_kesehatan_employee_idr: e.target.value }))
                }
              />
              <Input
                label="BPJS Kesehatan Perusahaan (IDR)"
                type="number"
                inputMode="numeric"
                step={1}
                min={0}
                required
                value={form.bpjs_kesehatan_company_idr}
                onChange={(e) =>
                  setForm((f) => ({ ...f, bpjs_kesehatan_company_idr: e.target.value }))
                }
              />
              <Input
                label="BPJS TK Karyawan (IDR)"
                type="number"
                inputMode="numeric"
                step={1}
                min={0}
                required
                value={form.bpjs_tk_employee_idr}
                onChange={(e) => setForm((f) => ({ ...f, bpjs_tk_employee_idr: e.target.value }))}
              />
              <Input
                label="BPJS TK Perusahaan (IDR)"
                type="number"
                inputMode="numeric"
                step={1}
                min={0}
                required
                value={form.bpjs_tk_company_idr}
                onChange={(e) => setForm((f) => ({ ...f, bpjs_tk_company_idr: e.target.value }))}
              />
            </div>

            <Input
              label="Tanggal Berlaku (Effective From)"
              type="date"
              required
              value={form.effective_from}
              onChange={(e) => setForm((f) => ({ ...f, effective_from: e.target.value }))}
            />

            <div className="rounded bg-surface-muted border border-border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-body-sm">
              <span className="text-on-surface-muted">
                Estimasi Bruto: <strong className="text-on-surface tabular-nums">{formatRupiah(estimatedGross)}</strong>
              </span>
              <span className="text-on-surface-muted">
                Potongan BPJS Karyawan: <strong className="text-error tabular-nums">{formatRupiah(estimatedBpjsEmp)}</strong>
              </span>
            </div>

            {formError && (
              <div className="rounded bg-error-bg border border-error/30 px-3 py-2 text-body-sm text-on-error-bg">
                {formError}
              </div>
            )}
          </form>
        )}
      </Modal>

      {/* Mass Compensation Import Confirmation Modal */}
      <Modal
        open={importConfirmOpen}
        onClose={() => !importMutation.isPending && setImportConfirmOpen(false)}
        preventClose={importMutation.isPending}
        title="Mulai Import Kompensasi Massal?"
        size="sm"
        footer={
          <>
            <Button
              variant="secondary"
              disabled={importMutation.isPending}
              onClick={() => setImportConfirmOpen(false)}
            >
              Batal
            </Button>
            <Button
              variant="primary"
              data-testid="modal-comp-import-confirm-btn"
              loading={importMutation.isPending}
              onClick={() => {
                if (importMutation.isPending || !importFile) return;
                importMutation.mutate(importFile, {
                  onSettled: () => setImportConfirmOpen(false),
                });
              }}
            >
              Ya, Mulai Import
            </Button>
          </>
        }
      >
        <p className="font-body text-body-sm text-on-surface-muted">
          Data gaji pokok, tunjangan, dan BPJS karyawan yang cocok pada berkas{' '}
          <strong>{importFile?.name}</strong> akan diperbarui secara massal. Pastikan nominal pada sheet{' '}
          <span className="font-mono">COMPENSATION</span> sudah diperiksa.
        </p>
      </Modal>
    </div>
  );
}

export default MonthlyDeductionsPage;
