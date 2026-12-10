import { useMemo, useState } from 'react';
import { formatPositionLabel } from '@/features/admin-ops/format';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  DEDUCTION_CALC_TYPES,
  DEDUCTION_CALC_TYPE_LABELS,
  DEDUCTION_CATEGORIES,
  DEDUCTION_CATEGORY_LABELS,
  DeductionRuleCreateSchema,
  type DeductionCalcType,
  type DeductionCategory,
  type DeductionStatus,
} from '@hris/shared';
import { cn } from '@/lib/cn';
import { useAuth } from '@/core/auth/AuthContext';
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
  Textarea,
  useToast,
} from '@/components/ui';
import {
  MONTH_OPTIONS,
  formatDateTimeId,
  formatPeriodLabel,
  formatRupiah,
  getErrorMessage,
  getYearOptions,
} from '@/features/admin-hr/formatters';
import {
  computeFinalDeduction,
  exportDeductionsToPdf,
  exportDeductionsToXlsx,
  parseDeductionBreakdown,
} from '@/features/admin-hr/deductionExporters';
import type {
  DeductionRuleWithRegion,
  FinalizeDeductionsResult,
  GenerateDeductionsResult,
  MonthlyDeductionWithRelations,
} from '@/features/admin-hr/types';

type ActiveTab = 'rekap' | 'rules';

interface RuleFormState {
  region_id: string;
  rule_name: string;
  category: DeductionCategory;
  calc_type: DeductionCalcType;
  amount: string;
  min_threshold: string;
  max_threshold: string;
  is_active: boolean;
}

const DEFAULT_RULE_FORM: RuleFormState = {
  region_id: '',
  rule_name: '',
  category: 'late',
  calc_type: 'fixed_amount',
  amount: '',
  min_threshold: '',
  max_threshold: '',
  is_active: true,
};

