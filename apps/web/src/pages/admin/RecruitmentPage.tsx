import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ArrowRightLeft,
  CheckCircle2,
  Copy,
  Eye,
  FileText,
  KeyRound,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import {
  APPLICANT_STAGES,
  APPLICANT_STAGE_LABELS,
  ConvertApplicantSchema,
  JOB_POSTING_STATUSES,
  JobPostingCreateSchema,
  type ApplicantStage,
  type JobPostingStatus,
  type WorkLocation,
} from '@hris/shared';
import { cn } from '@/lib/cn';
import { useRegionFilter } from '@/core/region/RegionFilterContext';
import { apiClient } from '@/core/connection/apiClient';
import {
  Badge,
  Button,
  Card,
  CardContent,
  DataTable,
  EmptyState,
  Input,
  Modal,
  Select,
  Textarea,
  useToast,
} from '@/components/ui';
import {
  formatDateId,
  getErrorMessage,
} from '@/features/admin-hr/formatters';
import { SignedFilePreviewModal } from '@/features/admin-hr/SignedFilePreviewModal';
import type {
  ApplicantWithRelations,
  ConvertApplicantResult,
  JobPostingWithRegion,
} from '@/features/admin-hr/types';

type RecruitmentTab = 'jobs' | 'pipeline';

const JOB_STATUS_LABELS: Record<JobPostingStatus, string> = {
  draft: 'Draft',
  open: 'Dibuka',
  closed: 'Ditutup',
};

const JOB_STATUS_VARIANTS: Record<JobPostingStatus, 'muted' | 'success' | 'error'> = {
  draft: 'muted',
  open: 'success',
  closed: 'error',
};

const STAGE_BADGE_VARIANTS: Record<ApplicantStage, 'default' | 'accent' | 'warning' | 'success' | 'error'> = {
  applied: 'default',
  screening: 'accent',
  interview: 'warning',
  accepted: 'success',
  rejected: 'error',
};

interface JobFormState {
  region_id: string;
  title: string;
  description: string;
  requirements: string;
  quota: string;
  status: JobPostingStatus;
  closes_at: string;
}

const DEFAULT_JOB_FORM: JobFormState = {
  region_id: '',
  title: '',
  description: '',
  requirements: '',
  quota: '1',
  status: 'open',
  closes_at: '',
};

interface ConvertFormState {
  employee_code: string;
  work_location_id: string;
  position: string;
  base_salary: string;
  contract_start: string;
  contract_end: string;
  password: string;
}

