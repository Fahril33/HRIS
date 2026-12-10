import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Briefcase,
  Calendar,
  CheckCircle2,
  MapPin,
  Search,
  Send,
  Upload,
  Users,
} from 'lucide-react';
import {
  ApplicantPublicCreateSchema,
  CV_MAX_BYTES,
  CV_MIME_TYPES,
  CvFileSchema,
  REGION_TIMEZONE_ABBR,
  STORAGE_BUCKETS,
} from '@hris/shared';
import {
  Badge,
  Button,
  Card,
  CardContent,
  EmptyState,
  Input,
  Modal,
  useToast,
} from '@/components/ui';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import { ConnectionBanner } from '@/core/connection/ConnectionBanner';
import { useConnection } from '@/core/connection/ConnectionProvider';
import { formatMediumDateId } from '@/features/mobile/formatters';
import type {
  CvUploadUrlResponse,
  PublicApplyResponse,
  PublicJobPosting,
  PublicJobsResponse,
} from '@/features/mobile/types';
import { supabase } from '@/lib/supabase';

const ALLOWED_CV_MIMES = new Set<string>(CV_MIME_TYPES);

export function CareersPage() {
  const { jobId } = useParams<{ jobId?: string }>();
  const { isOffline } = useConnection();
  const toast = useToast();

  const [selectedRegionId, setSelectedRegionId] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [applyingJob, setApplyingJob] = useState<PublicJobPosting | null>(null);
  const [submittedReceipt, setSubmittedReceipt] = useState<{
    applicantId: string;
    jobTitle: string;
  } | null>(null);

  // Application form fields
  const [fullName, setFullName] = useState('');
  const [nik, setNik] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [education, setEducation] = useState('');
  const [cvFile, setCvFile] = useState<File | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['recruitment', 'public-jobs'],
    queryFn: () =>
      apiClient.get<PublicJobsResponse>('/recruitment/public/jobs', {
        skipAuth: true,
      }),
    staleTime: 2 * 60 * 1000,
  });

  const jobs = data?.jobs ?? [];
  const regions = data?.regions ?? [];

  // If navigated directly via /karir/:jobId, pre-open the matching job application modal once loaded.
  useEffect(() => {
    if (!jobId || jobs.length === 0) return;
    const match = jobs.find((j) => j.id === jobId);
    if (match) {
      setApplyingJob(match);
    }
  }, [jobId, jobs]);

  const filteredJobs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return jobs.filter((job) => {
      if (selectedRegionId && job.region_id !== selectedRegionId) return false;
      if (!q) return true;
      return (
        job.title.toLowerCase().includes(q) ||
        job.description.toLowerCase().includes(q) ||
        (job.region?.name ?? '').toLowerCase().includes(q)
      );
    });
  }, [jobs, selectedRegionId, searchTerm]);

  const resetApplicationForm = () => {
    setFullName('');
    setNik('');
    setPhone('');
    setEmail('');
    setEducation('');
    setCvFile(null);
    setFormError(null);
  };

  const openApplyModal = (job: PublicJobPosting) => {
    resetApplicationForm();
    setSubmittedReceipt(null);
    setApplyingJob(job);
  };

  const handleCvFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    if (!file) {
      setCvFile(null);
      return;
    }
    const validation = CvFileSchema.safeParse({ size: file.size, type: file.type });
    if (!validation.success || !ALLOWED_CV_MIMES.has(file.type)) {
      toast.error(
        'Berkas CV tidak valid',
        validation.success ? 'CV harus berformat PDF atau JPG.' : validation.error.issues[0]?.message,
      );
      e.target.value = '';
      return;
    }
    setCvFile(file);
    setFormError(null);
  };

  const uploadCvWithSignedUrl = async (uploadMeta: CvUploadUrlResponse, file: File) => {
    if (supabase) {
      const { error } = await supabase.storage
        .from(STORAGE_BUCKETS.recruitmentCvs)
        .uploadToSignedUrl(uploadMeta.path, uploadMeta.token, file, {
          contentType: file.type,
        });
      if (error) {
        throw new Error(`Gagal mengunggah CV: ${error.message}`);
      }
      return;
    }

    const res = await fetch(uploadMeta.signed_url, {
      method: 'PUT',
      headers: { 'Content-Type': file.type },
      body: file,
    });
    if (!res.ok) {
      throw new Error(`Gagal mengunggah CV (HTTP ${res.status})`);
    }
  };

  const handleSubmitApplication = async (e: FormEvent) => {
    e.preventDefault();
    if (!applyingJob) return;
    setFormError(null);

    if (isOffline) {
      setFormError('Lamaran tidak dapat dikirim saat perangkat offline.');
      return;
    }

    if (!cvFile) {
      setFormError('Silakan unggah berkas CV (PDF atau JPG, maksimal 2 MB).');
      return;
    }

    const cvCheck = CvFileSchema.safeParse({ size: cvFile.size, type: cvFile.type });
    if (!cvCheck.success) {
      setFormError(cvCheck.error.issues[0]?.message ?? 'Berkas CV tidak valid.');
      return;
    }

    // Validate applicant fields before requesting signed upload URL.
    const preCheck = ApplicantPublicCreateSchema.safeParse({
      job_posting_id: applyingJob.id,
      full_name: fullName.trim(),
      nik: nik.trim(),
      email: email.trim() ? email.trim() : null,
      phone: phone.trim(),
      education: education.trim() ? education.trim() : null,
      cv_path: 'public/placeholder.pdf',
    });

    if (!preCheck.success) {
      setFormError(preCheck.error.issues[0]?.message ?? 'Periksa kembali isian formulir Anda.');
      return;
    }

    try {
      setIsSubmitting(true);

      const uploadMeta = await apiClient.post<CvUploadUrlResponse>(
        '/recruitment/public/cv-upload-url',
        {
          file_name: cvFile.name,
          content_type: cvFile.type,
          size: cvFile.size,
        },
        { skipAuth: true, criticalOperation: 'mutation' },
      );

      await uploadCvWithSignedUrl(uploadMeta, cvFile);

      const created = await apiClient.post<PublicApplyResponse>(
        '/recruitment/public/apply',
        {
          job_posting_id: applyingJob.id,
          full_name: fullName.trim(),
          nik: nik.trim(),
          email: email.trim() ? email.trim() : null,
          phone: phone.trim(),
          education: education.trim() ? education.trim() : null,
          cv_path: uploadMeta.path,
        },
        {
          skipAuth: true,
          lockKey: `recruitment:apply:${applyingJob.id}`,
          criticalOperation: 'mutation',
        },
      );

      toast.success('Lamaran berhasil dikirim', `Posisi ${applyingJob.title} telah menerima berkas Anda.`);
      setSubmittedReceipt({ applicantId: created.id, jobTitle: applyingJob.title });
      setApplyingJob(null);
      resetApplicationForm();
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Gagal mengirim lamaran.';
      setFormError(msg);
      toast.error('Lamaran gagal dikirim', msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface flex flex-col">
      <ConnectionBanner />

      {/* Public Header */}
      <header className="bg-primary text-on-primary border-b border-primary-soft px-4 lg:px-8 py-4">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-md bg-accent text-on-accent flex items-center justify-center shrink-0">
              <Briefcase className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1 className="font-title text-title-lg text-on-primary truncate">
                Portal Karir AbsensiPro
              </h1>
              <p className="font-body text-body-sm text-on-primary/80 truncate">
                Lowongan penempatan outsourcing multi-wilayah Indonesia
              </p>
            </div>
          </div>
          <Link to="/login" className="shrink-0">
            <Button variant="secondary" size="sm">
              Login Karyawan
            </Button>
          </Link>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 lg:px-8 py-6 flex flex-col gap-5">
        {submittedReceipt && (
          <Card className="border-success/40 bg-success-bg/50">
            <CardContent className="p-4 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-success shrink-0 mt-0.5" aria-hidden="true" />
              <div className="flex-1 min-w-0">
                <h2 className="font-title text-title-md text-on-success-bg">
                  Lamaran Anda Berhasil Terkirim
                </h2>
                <p className="font-body text-body-sm text-on-surface-muted mt-0.5">
                  Terima kasih telah melamar untuk posisi{' '}
                  <span className="font-label text-on-surface">{submittedReceipt.jobTitle}</span>.
                  Tim rekrutmen wilayah akan menghubungi Anda jika lolos ke tahap berikutnya.
                </p>
                <p className="font-mono text-mono-sm text-outline mt-1">
                  ID Referensi: {submittedReceipt.applicantId}
                </p>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Filter & Search Bar */}
        <Card>
          <CardContent className="p-4 flex flex-col gap-3">
            <Input
              placeholder="Cari posisi atau kata kunci pekerjaan..."
              leftIcon={<Search className="w-4 h-4" />}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedRegionId('')}
                className={`px-3 py-1.5 rounded-full font-label text-label-md border transition-colors duration-state-change ${
                  selectedRegionId === ''
                    ? 'bg-primary text-on-primary border-primary'
                    : 'bg-surface-card text-on-surface-muted border-border hover:bg-surface-muted'
                }`}
              >
                Semua Wilayah ({jobs.length})
              </button>
              {regions.map((region) => (
                <button
                  key={region.id}
                  type="button"
                  onClick={() => setSelectedRegionId(region.id)}
                  className={`px-3 py-1.5 rounded-full font-label text-label-md border transition-colors duration-state-change ${
                    selectedRegionId === region.id
                      ? 'bg-primary text-on-primary border-primary'
                      : 'bg-surface-card text-on-surface-muted border-border hover:bg-surface-muted'
                  }`}
                >
                  {region.code} • {region.name}
                </button>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Job Postings Grid */}
        {isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="h-48 rounded-md border border-border bg-surface-card animate-pulse"
              />
            ))}
          </div>
        ) : isError ? (
          <Card>
            <EmptyState
              title="Gagal Memuat Daftar Lowongan"
              description="Terjadi gangguan saat mengambil data lowongan terbuka. Silakan coba muat ulang halaman."
            />
          </Card>
        ) : filteredJobs.length === 0 ? (
          <Card>
            <EmptyState
              icon={<Briefcase className="w-5 h-5" />}
              title="Belum Ada Lowongan yang Cocok"
              description="Coba ubah filter wilayah atau kata kunci pencarian Anda."
            />
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredJobs.map((job) => {
              const tzAbbr = job.region
                ? REGION_TIMEZONE_ABBR[job.region.timezone]
                : 'WIB';

              return (
                <Card key={job.id} className="flex flex-col justify-between">
                  <CardContent className="p-5 flex flex-col gap-3 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-col gap-1 min-w-0">
                        <h2 className="font-title text-title-lg text-on-surface-card">
                          {job.title}
                        </h2>
                        <div className="flex flex-wrap items-center gap-2 text-body-sm text-outline">
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                            {job.region?.name ?? 'Indonesia'} ({tzAbbr})
                          </span>
                        </div>
                      </div>
                      <Badge variant="success" size="sm" className="shrink-0">
                        Dibuka
                      </Badge>
                    </div>

                    <p className="font-body text-body-md text-on-surface-muted whitespace-pre-line line-clamp-4">
                      {job.description}
                    </p>

                    {job.requirements && (
                      <div className="rounded bg-surface-muted/70 border border-border px-3 py-2">
                        <span className="font-label text-label-sm text-outline block">
                          Kualifikasi
                        </span>
                        <p className="font-body text-body-sm text-on-surface-muted whitespace-pre-line line-clamp-3 mt-0.5">
                          {job.requirements}
                        </p>
                      </div>
                    )}

                    <div className="mt-auto pt-3 border-t border-border flex items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-3 text-body-sm text-outline tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <Users className="w-3.5 h-3.5" aria-hidden="true" />
                          Kuota {job.quota}
                        </span>
                        {job.closes_at && (
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                            Tutup {formatMediumDateId(job.closes_at)}
                          </span>
                        )}
                      </div>

                      <Button
                        variant="primary"
                        size="sm"
                        rightIcon={<Send className="w-3.5 h-3.5" />}
                        onClick={() => openApplyModal(job)}
                      >
                        Lamar
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </main>

      {/* Public Application Modal */}
      <Modal
        open={Boolean(applyingJob)}
        onClose={() => {
          if (!isSubmitting) setApplyingJob(null);
        }}
        title={applyingJob ? `Lamar: ${applyingJob.title}` : 'Formulir Lamaran'}
        description={
          applyingJob
            ? `Penempatan ${applyingJob.region?.name ?? 'Wilayah Aktif'} • Lengkapi identitas KTP dan unggah CV.`
            : undefined
        }
        size="md"
        closeOnBackdrop={!isSubmitting}
      >
        {applyingJob && (
          <form onSubmit={(e) => void handleSubmitApplication(e)} className="flex flex-col gap-3.5">
            <Input
              label="Nama Lengkap (Sesuai KTP)"
              required
              maxLength={160}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Contoh: Ahmad Hidayat"
            />

            <Input
              label="NIK KTP (16 Digit)"
              required
              inputMode="numeric"
              maxLength={16}
              value={nik}
              onChange={(e) => setNik(e.target.value.replace(/\D/g, '').slice(0, 16))}
              placeholder="16 digit angka sesuai KTP"
              hint="Pastikan 16 digit NIK KTP benar."
              className="font-mono tabular-nums"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Nomor Telepon / WhatsApp"
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="081234567890"
              />
              <Input
                label="Email (Opsional)"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="pelamar@email.com"
              />
            </div>

            <Input
              label="Pendidikan Terakhir (Opsional)"
              maxLength={120}
              value={education}
              onChange={(e) => setEducation(e.target.value)}
              placeholder="Contoh: SMA/SMK, D3, S1"
            />

            <div className="flex flex-col gap-1.5">
              <label className="font-label text-label-md text-on-surface">
                Unggah CV (PDF atau JPG, maks. {Math.round(CV_MAX_BYTES / (1024 * 1024))} MB)
                <span className="text-error ml-0.5">*</span>
              </label>
              <label className="flex items-center justify-between gap-3 rounded border border-dashed border-border bg-surface px-3.5 py-3 cursor-pointer hover:border-accent transition-colors duration-state-change">
                <div className="flex items-center gap-2 min-w-0 text-body-sm text-on-surface-muted">
                  <Upload className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    {cvFile ? cvFile.name : 'Pilih file CV (.pdf atau .jpg/.jpeg)'}
                  </span>
                </div>
                <input
                  type="file"
                  accept=".pdf,.jpg,.jpeg,application/pdf,image/jpeg"
                  onChange={handleCvFileChange}
                  className="sr-only"
                />
                {cvFile && (
                  <span className="font-mono text-mono-sm text-outline shrink-0">
                    {Math.round(cvFile.size / 1024)} KB
                  </span>
                )}
              </label>
            </div>

            {formError && (
              <div className="rounded bg-error-bg border border-error/30 px-3 py-2 text-body-sm text-on-error-bg">
                {formError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-border">
              <Button
                variant="secondary"
                disabled={isSubmitting}
                onClick={() => setApplyingJob(null)}
              >
                Batal
              </Button>
              <Button type="submit" variant="primary" loading={isSubmitting}>
                Kirim Lamaran
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

export default CareersPage;