export function MonthlyDeductionsPage() {
  const now = new Date();
  const { isSuperAdmin } = useAuth();
  const { regionId, activeRegion, regions } = useRegionFilter();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<ActiveTab>('rekap');
  const [periodMonth, setPeriodMonth] = useState<number>(now.getMonth() + 1);
  const [periodYear, setPeriodYear] = useState<number>(now.getFullYear());
  const [statusFilter, setStatusFilter] = useState<DeductionStatus | ''>('');
  const [page, setPage] = useState<number>(1);
  const pageSize = 25;

  // Inspection drawer
  const [inspectRow, setInspectRow] = useState<MonthlyDeductionWithRelations | null>(null);

  // Manual adjustment modal
  const [adjustRow, setAdjustRow] = useState<MonthlyDeductionWithRelations | null>(null);
  const [adjustAmount, setAdjustAmount] = useState<string>('0');
  const [adjustNote, setAdjustNote] = useState<string>('');
  const [adjustError, setAdjustError] = useState<string | null>(null);

  // Finalize confirmation modal
  const [finalizeOpen, setFinalizeOpen] = useState(false);

  // Export loading state
  const [exportingType, setExportingType] = useState<'xlsx' | 'pdf' | null>(null);

  // Rules tab filters & modals
  const [ruleCategoryFilter, setRuleCategoryFilter] = useState<DeductionCategory | ''>('');
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<DeductionRuleWithRegion | null>(null);
  const [ruleForm, setRuleForm] = useState<RuleFormState>(DEFAULT_RULE_FORM);
  const [ruleFormError, setRuleFormError] = useState<string | null>(null);
  const [deletingRule, setDeletingRule] = useState<DeductionRuleWithRegion | null>(null);

  const yearOptions = useMemo(() => getYearOptions(now.getFullYear()), [now]);
  const regionName = activeRegion?.name ?? 'Semua Wilayah';
  const periodLabel = formatPeriodLabel(periodMonth, periodYear);

  // Fetch monthly deductions
  const monthlyQuery = useQuery({
    queryKey: [
      'deductions',
      'monthly',
      { regionId, periodMonth, periodYear, statusFilter, page, pageSize },
    ],
    queryFn: () =>
      apiClient.getPaginated<MonthlyDeductionWithRelations[]>('/deductions/monthly', {
        query: {
          region_id: regionId ?? undefined,
          period_month: periodMonth,
          period_year: periodYear,
          status: statusFilter || undefined,
          page,
          page_size: pageSize,
        },
      }),
  });

  // Fetch deduction rules
  const rulesQuery = useQuery({
    queryKey: ['deductions', 'rules', { regionId, ruleCategoryFilter }],
    queryFn: () =>
      apiClient.get<DeductionRuleWithRegion[]>('/deductions/rules', {
        query: {
          region_id: regionId ?? undefined,
          category: ruleCategoryFilter || undefined,
        },
      }),
    enabled: activeTab === 'rules',
  });

  const rows = monthlyQuery.data?.data ?? [];
  const pagination = monthlyQuery.data?.meta;

  const periodStatus = useMemo<'empty' | 'draft' | 'finalized'>(() => {
    if (rows.length === 0) return 'empty';
    if (rows.some((r) => r.status === 'finalized')) return 'finalized';
    return 'draft';
  }, [rows]);

  const summary = useMemo(() => {
    const affectedCount = rows.filter((r) => computeFinalDeduction(r) > 0).length;
    const totalAccumulated = rows.reduce((sum, r) => sum + computeFinalDeduction(r), 0);
    return {
      affectedCount,
      totalRows: pagination?.total ?? rows.length,
      totalAccumulated,
    };
  }, [rows, pagination]);

  // Generate draft mutation
  const generateMutation = useMutation({
    mutationFn: () =>
      apiClient.post<GenerateDeductionsResult>(
        '/deductions/generate',
        {
          period_month: periodMonth,
          period_year: periodYear,
          ...(regionId ? { region_id: regionId } : {}),
        },
        { criticalOperation: 'mutation', lockKey: 'deductions:generate' },
      ),
    onSuccess: (res) => {
      toast.success(
        'Draft potongan berhasil dihitung',
        `${res.generated_count} karyawan diproses untuk ${formatPeriodLabel(res.period_month, res.period_year)}.`,
      );
      void queryClient.invalidateQueries({ queryKey: ['deductions', 'monthly'] });
    },
    onError: (err) => {
      toast.error('Gagal generate potongan', getErrorMessage(err));
    },
  });

  // Adjust mutation
  const adjustMutation = useMutation({
    mutationFn: (payload: { id: string; manual_adjustment: number; adjustment_note: string }) =>
      apiClient.patch<MonthlyDeductionWithRelations>(
        `/deductions/monthly/${payload.id}/adjust`,
        {
          manual_adjustment: payload.manual_adjustment,
          adjustment_note: payload.adjustment_note,
        },
        { criticalOperation: 'mutation' },
      ),
    onSuccess: (updated) => {
      toast.success(
        'Penyesuaian manual disimpan',
        `Total potongan ${updated.employee?.full_name ?? ''} diperbarui.`,
      );
      setAdjustRow(null);
      if (inspectRow?.id === updated.id) {
        setInspectRow(updated);
      }
      void queryClient.invalidateQueries({ queryKey: ['deductions', 'monthly'] });
    },
    onError: (err) => {
      toast.error('Gagal menyimpan penyesuaian', getErrorMessage(err));
    },
  });

  // Finalize mutation
  const finalizeMutation = useMutation({
    mutationFn: () =>
      apiClient.post<FinalizeDeductionsResult>(
        '/deductions/finalize',
        {
          period_month: periodMonth,
          period_year: periodYear,
          ...(regionId ? { region_id: regionId } : {}),
        },
        { criticalOperation: 'mutation', lockKey: 'deductions:finalize' },
      ),
    onSuccess: (res) => {
      toast.success(
        'Periode potongan dikunci',
        `${res.finalized_count} data potongan periode ${formatPeriodLabel(res.period_month, res.period_year)} resmi berstatus Finalized.`,
      );
      setFinalizeOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['deductions', 'monthly'] });
    },
    onError: (err) => {
      toast.error('Gagal mengunci periode', getErrorMessage(err));
    },
  });

  // Rule save mutation
  const saveRuleMutation = useMutation({
    mutationFn: async (payload: { id?: string; body: Record<string, unknown> }) => {
      if (payload.id) {
        return apiClient.patch<DeductionRuleWithRegion>(
          `/deductions/rules/${payload.id}`,
          payload.body,
          { criticalOperation: 'mutation' },
        );
      }
      return apiClient.post<DeductionRuleWithRegion>('/deductions/rules', payload.body, {
        criticalOperation: 'mutation',
      });
    },
    onSuccess: () => {
      toast.success(editingRule ? 'Aturan potongan diperbarui' : 'Aturan potongan ditambahkan');
      setRuleModalOpen(false);
      setEditingRule(null);
      void queryClient.invalidateQueries({ queryKey: ['deductions', 'rules'] });
    },
    onError: (err) => {
      toast.error('Gagal menyimpan aturan', getErrorMessage(err));
    },
  });

  // Rule delete mutation
  const deleteRuleMutation = useMutation({
    mutationFn: (id: string) =>
      apiClient.del<{ deleted: boolean; id: string }>(`/deductions/rules/${id}`, {
        criticalOperation: 'mutation',
      }),
    onSuccess: () => {
      toast.success('Aturan potongan dihapus');
      setDeletingRule(null);
      void queryClient.invalidateQueries({ queryKey: ['deductions', 'rules'] });
    },
    onError: (err) => {
      toast.error('Gagal menghapus aturan', getErrorMessage(err));
    },
  });

  const openAdjustModal = (row: MonthlyDeductionWithRelations) => {
    setAdjustRow(row);
    setAdjustAmount(String(row.manual_adjustment ?? 0));
    setAdjustNote(row.adjustment_note ?? '');
    setAdjustError(null);
  };

  const handleAdjustSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustRow) return;

    const numAmount = Number(adjustAmount);
    if (!Number.isFinite(numAmount) || numAmount < -99_999_999 || numAmount > 99_999_999) {
      setAdjustError('Nominal penyesuaian tidak valid.');
      return;
    }
    const trimmedNote = adjustNote.trim();
    if (trimmedNote.length < 5) {
      setAdjustError('Catatan penyesuaian wajib diisi minimal 5 karakter.');
      return;
    }

    setAdjustError(null);
    adjustMutation.mutate({
      id: adjustRow.id,
      manual_adjustment: numAmount,
      adjustment_note: trimmedNote,
    });
  };

  const fetchAllMonthlyRowsForExport = async (): Promise<MonthlyDeductionWithRelations[]> => {
    const first = await apiClient.getPaginated<MonthlyDeductionWithRelations[]>('/deductions/monthly', {
      query: {
        region_id: regionId ?? undefined,
        period_month: periodMonth,
        period_year: periodYear,
        status: statusFilter || undefined,
        page: 1,
        page_size: 200,
      },
    });
    const collected = [...first.data];
    const totalPages = first.meta?.total_pages ?? 1;
    for (let p = 2; p <= totalPages; p += 1) {
      const next = await apiClient.getPaginated<MonthlyDeductionWithRelations[]>('/deductions/monthly', {
        query: {
          region_id: regionId ?? undefined,
          period_month: periodMonth,
          period_year: periodYear,
          status: statusFilter || undefined,
          page: p,
          page_size: 200,
        },
      });
      collected.push(...next.data);
    }
    return collected;
  };

  const handleExport = async (type: 'xlsx' | 'pdf') => {
    setExportingType(type);
    try {
      const allRows = await fetchAllMonthlyRowsForExport();
      if (allRows.length === 0) {
        toast.warning('Tidak ada data untuk diekspor', 'Silakan generate draft potongan terlebih dahulu.');
        return;
      }
      if (type === 'xlsx') {
        await exportDeductionsToXlsx(allRows, {
          periodMonth,
          periodYear,
          regionName,
        });
        toast.success('File Excel berhasil diunduh');
      } else {
        exportDeductionsToPdf(allRows, {
          periodMonth,
          periodYear,
          regionName,
        });
        toast.success('File PDF berhasil diunduh');
      }
    } catch (err) {
      toast.error('Gagal mengekspor data', getErrorMessage(err));
    } finally {
      setExportingType(null);
    }
  };

  const openCreateRuleModal = () => {
    setEditingRule(null);
    setRuleForm({
      ...DEFAULT_RULE_FORM,
      region_id: regionId ?? '',
    });
    setRuleFormError(null);
    setRuleModalOpen(true);
  };

  const openEditRuleModal = (rule: DeductionRuleWithRegion) => {
    setEditingRule(rule);
    setRuleForm({
      region_id: rule.region_id ?? '',
      rule_name: rule.rule_name,
      category: rule.category,
      calc_type: rule.calc_type,
      amount: String(rule.amount),
      min_threshold: rule.min_threshold != null ? String(rule.min_threshold) : '',
      max_threshold: rule.max_threshold != null ? String(rule.max_threshold) : '',
      is_active: rule.is_active,
    });
    setRuleFormError(null);
    setRuleModalOpen(true);
  };

  const handleSaveRule = (e: React.FormEvent) => {
    e.preventDefault();
    const candidate = {
      region_id: ruleForm.region_id ? ruleForm.region_id : null,
      rule_name: ruleForm.rule_name,
      category: ruleForm.category,
      calc_type: ruleForm.calc_type,
      amount: Number(ruleForm.amount),
      min_threshold: ruleForm.min_threshold.trim() === '' ? null : Number(ruleForm.min_threshold),
      max_threshold: ruleForm.max_threshold.trim() === '' ? null : Number(ruleForm.max_threshold),
      is_active: ruleForm.is_active,
    };

    const parsed = DeductionRuleCreateSchema.safeParse(candidate);
    if (!parsed.success) {
      setRuleFormError(parsed.error.issues[0]?.message ?? 'Periksa kembali isian aturan potongan.');
      return;
    }

    setRuleFormError(null);
    saveRuleMutation.mutate({
      id: editingRule?.id,
      body: parsed.data,
    });
  };

  const monthlyColumns = useMemo<ColumnDef<MonthlyDeductionWithRelations, unknown>[]>(
    () => [
      {
        id: 'employee',
        header: 'NIK & Nama',
        accessorFn: (row) => row.employee?.full_name ?? '',
        cell: ({ row }) => {
          const emp = row.original.employee;
          return (
            <div className="flex flex-col">
              <span className="font-label text-label-md text-on-surface-card">
                {emp?.full_name ?? '—'}
              </span>
              <span className="font-mono text-mono-sm text-outline tabular-nums">
                {emp?.employee_code ?? row.original.employee_id.slice(0, 8)}
              </span>
            </div>
          );
        },
      },
      {
        id: 'region',
        header: 'Wilayah & Jabatan',
        accessorFn: (row) => row.region?.name ?? '',
        cell: ({ row }) => (
          <div className="flex flex-col">
            <span className="font-body text-body-sm text-on-surface-card">
              {row.original.region?.name ?? '—'}
            </span>
            {formatPositionLabel(row.original.employee?.position, '') && (
              <span className="font-body text-body-sm text-outline">
                {formatPositionLabel(row.original.employee?.position, '')}
              </span>
            )}
          </div>
        ),
      },
      {
        id: 'total_alpha',
        header: () => <div className="text-right">Alpha</div>,
        accessorKey: 'total_alpha',
        cell: ({ row }) => (
          <div
            className={cn(
              'text-right font-body text-body-md tabular-nums',
              row.original.total_alpha > 0 ? 'text-on-error-bg font-semibold' : 'text-on-surface-card',
            )}
          >
            {row.original.total_alpha}
          </div>
        ),
      },
      {
        id: 'total_late_minutes',
        header: () => <div className="text-right">Telat (m)</div>,
        accessorKey: 'total_late_minutes',
        cell: ({ row }) => (
          <div
            className={cn(
              'text-right font-body text-body-md tabular-nums',
              row.original.total_late_minutes > 0 ? 'text-on-warning-bg font-medium' : 'text-on-surface-card',
            )}
          >
            {row.original.total_late_minutes}
          </div>
        ),
      },
      {
        id: 'total_deduction_amount',
        header: () => <div className="text-right">Potongan Sistem</div>,
        accessorKey: 'total_deduction_amount',
        cell: ({ row }) => (
          <div className="text-right font-body text-body-md text-on-surface-card tabular-nums">
            {formatRupiah(row.original.total_deduction_amount)}
          </div>
        ),
      },
      {
        id: 'manual_adjustment',
        header: () => <div className="text-right">Penyesuaian</div>,
        accessorKey: 'manual_adjustment',
        cell: ({ row }) => {
          const adj = Number(row.original.manual_adjustment ?? 0);
          const locked = row.original.status === 'finalized';
          return (
            <div className="flex justify-end">
              <button
                type="button"
                disabled={locked}
                onClick={() => openAdjustModal(row.original)}
                title={
                  locked
                    ? 'Periode sudah dikunci (finalized)'
                    : row.original.adjustment_note || 'Ubah penyesuaian manual'
                }
                className={cn(
                  'inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-border bg-surface font-body text-body-sm tabular-nums transition-colors',
                  adj < 0
                    ? 'text-on-success-bg'
                    : adj > 0
                      ? 'text-on-error-bg'
                      : 'text-on-surface-muted',
                  locked
                    ? 'opacity-70 cursor-not-allowed'
                    : 'hover:border-accent hover:bg-accent-bg/30',
                )}
              >
                <span>{formatRupiah(adj, { signed: true })}</span>
                {!locked && <Pencil className="w-3.5 h-3.5" aria-hidden="true" />}
              </button>
            </div>
          );
        },
      },
      {
        id: 'final_amount',
        header: () => <div className="text-right">Total Potongan</div>,
        accessorFn: (row) => computeFinalDeduction(row),
        cell: ({ row }) => (
          <div className="text-right font-title text-title-md text-on-surface-card tabular-nums">
            {formatRupiah(computeFinalDeduction(row.original))}
          </div>
        ),
      },
      {
        id: 'status',
        header: 'Status',
        accessorKey: 'status',
        cell: ({ row }) =>
          row.original.status === 'finalized' ? (
            <Badge variant="success" dot>
              Finalized
            </Badge>
          ) : (
            <Badge variant="warning" dot>
              Draft
            </Badge>
          ),
      },
      {
        id: 'actions',
        header: () => <div className="text-right">Aksi</div>,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="text-right">
            <button
              type="button"
              onClick={() => setInspectRow(row.original)}
              className="font-label text-label-md text-accent hover:underline"
            >
              Detail Rincian
            </button>
          </div>
        ),
      },
    ],
    [],
  );

  const ruleColumns = useMemo<ColumnDef<DeductionRuleWithRegion, unknown>[]>(
    () => [
      {
        id: 'rule_name',
        header: 'Nama Aturan',
        accessorKey: 'rule_name',
        cell: ({ row }) => (
          <span className="font-label text-label-md text-on-surface-card">
            {row.original.rule_name}
          </span>
        ),
      },
      {
        id: 'scope',
        header: 'Cakupan Wilayah',
        accessorFn: (row) => row.region?.name ?? 'Global',
        cell: ({ row }) =>
          row.original.region_id ? (
            <Badge variant="accent">{row.original.region?.name ?? 'Wilayah'}</Badge>
          ) : (
            <Badge variant="dark">Global (Semua Wilayah)</Badge>
          ),
      },
      {
        id: 'category',
        header: 'Kategori',
        accessorKey: 'category',
        cell: ({ row }) => (
          <Badge variant="default">
            {DEDUCTION_CATEGORY_LABELS[row.original.category]}
          </Badge>
        ),
      },
      {
        id: 'calc_type',
        header: 'Metode Hitung',
        accessorKey: 'calc_type',
        cell: ({ row }) => (
          <span className="font-body text-body-sm text-on-surface-muted">
            {DEDUCTION_CALC_TYPE_LABELS[row.original.calc_type]}
          </span>
        ),
      },
      {
        id: 'amount',
        header: () => <div className="text-right">Tarif</div>,
        accessorKey: 'amount',
        cell: ({ row }) => (
          <div className="text-right font-label text-label-md text-on-surface-card tabular-nums">
            {row.original.calc_type === 'percentage_daily'
              ? `${row.original.amount}% / hari`
              : formatRupiah(row.original.amount)}
          </div>
        ),
      },
      {
        id: 'threshold',
        header: 'Ambang Menit',
        enableSorting: false,
        cell: ({ row }) => {
          const { min_threshold, max_threshold } = row.original;
          if (min_threshold == null && max_threshold == null) {
            return <span className="font-body text-body-sm text-outline">—</span>;
          }
          return (
            <span className="font-mono text-mono-sm text-on-surface tabular-nums">
              {min_threshold ?? 0} – {max_threshold ?? '∞'} mnt
            </span>
          );
        },
      },
      {
        id: 'is_active',
        header: 'Status',
        accessorKey: 'is_active',
        cell: ({ row }) =>
          row.original.is_active ? (
            <Badge variant="success" dot>
              Aktif
            </Badge>
          ) : (
            <Badge variant="muted" dot>
              Nonaktif
            </Badge>
          ),
      },
      ...(isSuperAdmin
        ? [
            {
              id: 'actions',
              header: () => <div className="text-right">Aksi</div>,
              enableSorting: false,
              cell: ({ row }: { row: { original: DeductionRuleWithRegion } }) => (
                <div className="flex items-center justify-end gap-1.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => openEditRuleModal(row.original)}
                    leftIcon={<Pencil className="w-3.5 h-3.5" />}
                  >
                    Ubah
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setDeletingRule(row.original)}
                    className="text-on-error-bg hover:bg-error-bg"
                    leftIcon={<Trash2 className="w-3.5 h-3.5" />}
                  >
                    Hapus
                  </Button>
                </div>
              ),
            } satisfies ColumnDef<DeductionRuleWithRegion, unknown>,
          ]
        : []),
    ],
    [isSuperAdmin],
  );

  const inspectedBreakdown = inspectRow ? parseDeductionBreakdown(inspectRow.breakdown_json) : null;

  return (
    <div className="flex flex-col gap-5">
      {/* Top Control Bar matching Stitch D3 */}
      <Card>
        <CardContent className="p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div
              role="tablist"
              aria-label="Tab Pemotongan Bulanan"
              className="inline-flex bg-surface-muted p-1 rounded border border-border gap-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'rekap'}
                onClick={() => setActiveTab('rekap')}
                className={cn(
                  'px-3 py-1.5 rounded-sm font-label text-label-md transition-colors',
                  activeTab === 'rekap'
                    ? 'bg-surface-card text-on-surface-card shadow-sm'
                    : 'text-on-surface-muted hover:text-on-surface',
                )}
              >
                Rekap Potongan Bulanan
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'rules'}
                onClick={() => setActiveTab('rules')}
                className={cn(
                  'px-3 py-1.5 rounded-sm font-label text-label-md transition-colors',
                  activeTab === 'rules'
                    ? 'bg-surface-card text-on-surface-card shadow-sm'
                    : 'text-on-surface-muted hover:text-on-surface',
                )}
              >
                Aturan Potongan
              </button>
            </div>

            {activeTab === 'rekap' && (
              <>
                {periodStatus === 'finalized' && (
                  <Badge variant="success" size="md" dot>
                    FINALIZED — Periode Terkunci
                  </Badge>
                )}
                {periodStatus === 'draft' && (
                  <Badge variant="warning" size="md" dot>
                    DRAFT — Belum Dikunci
                  </Badge>
                )}
                {periodStatus === 'empty' && (
                  <Badge variant="muted" size="md">
                    Belum Ada Draft — {periodLabel}
                  </Badge>
                )}
              </>
            )}
          </div>

          {activeTab === 'rekap' ? (
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-outline hidden sm:block" aria-hidden="true" />
                <Select
                  aria-label="Pilih bulan"
                  value={String(periodMonth)}
                  onChange={(e) => {
                    setPeriodMonth(Number(e.target.value));
                    setPage(1);
                  }}
                  options={MONTH_OPTIONS}
                  wrapperClassName="w-36"
                />
                <Select
                  aria-label="Pilih tahun"
                  value={String(periodYear)}
                  onChange={(e) => {
                    setPeriodYear(Number(e.target.value));
                    setPage(1);
                  }}
                  options={yearOptions}
                  wrapperClassName="w-24"
                />
                <Select
                  aria-label="Filter status potongan"
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value as DeductionStatus | '');
                    setPage(1);
                  }}
                  options={[
                    { value: '', label: 'Semua Status' },
                    { value: 'draft', label: 'Draft' },
                    { value: 'finalized', label: 'Finalized' },
                  ]}
                  wrapperClassName="w-36"
                />
              </div>

              <Button
                variant="secondary"
                loading={generateMutation.isPending}
                disabled={periodStatus === 'finalized'}
                onClick={() => generateMutation.mutate()}
                leftIcon={<RefreshCw className="w-4 h-4 text-outline" />}
              >
                {rows.length > 0 ? 'Hitung Ulang' : 'Generate Draft'}
              </Button>

              {isSuperAdmin && (
                <Button
                  variant="primary"
                  disabled={periodStatus !== 'draft'}
                  onClick={() => setFinalizeOpen(true)}
                  leftIcon={<Lock className="w-4 h-4" />}
                >
                  Kunci Periode (Finalized)
                </Button>
              )}

              <Button
                variant="dark"
                loading={exportingType === 'xlsx'}
                disabled={rows.length === 0 || exportingType !== null}
                onClick={() => void handleExport('xlsx')}
                leftIcon={<FileSpreadsheet className="w-4 h-4" />}
              >
                Export Excel
              </Button>

              <Button
                variant="secondary"
                loading={exportingType === 'pdf'}
                disabled={rows.length === 0 || exportingType !== null}
                onClick={() => void handleExport('pdf')}
                leftIcon={<Download className="w-4 h-4" />}
              >
                Export PDF
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2.5">
              <Select
                aria-label="Filter kategori aturan"
                value={ruleCategoryFilter}
                onChange={(e) => setRuleCategoryFilter(e.target.value as DeductionCategory | '')}
                options={[
                  { value: '', label: 'Semua Kategori' },
                  ...DEDUCTION_CATEGORIES.map((cat) => ({
                    value: cat,
                    label: DEDUCTION_CATEGORY_LABELS[cat],
                  })),
                ]}
                wrapperClassName="w-48"
              />
              {isSuperAdmin && (
                <Button
                  variant="primary"
                  onClick={openCreateRuleModal}
                  leftIcon={<Plus className="w-4 h-4" />}
                >
                  Tambah Aturan
                </Button>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {activeTab === 'rekap' ? (
        <>
          {/* Summary Strip (Stitch D3 2-card grid) */}
          <section aria-label="Ringkasan Pemotongan" className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <article className="bg-surface-card border border-border rounded-md p-5 shadow-sm flex items-center justify-between gap-4">
              <div className="flex flex-col gap-1">
                <span className="font-body text-body-sm text-outline">
                  Total Karyawan Terpotong ({periodLabel})
                </span>
                <div className="flex items-baseline gap-2">
                  <span className="font-headline text-headline-lg text-on-surface-card tabular-nums">
                    {summary.affectedCount}
                  </span>
                  <span className="font-body text-body-md text-outline">
                    dari {summary.totalRows} karyawan ({regionName})
                  </span>
                </div>
              </div>
              <div className="w-11 h-11 rounded-md bg-warning-bg text-on-warning-bg flex items-center justify-center shrink-0">
                <Users className="w-5 h-5" aria-hidden="true" />
              </div>
            </article>

            <article className="bg-surface-card border border-border rounded-md p-5 shadow-sm flex items-center justify-between gap-4">
              <div className="flex flex-col gap-1">
                <span className="font-body text-body-sm text-outline">
                  Total Akumulasi Potongan (Halaman Ini)
                </span>
                <span className="font-headline text-headline-lg text-on-error-bg tabular-nums">
                  {formatRupiah(summary.totalAccumulated)}
                </span>
              </div>
              <div className="w-11 h-11 rounded-md bg-error-bg text-on-error-bg flex items-center justify-center shrink-0">
                <Wallet className="w-5 h-5" aria-hidden="true" />
              </div>
            </article>
          </section>

          {/* Main Monthly Deductions Table */}
          <Card className="overflow-hidden">
            <DataTable
              columns={monthlyColumns}
              data={rows}
              isLoading={monthlyQuery.isLoading}
              pagination={pagination}
              onPageChange={setPage}
              getRowId={(r) => r.id}
              emptyTitle={`Belum ada data potongan untuk ${periodLabel}`}
              emptyDescription={`Klik "Generate Draft" untuk menghitung potongan otomatis dari data absensi wilayah ${regionName}.`}
              emptyAction={
                <Button
                  variant="primary"
                  loading={generateMutation.isPending}
                  onClick={() => generateMutation.mutate()}
                  leftIcon={<RefreshCw className="w-4 h-4" />}
                >
                  Generate Draft Sekarang
                </Button>
              }
            />
          </Card>
        </>
      ) : (
        <div className="flex flex-col gap-4">
          {!isSuperAdmin && (
            <div className="px-4 py-3 rounded-md border border-accent/20 bg-accent-bg/60 text-on-accent-bg flex items-center gap-2.5 font-body text-body-sm">
              <SlidersHorizontal className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                Anda melihat daftar aturan global dan override wilayah Anda dalam mode baca-saja. Perubahan aturan hanya dapat dilakukan oleh Super Admin.
              </span>
            </div>
          )}

          <Card className="overflow-hidden">
            <DataTable
              columns={ruleColumns}
              data={rulesQuery.data ?? []}
              isLoading={rulesQuery.isLoading}
              getRowId={(r) => r.id}
              emptyTitle="Belum ada aturan potongan"
              emptyDescription="Tambahkan aturan potongan untuk Alpha, Terlambat bertingkat, Pulang Cepat, Tidak Absen Pulang, atau Izin Tidak Dibayar."
              emptyAction={
                isSuperAdmin ? (
                  <Button
                    variant="primary"
                    onClick={openCreateRuleModal}
                    leftIcon={<Plus className="w-4 h-4" />}
                  >
                    Tambah Aturan Pertama
                  </Button>
                ) : undefined
              }
            />
          </Card>
        </div>
      )}

      {/* Breakdown Inspection Drawer */}
      {inspectRow &&
        createPortal(
          <div className="fixed inset-0 z-50 flex justify-end bg-primary/40 backdrop-blur-[1px]">
            <div className="fixed inset-0" onClick={() => setInspectRow(null)} aria-hidden="true" />
            <aside
              role="dialog"
              aria-modal="true"
              aria-label="Detail Rincian Potongan"
              className="relative z-10 w-full max-w-lg bg-surface-card border-l border-border shadow-2xl h-full flex flex-col"
            >
              <header className="px-5 py-4 border-b border-border flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="font-title text-title-lg text-on-surface-card">
                      Rincian Potongan Bulanan
                    </h2>
                    <Badge variant={inspectRow.status === 'finalized' ? 'success' : 'warning'} dot>
                      {inspectRow.status === 'finalized' ? 'Finalized' : 'Draft'}
                    </Badge>
                  </div>
                  <p className="font-body text-body-sm text-outline mt-0.5">
                    {inspectRow.employee?.full_name ?? '—'} ({inspectRow.employee?.employee_code ?? '—'}) •{' '}
                    {formatPeriodLabel(inspectRow.period_month, inspectRow.period_year)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectRow(null)}
                  aria-label="Tutup panel rincian"
                  className="p-1.5 rounded text-outline hover:text-on-surface hover:bg-surface-muted"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </header>

              <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-5">
                {/* Summary metrics */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3 rounded-md bg-surface-muted border border-border">
                    <p className="font-label text-label-sm text-outline">Basis Hari Kerja</p>
                    <p className="font-title text-title-md text-on-surface-card tabular-nums mt-0.5">
                      {inspectRow.working_days_basis} hari
                    </p>
                  </div>
                  <div className="p-3 rounded-md bg-surface-muted border border-border">
                    <p className="font-label text-label-sm text-outline">Tarif Gaji Harian</p>
                    <p className="font-title text-title-md text-on-surface-card tabular-nums mt-0.5">
                      {inspectedBreakdown ? formatRupiah(inspectedBreakdown.daily_rate) : '—'}
                    </p>
                  </div>
                </div>

                {/* Attendance counters */}
                <div>
                  <h3 className="font-label text-label-md text-on-surface-muted mb-2">
                    Rekap Pelanggaran Kehadiran
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {[
                      { label: 'Alpha', val: `${inspectRow.total_alpha} hari` },
                      { label: 'Terlambat', val: `${inspectRow.total_late_minutes} mnt` },
                      { label: 'Pulang Cepat', val: `${inspectRow.total_early_leave_minutes} mnt` },
                      { label: 'Tdk Absen Pulang', val: `${inspectRow.total_no_clock_out} kali` },
                      { label: 'Izin Tdk Dibayar', val: `${inspectRow.total_unpaid_leave} hari` },
                    ].map((stat) => (
                      <div
                        key={stat.label}
                        className="px-3 py-2 rounded border border-border bg-surface flex flex-col"
                      >
                        <span className="font-body text-body-sm text-outline">{stat.label}</span>
                        <span className="font-label text-label-md text-on-surface tabular-nums">
                          {stat.val}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Breakdown JSON items */}
                <div>
                  <h3 className="font-label text-label-md text-on-surface-muted mb-2">
                    Rincian Perhitungan Sistem (`breakdown_json`)
                  </h3>
                  {inspectedBreakdown && inspectedBreakdown.items.length > 0 ? (
                    <div className="border border-border rounded-md overflow-hidden divide-y divide-border">
                      {inspectedBreakdown.items.map((item, idx) => (
                        <div key={`${item.rule_id ?? idx}-${item.category}`} className="p-3 flex items-start justify-between gap-3">
                          <div className="flex flex-col gap-0.5 min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <Badge variant="default">
                                {DEDUCTION_CATEGORY_LABELS[item.category]}
                              </Badge>
                              <span className="font-label text-label-md text-on-surface-card truncate">
                                {item.rule_name}
                              </span>
                            </div>
                            <span className="font-body text-body-sm text-outline">
                              {DEDUCTION_CALC_TYPE_LABELS[item.calc_type]} • {item.occurrences} kejadian
                              {item.minutes > 0 ? ` (${item.minutes} menit)` : ''}
                            </span>
                          </div>
                          <span className="font-label text-label-md text-on-error-bg tabular-nums shrink-0">
                            {formatRupiah(item.amount)}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-4 rounded-md border border-border bg-surface text-center font-body text-body-sm text-outline">
                      Tidak ada komponen potongan sistem pada periode ini.
                    </div>
                  )}
                  {inspectedBreakdown?.generated_at && (
                    <p className="font-mono text-mono-sm text-outline mt-2">
                      Dihitung pada: {formatDateTimeId(inspectedBreakdown.generated_at)}
                    </p>
                  )}
                </div>

                {/* Adjustment & Total */}
                <div className="p-4 rounded-md border border-border bg-surface-muted/60 flex flex-col gap-2">
                  <div className="flex items-center justify-between text-body-sm">
                    <span className="text-outline">Potongan Sistem</span>
                    <span className="font-label text-on-surface tabular-nums">
                      {formatRupiah(inspectRow.total_deduction_amount)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-body-sm">
                    <span className="text-outline">Penyesuaian Manual</span>
                    <span className="font-label text-on-surface tabular-nums">
                      {formatRupiah(inspectRow.manual_adjustment, { signed: true })}
                    </span>
                  </div>
                  {inspectRow.adjustment_note && (
                    <p className="font-body text-body-sm text-on-surface-muted bg-surface-card p-2.5 rounded border border-border">
                      Catatan: {inspectRow.adjustment_note}
                    </p>
                  )}
                  <div className="pt-2 border-t border-border flex items-center justify-between">
                    <span className="font-title text-title-md text-on-surface">Total Potongan Final</span>
                    <span className="font-headline text-headline-lg text-on-error-bg tabular-nums">
                      {formatRupiah(computeFinalDeduction(inspectRow))}
                    </span>
                  </div>
                </div>
              </div>

              <footer className="px-5 py-3.5 border-t border-border bg-surface/50 flex items-center justify-end gap-2.5">
                {inspectRow.status !== 'finalized' && (
                  <Button
                    variant="outline"
                    onClick={() => openAdjustModal(inspectRow)}
                    leftIcon={<Pencil className="w-4 h-4" />}
                  >
                    Sesuaikan Nominal
                  </Button>
                )}
                <Button variant="secondary" onClick={() => setInspectRow(null)}>
                  Tutup
                </Button>
              </footer>
            </aside>
          </div>,
          document.body,
        )}

      {/* Manual Adjustment Modal */}
      <Modal
        open={Boolean(adjustRow)}
        onClose={() => setAdjustRow(null)}
        title="Penyesuaian Potongan Manual"
        description={
          adjustRow
            ? `${adjustRow.employee?.full_name ?? ''} (${adjustRow.employee?.employee_code ?? ''}) • ${formatPeriodLabel(adjustRow.period_month, adjustRow.period_year)}`
            : undefined
        }
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAdjustRow(null)}>
              Batal
            </Button>
            <Button
              type="submit"
              form="adjust-deduction-form"
              loading={adjustMutation.isPending}
            >
              Simpan Penyesuaian
            </Button>
          </>
        }
      >
        {adjustRow && (
          <form id="adjust-deduction-form" onSubmit={handleAdjustSubmit} className="flex flex-col gap-4">
            <div className="p-3 rounded-md bg-surface-muted border border-border flex items-center justify-between">
              <span className="font-body text-body-sm text-outline">Potongan Sistem Saat Ini</span>
              <span className="font-title text-title-md text-on-surface tabular-nums">
                {formatRupiah(adjustRow.total_deduction_amount)}
              </span>
            </div>

            <Input
              type="number"
              label="Nominal Penyesuaian (Rp)"
              value={adjustAmount}
              onChange={(e) => setAdjustAmount(e.target.value)}
              hint="Gunakan nilai negatif (misal -50000) untuk mengurangi potongan, atau positif untuk menambah."
              required
            />

            <Textarea
              label="Catatan Penyesuaian (Wajib min. 5 karakter)"
              value={adjustNote}
              onChange={(e) => setAdjustNote(e.target.value)}
              placeholder="Contoh: Koreksi surat dokter menyusul / dispensasi kendala sistem..."
              rows={3}
              required
              error={adjustError ?? undefined}
            />

            <div className="p-3 rounded-md bg-accent-bg/50 border border-accent/20 flex items-center justify-between">
              <span className="font-label text-label-md text-on-accent-bg">
                Estimasi Total Setelah Penyesuaian
              </span>
              <span className="font-title text-title-md text-on-accent-bg tabular-nums">
                {formatRupiah(
                  Math.max(
                    0,
                    Number(adjustRow.total_deduction_amount ?? 0) +
                      (Number.isFinite(Number(adjustAmount)) ? Number(adjustAmount) : 0),
                  ),
                )}
              </span>
            </div>
          </form>
        )}
      </Modal>

      {/* Finalize Period Confirmation Modal */}
      <Modal
        open={finalizeOpen}
        onClose={() => setFinalizeOpen(false)}
        title="Kunci Periode Potongan (Finalize)"
        description={`Konfirmasi penguncian periode ${periodLabel} (${regionName}).`}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setFinalizeOpen(false)}>
              Batal
            </Button>
            <Button
              variant="primary"
              loading={finalizeMutation.isPending}
              onClick={() => finalizeMutation.mutate()}
              leftIcon={<Lock className="w-4 h-4" />}
            >
              Ya, Kunci Periode Sekarang
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="p-3.5 rounded-md bg-warning-bg border border-warning/30 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-on-warning-bg shrink-0 mt-0.5" aria-hidden="true" />
            <div className="flex flex-col gap-1 font-body text-body-sm text-on-warning-bg">
              <p className="font-label text-label-md">Tindakan ini bersifat permanen (tidak dapat dibuka kembali).</p>
              <p>
                Setelah dikunci, draft potongan tidak dapat dihitung ulang atau disesuaikan lagi, dan slip gaji periode ini akan tersedia untuk karyawan terkait.
              </p>
            </div>
          </div>
          <div className="p-3 rounded-md border border-border bg-surface flex flex-col gap-1.5 text-body-sm">
            <div className="flex justify-between">
              <span className="text-outline">Periode</span>
              <span className="font-label text-on-surface">{periodLabel}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-outline">Cakupan Wilayah</span>
              <span className="font-label text-on-surface">{regionName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-outline">Total Akumulasi (Halaman Ini)</span>
              <span className="font-label text-on-error-bg tabular-nums">
                {formatRupiah(summary.totalAccumulated)}
              </span>
            </div>
          </div>
        </div>
      </Modal>

      {/* Create / Edit Rule Modal */}
      <Modal
        open={ruleModalOpen}
        onClose={() => {
          setRuleModalOpen(false);
          setEditingRule(null);
        }}
        title={editingRule ? 'Ubah Aturan Potongan' : 'Tambah Aturan Potongan'}
        description="Aturan wilayah akan menimpa (override) aturan global untuk kategori yang sama."
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setRuleModalOpen(false);
                setEditingRule(null);
              }}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="deduction-rule-form"
              loading={saveRuleMutation.isPending}
              leftIcon={<CheckCircle2 className="w-4 h-4" />}
            >
              {editingRule ? 'Simpan Perubahan' : 'Buat Aturan'}
            </Button>
          </>
        }
      >
        <form id="deduction-rule-form" onSubmit={handleSaveRule} className="flex flex-col gap-4">
          {ruleFormError && (
            <div className="px-3 py-2 rounded bg-error-bg border border-error/30 font-body text-body-sm text-on-error-bg">
              {ruleFormError}
            </div>
          )}

          <Select
            label="Cakupan Wilayah"
            value={ruleForm.region_id}
            onChange={(e) => setRuleForm((p) => ({ ...p, region_id: e.target.value }))}
            options={[
              { value: '', label: 'Global (Berlaku Semua Wilayah)' },
              ...regions.map((r) => ({ value: r.id, label: `${r.name} (${r.code})` })),
            ]}
          />

          <Input
            label="Nama Aturan"
            value={ruleForm.rule_name}
            onChange={(e) => setRuleForm((p) => ({ ...p, rule_name: e.target.value }))}
            placeholder="Contoh: Terlambat Ringan (1-15 menit)"
            required
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Kategori"
              value={ruleForm.category}
              onChange={(e) =>
                setRuleForm((p) => ({ ...p, category: e.target.value as DeductionCategory }))
              }
              options={DEDUCTION_CATEGORIES.map((c) => ({
                value: c,
                label: DEDUCTION_CATEGORY_LABELS[c],
              }))}
            />
            <Select
              label="Metode Hitung"
              value={ruleForm.calc_type}
              onChange={(e) =>
                setRuleForm((p) => ({ ...p, calc_type: e.target.value as DeductionCalcType }))
              }
              options={DEDUCTION_CALC_TYPES.map((t) => ({
                value: t,
                label: DEDUCTION_CALC_TYPE_LABELS[t],
              }))}
            />
          </div>

          <Input
            type="number"
            min="0"
            step="any"
            label={
              ruleForm.calc_type === 'percentage_daily'
                ? 'Persentase Gaji Harian (%)'
                : ruleForm.calc_type === 'per_minute'
                  ? 'Tarif Per Menit (Rp)'
                  : 'Nominal Tetap Per Kejadian (Rp)'
            }
            value={ruleForm.amount}
            onChange={(e) => setRuleForm((p) => ({ ...p, amount: e.target.value }))}
            placeholder={ruleForm.calc_type === 'percentage_daily' ? 'Contoh: 100' : 'Contoh: 25000'}
            required
          />

          {(ruleForm.category === 'late' || ruleForm.category === 'early_leave') && (
            <div className="grid grid-cols-2 gap-3">
              <Input
                type="number"
                min="0"
                label="Batas Bawah (Menit)"
                value={ruleForm.min_threshold}
                onChange={(e) => setRuleForm((p) => ({ ...p, min_threshold: e.target.value }))}
                placeholder="Contoh: 1"
                hint="Kosongkan jika tidak dibatasi"
              />
              <Input
                type="number"
                min="0"
                label="Batas Atas (Menit)"
                value={ruleForm.max_threshold}
                onChange={(e) => setRuleForm((p) => ({ ...p, max_threshold: e.target.value }))}
                placeholder="Contoh: 15"
                hint="Kosongkan untuk tak terbatas"
              />
            </div>
          )}

          <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={ruleForm.is_active}
              onChange={(e) => setRuleForm((p) => ({ ...p, is_active: e.target.checked }))}
              className="rounded border-border text-accent focus:ring-accent"
            />
            <span className="font-label text-label-md text-on-surface">
              Aturan Aktif Digunakan saat Generate
            </span>
          </label>
        </form>
      </Modal>

      {/* Delete Rule Confirmation Modal */}
      <Modal
        open={Boolean(deletingRule)}
        onClose={() => setDeletingRule(null)}
        title="Hapus Aturan Potongan"
        description={`Yakin ingin menghapus aturan "${deletingRule?.rule_name ?? ''}"?`}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeletingRule(null)}>
              Batal
            </Button>
            <Button
              variant="danger"
              loading={deleteRuleMutation.isPending}
              onClick={() => deletingRule && deleteRuleMutation.mutate(deletingRule.id)}
              leftIcon={<Trash2 className="w-4 h-4" />}
            >
              Hapus
            </Button>
          </>
        }
      >
        <p className="font-body text-body-sm text-on-surface-muted">
          Penghapusan aturan tidak mengubah data potongan bulanan yang sudah selesai dihitung, namun akan memengaruhi proses generate draft berikutnya.
        </p>
      </Modal>
    </div>
  );
}

export default MonthlyDeductionsPage;