export function RecruitmentPage() {
  const { regionId, regions, isRegionLocked } = useRegionFilter();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<RecruitmentTab>('pipeline');

  // Jobs tab state
  const [jobStatusFilter, setJobStatusFilter] = useState<JobPostingStatus | ''>('');
  const [jobSearch, setJobSearch] = useState('');
  const [jobPage, setJobPage] = useState(1);

  // Job modal state
  const [jobModalOpen, setJobModalOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<JobPostingWithRegion | null>(null);
  const [jobForm, setJobForm] = useState<JobFormState>(DEFAULT_JOB_FORM);
  const [jobFormError, setJobFormError] = useState<string | null>(null);
  const [deletingJob, setDeletingJob] = useState<JobPostingWithRegion | null>(null);

  // Pipeline tab state
  const [pipelineJobFilter, setPipelineJobFilter] = useState<string>('');
  const [pipelineStageFilter, setPipelineStageFilter] = useState<ApplicantStage | ''>('');
  const [pipelineSearch, setPipelineSearch] = useState('');

  // CV preview state
  const [cvPreviewApplicant, setCvPreviewApplicant] = useState<ApplicantWithRelations | null>(null);

  // Stage transition modal
  const [stageApplicant, setStageApplicant] = useState<ApplicantWithRelations | null>(null);
  const [nextStage, setNextStage] = useState<ApplicantStage>('screening');
  const [stageNotes, setStageNotes] = useState('');

  // Convert modal
  const [convertApplicant, setConvertApplicant] = useState<ApplicantWithRelations | null>(null);
  const [convertForm, setConvertForm] = useState<ConvertFormState>({
    employee_code: '',
    work_location_id: '',
    position: '',
    base_salary: '',
    contract_start: '',
    contract_end: '',
    password: '',
  });
  const [convertError, setConvertError] = useState<string | null>(null);
  const [convertResult, setConvertResult] = useState<ConvertApplicantResult | null>(null);

  // Fetch job postings for table & dropdown filter
  const jobsQuery = useQuery({
    queryKey: ['recruitment', 'jobs', { regionId, jobStatusFilter, jobSearch, jobPage }],
    queryFn: () =>
      apiClient.getPaginated<JobPostingWithRegion[]>('/recruitment/jobs', {
        query: {
          region_id: regionId ?? undefined,
          status: jobStatusFilter || undefined,
          search: jobSearch.trim() || undefined,
          page: jobPage,
          page_size: 20,
        },
      }),
  });

  // Fetch all jobs for pipeline dropdown
  const allJobsFilterQuery = useQuery({
    queryKey: ['recruitment', 'jobs-options', { regionId }],
    queryFn: () =>
      apiClient.getPaginated<JobPostingWithRegion[]>('/recruitment/jobs', {
        query: {
          region_id: regionId ?? undefined,
          page: 1,
          page_size: 200,
        },
      }),
    enabled: activeTab === 'pipeline',
  });

  // Fetch applicants
  const applicantsQuery = useQuery({
    queryKey: [
      'recruitment',
      'applicants',
      { regionId, pipelineJobFilter, pipelineStageFilter, pipelineSearch },
    ],
    queryFn: () =>
      apiClient.getPaginated<ApplicantWithRelations[]>('/recruitment/applicants', {
        query: {
          region_id: regionId ?? undefined,
          job_posting_id: pipelineJobFilter || undefined,
          stage: pipelineStageFilter || undefined,
          search: pipelineSearch.trim() || undefined,
          page: 1,
          page_size: 200,
        },
      }),
    enabled: activeTab === 'pipeline',
  });

  // Fetch work locations for convert modal
  const workLocationsQuery = useQuery({
    queryKey: ['work-locations', 'convert-modal', convertApplicant?.region_id],
    queryFn: () =>
      apiClient.getPaginated<WorkLocation[]>('/work-locations', {
        query: {
          region_id: convertApplicant?.region_id,
          is_active: true,
          page: 1,
          page_size: 200,
        },
      }),
    enabled: Boolean(convertApplicant?.region_id),
  });

  const jobs = jobsQuery.data?.data ?? [];
  const jobsPagination = jobsQuery.data?.meta;
  const applicants = applicantsQuery.data?.data ?? [];
  const jobOptions = allJobsFilterQuery.data?.data ?? jobs;

  const applicantsByStage = useMemo(() => {
    const grouped: Record<ApplicantStage, ApplicantWithRelations[]> = {
      applied: [],
      screening: [],
      interview: [],
      accepted: [],
      rejected: [],
    };
    for (const item of applicants) {
      grouped[item.stage].push(item);
    }
    return grouped;
  }, [applicants]);

  const visibleStages = useMemo<readonly ApplicantStage[]>(
    () => (pipelineStageFilter ? [pipelineStageFilter] : APPLICANT_STAGES),
    [pipelineStageFilter],
  );

  // Mutations
  const saveJobMutation = useMutation({
    mutationFn: async (payload: { id?: string; body: Record<string, unknown> }) => {
      if (payload.id) {
        return apiClient.patch<JobPostingWithRegion>(
          `/recruitment/jobs/${payload.id}`,
          payload.body,
          { criticalOperation: 'mutation' },
        );
      }
      return apiClient.post<JobPostingWithRegion>('/recruitment/jobs', payload.body, {
        criticalOperation: 'mutation',
      });
    },
    onSuccess: () => {
      toast.success(editingJob ? 'Lowongan diperbarui' : 'Lowongan berhasil dibuat');
      setJobModalOpen(false);
      setEditingJob(null);
      void queryClient.invalidateQueries({ queryKey: ['recruitment'] });
    },
    onError: (err) => {
      toast.error('Gagal menyimpan lowongan', getErrorMessage(err));
    },
  });

  const deleteJobMutation = useMutation({
    mutationFn: (id: string) =>
      apiClient.del<{ deleted: boolean; id: string }>(`/recruitment/jobs/${id}`, {
        criticalOperation: 'mutation',
      }),
    onSuccess: () => {
      toast.success('Lowongan dihapus');
      setDeletingJob(null);
      void queryClient.invalidateQueries({ queryKey: ['recruitment'] });
    },
    onError: (err) => {
      toast.error('Gagal menghapus lowongan', getErrorMessage(err));
    },
  });

  const stageMutation = useMutation({
    mutationFn: (payload: { id: string; stage: ApplicantStage; notes: string | null }) =>
      apiClient.patch<ApplicantWithRelations>(
        `/recruitment/applicants/${payload.id}/stage`,
        {
          stage: payload.stage,
          notes: payload.notes,
        },
        { criticalOperation: 'mutation' },
      ),
    onSuccess: (updated) => {
      toast.success(
        'Tahapan pelamar diperbarui',
        `${updated.full_name} dipindahkan ke tahap ${APPLICANT_STAGE_LABELS[updated.stage]}.`,
      );
      setStageApplicant(null);
      void queryClient.invalidateQueries({ queryKey: ['recruitment', 'applicants'] });
    },
    onError: (err) => {
      toast.error('Gagal memperbarui tahapan', getErrorMessage(err));
    },
  });

  const convertMutation = useMutation({
    mutationFn: (payload: { id: string; body: Record<string, unknown> }) =>
      apiClient.post<ConvertApplicantResult>(
        `/recruitment/applicants/${payload.id}/convert`,
        payload.body,
        { criticalOperation: 'mutation', lockKey: `recruitment:convert:${payload.id}` },
      ),
    onSuccess: (res) => {
      setConvertResult(res);
      toast.success(
        'Pelamar berhasil dijadikan karyawan',
        `NIK ${res.employee.employee_code} (${res.employee.full_name}) telah aktif.`,
      );
      void queryClient.invalidateQueries({ queryKey: ['recruitment', 'applicants'] });
    },
    onError: (err) => {
      toast.error('Gagal konversi pelamar', getErrorMessage(err));
    },
  });

  const copyPublicLink = async (jobId: string) => {
    const url = `${window.location.origin}/karir/${jobId}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Tautan lowongan disalin', url);
    } catch {
      toast.info('Salin tautan berikut secara manual', url);
    }
  };

  const openCreateJobModal = () => {
    setEditingJob(null);
    setJobForm({
      ...DEFAULT_JOB_FORM,
      region_id: regionId ?? regions[0]?.id ?? '',
    });
    setJobFormError(null);
    setJobModalOpen(true);
  };

  const openEditJobModal = (job: JobPostingWithRegion) => {
    setEditingJob(job);
    setJobForm({
      region_id: job.region_id,
      title: job.title,
      description: job.description,
      requirements: job.requirements ?? '',
      quota: String(job.quota),
      status: job.status,
      closes_at: job.closes_at ?? '',
    });
    setJobFormError(null);
    setJobModalOpen(true);
  };

  const handleSaveJob = (e: React.FormEvent) => {
    e.preventDefault();
    const candidate = {
      region_id: jobForm.region_id,
      title: jobForm.title,
      description: jobForm.description,
      requirements: jobForm.requirements.trim() === '' ? null : jobForm.requirements,
      quota: Number(jobForm.quota),
      status: jobForm.status,
      closes_at: jobForm.closes_at.trim() === '' ? null : jobForm.closes_at,
    };

    const parsed = JobPostingCreateSchema.safeParse(candidate);
    if (!parsed.success) {
      setJobFormError(parsed.error.issues[0]?.message ?? 'Periksa kembali isian lowongan.');
      return;
    }

    setJobFormError(null);
    saveJobMutation.mutate({
      id: editingJob?.id,
      body: parsed.data,
    });
  };

  const openStageModal = (applicant: ApplicantWithRelations) => {
    setStageApplicant(applicant);
    setNextStage(applicant.stage);
    setStageNotes(applicant.notes ?? '');
  };

  const handleStageSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!stageApplicant) return;
    stageMutation.mutate({
      id: stageApplicant.id,
      stage: nextStage,
      notes: stageNotes.trim() === '' ? null : stageNotes.trim(),
    });
  };

  const openConvertModal = (applicant: ApplicantWithRelations) => {
    setConvertApplicant(applicant);
    setConvertResult(null);
    setConvertError(null);
    setConvertForm({
      employee_code: '',
      work_location_id: '',
      position: applicant.job_posting?.title ?? '',
      base_salary: '',
      contract_start: '',
      contract_end: '',
      password: '',
    });
  };

  const handleConvertSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertApplicant) return;

    const candidate = {
      employee_code: convertForm.employee_code.trim().toUpperCase(),
      work_location_id: convertForm.work_location_id || null,
      position: convertForm.position.trim() || null,
      base_salary: convertForm.base_salary.trim() === '' ? null : Number(convertForm.base_salary),
      contract_start: convertForm.contract_start.trim() || null,
      contract_end: convertForm.contract_end.trim() || null,
      password: convertForm.password.trim() === '' ? undefined : convertForm.password,
    };

    const parsed = ConvertApplicantSchema.safeParse(candidate);
    if (!parsed.success) {
      setConvertError(parsed.error.issues[0]?.message ?? 'Periksa kembali data konversi karyawan.');
      return;
    }

    if (
      parsed.data.contract_start &&
      parsed.data.contract_end &&
      parsed.data.contract_end < parsed.data.contract_start
    ) {
      setConvertError('Tanggal akhir kontrak harus >= tanggal mulai kontrak.');
      return;
    }

    setConvertError(null);
    convertMutation.mutate({
      id: convertApplicant.id,
      body: parsed.data,
    });
  };

  const jobColumns = useMemo<ColumnDef<JobPostingWithRegion, unknown>[]>(
    () => [
      {
        id: 'title',
        header: 'Posisi & Wilayah',
        accessorKey: 'title',
        cell: ({ row }) => (
          <div className="flex flex-col">
            <span className="font-label text-label-md text-on-surface-card">
              {row.original.title}
            </span>
            <span className="font-body text-body-sm text-outline">
              {row.original.region?.name ?? '—'}
            </span>
          </div>
        ),
      },
      {
        id: 'quota',
        header: () => <div className="text-right">Kuota</div>,
        accessorKey: 'quota',
        cell: ({ row }) => (
          <div className="text-right font-label text-label-md tabular-nums">
            {row.original.quota} org
          </div>
        ),
      },
      {
        id: 'closes_at',
        header: 'Batas Tutup',
        accessorKey: 'closes_at',
        cell: ({ row }) => (
          <span className="font-body text-body-sm text-on-surface-muted tabular-nums">
            {row.original.closes_at ? formatDateId(row.original.closes_at) : 'Tanpa batas'}
          </span>
        ),
      },
      {
        id: 'status',
        header: 'Status',
        accessorKey: 'status',
        cell: ({ row }) => (
          <Badge variant={JOB_STATUS_VARIANTS[row.original.status]} dot>
            {JOB_STATUS_LABELS[row.original.status]}
          </Badge>
        ),
      },
      {
        id: 'public_link',
        header: 'Link Portal Publik',
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            <code className="font-mono text-mono-sm text-outline bg-surface-muted px-2 py-0.5 rounded">
              /karir/{row.original.id.slice(0, 8)}…
            </code>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void copyPublicLink(row.original.id)}
              leftIcon={<Copy className="w-3.5 h-3.5" />}
            >
              Salin
            </Button>
          </div>
        ),
      },
      {
        id: 'actions',
        header: () => <div className="text-right">Aksi</div>,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-1.5">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setPipelineJobFilter(row.original.id);
                setActiveTab('pipeline');
              }}
              leftIcon={<Eye className="w-3.5 h-3.5" />}
            >
              Pelamar
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => openEditJobModal(row.original)}
              leftIcon={<Pencil className="w-3.5 h-3.5" />}
            >
              Ubah
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setDeletingJob(row.original)}
              className="text-on-error-bg hover:bg-error-bg"
              leftIcon={<Trash2 className="w-3.5 h-3.5" />}
            >
              Hapus
            </Button>
          </div>
        ),
      },
    ],
    [],
  );

  return (
    <div className="flex flex-col gap-5">
      {/* Top Control Bar matching Stitch D4 */}
      <Card>
        <CardContent className="p-4 flex flex-wrap items-center justify-between gap-4">
          <div
            role="tablist"
            aria-label="Tab Rekrutmen"
            className="inline-flex bg-surface-muted p-1 rounded border border-border gap-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'jobs'}
              onClick={() => setActiveTab('jobs')}
              className={cn(
                'px-3 py-1.5 rounded-sm font-label text-label-md transition-colors',
                activeTab === 'jobs'
                  ? 'bg-surface-card text-on-surface-card shadow-sm'
                  : 'text-on-surface-muted hover:text-on-surface',
              )}
            >
              Lowongan Pekerjaan
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'pipeline'}
              onClick={() => setActiveTab('pipeline')}
              className={cn(
                'px-3 py-1.5 rounded-sm font-label text-label-md transition-colors',
                activeTab === 'pipeline'
                  ? 'bg-surface-card text-on-surface-card shadow-sm'
                  : 'text-on-surface-muted hover:text-on-surface',
              )}
            >
              Pipeline Pelamar
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {activeTab === 'jobs' ? (
              <>
                <Input
                  aria-label="Cari lowongan"
                  placeholder="Cari posisi atau deskripsi..."
                  value={jobSearch}
                  onChange={(e) => {
                    setJobSearch(e.target.value);
                    setJobPage(1);
                  }}
                  leftIcon={<Search className="w-4 h-4" />}
                  wrapperClassName="w-60"
                />
                <Select
                  aria-label="Filter status lowongan"
                  value={jobStatusFilter}
                  onChange={(e) => {
                    setJobStatusFilter(e.target.value as JobPostingStatus | '');
                    setJobPage(1);
                  }}
                  options={[
                    { value: '', label: 'Semua Status' },
                    ...JOB_POSTING_STATUSES.map((s) => ({
                      value: s,
                      label: JOB_STATUS_LABELS[s],
                    })),
                  ]}
                  wrapperClassName="w-40"
                />
              </>
            ) : (
              <>
                <Input
                  aria-label="Cari pelamar"
                  placeholder="Cari nama, NIK, atau no. HP..."
                  value={pipelineSearch}
                  onChange={(e) => setPipelineSearch(e.target.value)}
                  leftIcon={<Search className="w-4 h-4" />}
                  wrapperClassName="w-56"
                />
                <Select
                  aria-label="Filter lowongan pelamar"
                  value={pipelineJobFilter}
                  onChange={(e) => setPipelineJobFilter(e.target.value)}
                  options={[
                    { value: '', label: 'Semua Lowongan' },
                    ...jobOptions.map((j) => ({
                      value: j.id,
                      label: j.title,
                    })),
                  ]}
                  wrapperClassName="w-52"
                />
                <Select
                  aria-label="Filter tahap pelamar"
                  value={pipelineStageFilter}
                  onChange={(e) => setPipelineStageFilter(e.target.value as ApplicantStage | '')}
                  options={[
                    { value: '', label: 'Semua Tahap' },
                    ...APPLICANT_STAGES.map((st) => ({
                      value: st,
                      label: APPLICANT_STAGE_LABELS[st],
                    })),
                  ]}
                  wrapperClassName="w-40"
                />
              </>
            )}

            <Button
              variant="primary"
              onClick={openCreateJobModal}
              leftIcon={<Plus className="w-4 h-4" />}
            >
              Buat Lowongan
            </Button>
          </div>
        </CardContent>
      </Card>

      {activeTab === 'jobs' ? (
        <Card className="overflow-hidden">
          <DataTable
            columns={jobColumns}
            data={jobs}
            isLoading={jobsQuery.isLoading}
            pagination={jobsPagination}
            onPageChange={setJobPage}
            getRowId={(r) => r.id}
            emptyTitle="Belum ada lowongan pekerjaan"
            emptyDescription="Buat lowongan baru agar pelamar dapat mendaftar melalui tautan portal publik /karir."
            emptyAction={
              <Button
                variant="primary"
                onClick={openCreateJobModal}
                leftIcon={<Plus className="w-4 h-4" />}
              >
                Buat Lowongan Pertama
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="overflow-x-auto pb-2">
          {applicantsQuery.isLoading ? (
            <div className="grid grid-cols-5 gap-4 min-w-[1080px]">
              {APPLICANT_STAGES.map((stage) => (
                <div
                  key={stage}
                  className="bg-surface-muted/70 border border-border rounded-md p-3 flex flex-col gap-3 min-h-[280px]"
                >
                  <div className="h-5 w-28 bg-border/70 rounded animate-pulse" />
                  <div className="h-24 bg-surface-card rounded-md animate-pulse" />
                  <div className="h-24 bg-surface-card rounded-md animate-pulse" />
                </div>
              ))}
            </div>
          ) : applicants.length === 0 ? (
            <Card>
              <EmptyState
                title="Belum ada pelamar"
                description="Belum ada pelamar yang cocok dengan filter saat ini. Salin tautan lowongan terbuka ke kandidat untuk mulai menerima lamaran."
              />
            </Card>
          ) : (
            <div
              className={cn(
                'grid gap-4 items-start',
                visibleStages.length === 5 ? 'grid-cols-5 min-w-[1080px]' : 'grid-cols-1 max-w-md',
              )}
            >
              {visibleStages.map((stage) => {
                const list = applicantsByStage[stage];
                const isAcceptedCol = stage === 'accepted';
                return (
                  <section
                    key={stage}
                    aria-label={`Kolom ${APPLICANT_STAGE_LABELS[stage]}`}
                    className={cn(
                      'border rounded-md p-3 flex flex-col gap-3 min-h-[240px]',
                      isAcceptedCol
                        ? 'bg-success-bg/50 border-success/30'
                        : 'bg-surface-muted/70 border-border',
                    )}
                  >
                    <header className="flex items-center justify-between px-1">
                      <span
                        className={cn(
                          'font-title text-title-md',
                          isAcceptedCol ? 'text-on-success-bg' : 'text-on-surface',
                        )}
                      >
                        {APPLICANT_STAGE_LABELS[stage]}
                      </span>
                      <span
                        className={cn(
                          'px-2 py-0.5 rounded-full font-label text-label-sm tabular-nums',
                          isAcceptedCol
                            ? 'bg-success-bg text-on-success-bg'
                            : 'bg-surface-card border border-border text-on-surface-muted',
                        )}
                      >
                        {list.length}
                      </span>
                    </header>

                    {list.length === 0 ? (
                      <div className="py-8 px-3 text-center font-body text-body-sm text-outline border border-dashed border-border rounded-md bg-surface-card/40">
                        Tidak ada pelamar
                      </div>
                    ) : (
                      list.map((app) => (
                        <article
                          key={app.id}
                          className="bg-surface-card border border-border rounded-md p-3.5 shadow-sm flex flex-col gap-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-label text-label-lg text-on-surface-card leading-snug">
                              {app.full_name}
                            </span>
                            <button
                              type="button"
                              onClick={() => setCvPreviewApplicant(app)}
                              title="Pratinjau CV"
                              aria-label={`Lihat CV ${app.full_name}`}
                              className={cn(
                                'p-1 rounded hover:bg-surface-muted shrink-0 transition-colors',
                                stage === 'rejected' ? 'text-outline' : 'text-on-error-bg',
                              )}
                            >
                              <FileText className="w-4 h-4" aria-hidden="true" />
                            </button>
                          </div>

                          <span className="font-body text-body-sm text-on-surface-muted">
                            {app.job_posting?.title ?? 'Lowongan'}
                          </span>

                          <div className="flex flex-col gap-0.5 text-body-sm text-outline">
                            <span className="font-mono text-mono-sm tabular-nums">
                              NIK: {app.nik}
                            </span>
                            <span>HP: {app.phone}</span>
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-1">
                            <span className="px-2 py-0.5 rounded bg-surface-muted text-on-surface-muted font-label text-label-sm">
                              {app.region?.name ?? 'Wilayah'}
                            </span>
                            <span className="font-body text-body-sm text-outline">
                              {app.education ?? '—'}
                            </span>
                          </div>

                          {app.notes && (
                            <p className="font-body text-body-sm text-on-surface-muted bg-surface p-2 rounded border border-border line-clamp-2">
                              {app.notes}
                            </p>
                          )}

                          <div className="flex items-center gap-2 pt-1">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => setCvPreviewApplicant(app)}
                              className="flex-1"
                              leftIcon={<FileText className="w-3.5 h-3.5 text-accent" />}
                            >
                              Lihat CV
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => openStageModal(app)}
                              className="flex-1"
                              leftIcon={<ArrowRightLeft className="w-3.5 h-3.5" />}
                            >
                              Tahap
                            </Button>
                          </div>

                          {app.converted_employee_id ? (
                            <div className="mt-0.5 flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded bg-success-bg text-on-success-bg font-label text-label-sm">
                              <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Sudah Jadi Karyawan</span>
                            </div>
                          ) : app.stage === 'accepted' ? (
                            <Button
                              variant="primary"
                              size="sm"
                              fullWidth
                              onClick={() => openConvertModal(app)}
                              leftIcon={<UserPlus className="w-3.5 h-3.5" />}
                            >
                              Jadikan Karyawan
                            </Button>
                          ) : null}
                        </article>
                      ))
                    )}
                  </section>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* CV Signed URL Preview Modal */}
      <SignedFilePreviewModal
        open={Boolean(cvPreviewApplicant)}
        onClose={() => setCvPreviewApplicant(null)}
        bucket="recruitment-cvs"
        path={cvPreviewApplicant?.cv_path ?? null}
        title={cvPreviewApplicant ? `CV Pelamar — ${cvPreviewApplicant.full_name}` : 'Pratinjau CV'}
      />

      {/* Create / Edit Job Modal */}
      <Modal
        open={jobModalOpen}
        onClose={() => {
          setJobModalOpen(false);
          setEditingJob(null);
        }}
        title={editingJob ? 'Ubah Lowongan Pekerjaan' : 'Buat Lowongan Pekerjaan'}
        description="Lowongan berstatus Dibuka akan tampil pada halaman publik /karir."
        size="lg"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setJobModalOpen(false);
                setEditingJob(null);
              }}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="job-posting-form"
              loading={saveJobMutation.isPending}
              leftIcon={<CheckCircle2 className="w-4 h-4" />}
            >
              {editingJob ? 'Simpan Perubahan' : 'Terbitkan Lowongan'}
            </Button>
          </>
        }
      >
        <form id="job-posting-form" onSubmit={handleSaveJob} className="flex flex-col gap-4">
          {jobFormError && (
            <div className="px-3 py-2 rounded bg-error-bg border border-error/30 font-body text-body-sm text-on-error-bg">
              {jobFormError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Wilayah Penempatan"
              value={jobForm.region_id}
              disabled={isRegionLocked && Boolean(regionId)}
              onChange={(e) => setJobForm((p) => ({ ...p, region_id: e.target.value }))}
              placeholder="Pilih wilayah..."
              options={regions.map((r) => ({ value: r.id, label: `${r.name} (${r.code})` }))}
              required
            />
            <Input
              label="Judul Posisi"
              value={jobForm.title}
              onChange={(e) => setJobForm((p) => ({ ...p, title: e.target.value }))}
              placeholder="Contoh: Security (Gada Pratama)"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              type="number"
              min="1"
              label="Kuota Kebutuhan"
              value={jobForm.quota}
              onChange={(e) => setJobForm((p) => ({ ...p, quota: e.target.value }))}
              required
            />
            <Select
              label="Status Lowongan"
              value={jobForm.status}
              onChange={(e) =>
                setJobForm((p) => ({ ...p, status: e.target.value as JobPostingStatus }))
              }
              options={JOB_POSTING_STATUSES.map((s) => ({
                value: s,
                label: JOB_STATUS_LABELS[s],
              }))}
            />
            <Input
              type="date"
              label="Tanggal Tutup (Opsional)"
              value={jobForm.closes_at}
              onChange={(e) => setJobForm((p) => ({ ...p, closes_at: e.target.value }))}
            />
          </div>

          <Textarea
            label="Deskripsi Pekerjaan"
            value={jobForm.description}
            onChange={(e) => setJobForm((p) => ({ ...p, description: e.target.value }))}
            placeholder="Jelaskan tanggung jawab, lokasi tugas, dan pola shift..."
            rows={4}
            required
          />

          <Textarea
            label="Persyaratan Pelamar (Opsional)"
            value={jobForm.requirements}
            onChange={(e) => setJobForm((p) => ({ ...p, requirements: e.target.value }))}
            placeholder="Minimal pendidikan, sertifikat, pengalaman, dll..."
            rows={3}
          />
        </form>
      </Modal>

      {/* Delete Job Modal */}
      <Modal
        open={Boolean(deletingJob)}
        onClose={() => setDeletingJob(null)}
        title="Hapus Lowongan"
        description={`Yakin ingin menghapus lowongan "${deletingJob?.title ?? ''}"?`}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeletingJob(null)}>
              Batal
            </Button>
            <Button
              variant="danger"
              loading={deleteJobMutation.isPending}
              onClick={() => deletingJob && deleteJobMutation.mutate(deletingJob.id)}
            >
              Hapus Lowongan
            </Button>
          </>
        }
      >
        <p className="font-body text-body-sm text-on-surface-muted">
          Jika lowongan sudah memiliki pelamar, pertimbangkan mengubah statusnya menjadi <strong>Ditutup</strong> alih-alih menghapusnya.
        </p>
      </Modal>

      {/* Stage Transition Modal */}
      <Modal
        open={Boolean(stageApplicant)}
        onClose={() => setStageApplicant(null)}
        title="Ubah Tahap Seleksi Pelamar"
        description={
          stageApplicant
            ? `${stageApplicant.full_name} • ${stageApplicant.job_posting?.title ?? ''}`
            : undefined
        }
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setStageApplicant(null)}>
              Batal
            </Button>
            <Button
              type="submit"
              form="applicant-stage-form"
              loading={stageMutation.isPending}
            >
              Simpan Tahap
            </Button>
          </>
        }
      >
        {stageApplicant && (
          <form id="applicant-stage-form" onSubmit={handleStageSubmit} className="flex flex-col gap-4">
            <div className="flex items-center gap-2 text-body-sm">
              <span className="text-outline">Tahap Saat Ini:</span>
              <Badge variant={STAGE_BADGE_VARIANTS[stageApplicant.stage]} dot>
                {APPLICANT_STAGE_LABELS[stageApplicant.stage]}
              </Badge>
            </div>

            <Select
              label="Tahap Berikutnya"
              value={nextStage}
              onChange={(e) => setNextStage(e.target.value as ApplicantStage)}
              options={APPLICANT_STAGES.map((st) => ({
                value: st,
                label: APPLICANT_STAGE_LABELS[st],
              }))}
            />

            <Textarea
              label="Catatan Seleksi (Opsional)"
              value={stageNotes}
              onChange={(e) => setStageNotes(e.target.value)}
              placeholder="Catatan hasil screening atau jadwal interview..."
              rows={3}
            />
          </form>
        )}
      </Modal>

      {/* Convert Applicant to Employee Modal */}
      <Modal
        open={Boolean(convertApplicant)}
        onClose={() => {
          setConvertApplicant(null);
          setConvertResult(null);
        }}
        title={
          convertResult
            ? 'Akun Karyawan Berhasil Dibuat'
            : 'Jadikan Karyawan (1-Klik Konversi)'
        }
        description={
          convertApplicant
            ? `${convertApplicant.full_name} • Wilayah ${convertApplicant.region?.name ?? ''}`
            : undefined
        }
        size="md"
        footer={
          convertResult ? (
            <Button
              variant="primary"
              onClick={() => {
                setConvertApplicant(null);
                setConvertResult(null);
              }}
            >
              Selesai
            </Button>
          ) : (
            <>
              <Button variant="secondary" onClick={() => setConvertApplicant(null)}>
                Batal
              </Button>
              <Button
                type="submit"
                form="convert-applicant-form"
                loading={convertMutation.isPending}
                leftIcon={<UserPlus className="w-4 h-4" />}
              >
                Konversi Menjadi Karyawan
              </Button>
            </>
          )
        }
      >
        {convertResult ? (
          <div className="flex flex-col gap-4">
            <div className="p-4 rounded-md bg-success-bg border border-success/30 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-on-success-bg shrink-0 mt-0.5" aria-hidden="true" />
              <div className="flex flex-col gap-1">
                <p className="font-label text-label-md text-on-success-bg">
                  {convertResult.employee.full_name} sekarang aktif sebagai karyawan!
                </p>
                <p className="font-body text-body-sm text-on-success-bg/90">
                  NIK Login: <strong className="font-mono">{convertResult.employee.employee_code}</strong>
                </p>
              </div>
            </div>

            {convertResult.generated_password && (
              <div className="p-4 rounded-md bg-warning-bg border border-warning/30 flex flex-col gap-2.5">
                <div className="flex items-center gap-2 text-on-warning-bg font-label text-label-md">
                  <KeyRound className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Kata Sandi Awal (Hanya Ditampilkan Sekali)</span>
                </div>
                <p className="font-body text-body-sm text-on-warning-bg">
                  Catat atau serahkan kata sandi ini ke karyawan. Kata sandi tidak dapat dilihat kembali setelah dialog ini ditutup.
                </p>
                <div className="flex items-center justify-between gap-2 bg-surface-card border border-border rounded px-3 py-2">
                  <code className="font-mono text-title-md text-on-surface select-all">
                    {convertResult.generated_password}
                  </code>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      void navigator.clipboard
                        .writeText(convertResult.generated_password ?? '')
                        .then(() => toast.success('Kata sandi disalin'));
                    }}
                    leftIcon={<Copy className="w-3.5 h-3.5" />}
                  >
                    Salin
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : convertApplicant ? (
          <form id="convert-applicant-form" onSubmit={handleConvertSubmit} className="flex flex-col gap-4">
            {convertError && (
              <div className="px-3 py-2 rounded bg-error-bg border border-error/30 font-body text-body-sm text-on-error-bg">
                {convertError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="NIK / Kode Karyawan"
                value={convertForm.employee_code}
                onChange={(e) =>
                  setConvertForm((p) => ({ ...p, employee_code: e.target.value.toUpperCase() }))
                }
                placeholder="Contoh: EMP-2026001"
                hint="Huruf kapital, angka, '-' atau '_' (3-32 karakter)"
                required
              />
              <Input
                label="Jabatan"
                value={convertForm.position}
                onChange={(e) => setConvertForm((p) => ({ ...p, position: e.target.value }))}
                placeholder="Contoh: Security"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Select
                label="Titik Penempatan (Site)"
                value={convertForm.work_location_id}
                onChange={(e) =>
                  setConvertForm((p) => ({ ...p, work_location_id: e.target.value }))
                }
                placeholder="Belum ditentukan"
                options={(workLocationsQuery.data?.data ?? []).map((loc) => ({
                  value: loc.id,
                  label: loc.name,
                }))}
              />
              <Input
                type="number"
                min="0"
                label="Gaji Pokok Bulanan (Rp)"
                value={convertForm.base_salary}
                onChange={(e) => setConvertForm((p) => ({ ...p, base_salary: e.target.value }))}
                placeholder="Contoh: 3500000"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                type="date"
                label="Mulai Kontrak (Opsional)"
                value={convertForm.contract_start}
                onChange={(e) => setConvertForm((p) => ({ ...p, contract_start: e.target.value }))}
              />
              <Input
                type="date"
                label="Akhir Kontrak (Opsional)"
                value={convertForm.contract_end}
                onChange={(e) => setConvertForm((p) => ({ ...p, contract_end: e.target.value }))}
              />
            </div>

            <Input
              type="text"
              label="Kata Sandi Awal (Opsional)"
              value={convertForm.password}
              onChange={(e) => setConvertForm((p) => ({ ...p, password: e.target.value }))}
              placeholder="Kosongkan untuk generate otomatis"
              hint="Jika dikosongkan, sistem akan membuat kata sandi acak dan menampilkannya sekali."
            />
          </form>
        ) : null}
      </Modal>
    </div>
  );
}

export default RecruitmentPage;
