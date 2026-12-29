import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Camera, CheckCircle2, Clock, MapPin, ShieldAlert } from 'lucide-react';
import { DEFAULT_TIMEZONE, type Region } from '@hris/shared';
import { Badge, Button, Modal, Textarea, useToast } from '@/components/ui';
import { useAuth } from '@/core/auth/AuthContext';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import { reloadQueryGroup } from '@/core/query/realtimeSync';
import {
  formatRiskFlagDescription,
  formatRiskFlagLabel,
} from './attendanceAdapter';
import {
  formatAttendanceStatusLabel,
  formatDateShort,
  formatEmployeeIdentityCode,
  formatPositionLabel,
  formatTimeOnly,
} from './format';
import { ATTENDANCE_STATUS_BADGE_VARIANT, type AttendanceWithRelations } from './types';

export interface SelfieInspectionModalProps {
  attendance: AttendanceWithRelations | null;
  regionsMap: Map<string, Region>;
  onClose: () => void;
}

interface SignedPhotoState {
  inUrl: string | null;
  outUrl: string | null;
  expiresIn: number | null;
  loading: boolean;
  error: string | null;
}

export function SelfieInspectionModal({
  attendance,
  regionsMap,
  onClose,
}: SelfieInspectionModalProps) {
  const { hasRole } = useAuth();
  const canReview = hasRole('super_admin', 'branch_admin');
  const queryClient = useQueryClient();
  const toast = useToast();

  const [reviewNote, setReviewNote] = useState('');
  const [reviewedLocally, setReviewedLocally] = useState<{
    reviewed_at: string;
    review_note: string | null;
  } | null>(null);

  const [photoState, setPhotoState] = useState<SignedPhotoState>({
    inUrl: null,
    outUrl: null,
    expiresIn: null,
    loading: false,
    error: null,
  });

  useEffect(() => {
    setReviewNote(attendance?.review_note ?? '');
    setReviewedLocally(null);
  }, [attendance?.id, attendance?.review_note]);

  const reviewMutation = useMutation({
    mutationFn: async () => {
      if (!attendance) throw new Error('Data absensi tidak tersedia.');
      const trimmed = reviewNote.trim();
      return apiClient.post<{
        reviewed_at?: string | null;
        review_note?: string | null;
      }>(`/attendances/${attendance.id}/review`, trimmed ? { review_note: trimmed } : {});
    },
    onSuccess: (res) => {
      setReviewedLocally({
        reviewed_at: res?.reviewed_at ?? new Date().toISOString(),
        review_note: res?.review_note ?? (reviewNote.trim() || null),
      });
      toast.success('Absensi ditandai sudah ditinjau');
      void reloadQueryGroup(queryClient, 'attendance');
    },
    onError: (err) => {
      toast.error(
        'Gagal menandai tinjauan',
        err instanceof ApiClientError ? err.message : 'Coba lagi beberapa saat.',
      );
    },
  });

  const effectiveNeedsReview = Boolean(attendance?.needs_review) && !reviewedLocally;
  const effectiveReviewedAt = reviewedLocally?.reviewed_at ?? attendance?.reviewed_at ?? null;
  const effectiveReviewNote = reviewedLocally?.review_note ?? attendance?.review_note ?? null;

  useEffect(() => {
    if (!attendance) return;

    const inPath = attendance.clock_in_photo_path;
    const outPath = attendance.clock_out_photo_path;
    if (!inPath && !outPath) {
      setPhotoState({ inUrl: null, outUrl: null, expiresIn: null, loading: false, error: null });
      return;
    }

    let cancelled = false;
    setPhotoState({ inUrl: null, outUrl: null, expiresIn: null, loading: true, error: null });

    async function loadSignedUrls() {
      const isDirectUrl = (val: string) => /^https?:\/\/|^data:image\/|^\//i.test(val);
      const resolvedIn = inPath && isDirectUrl(inPath) ? inPath : null;
      const resolvedOut = outPath && isDirectUrl(outPath) ? outPath : null;
      const missingPresign = Boolean((inPath && !resolvedIn) || (outPath && !resolvedOut));

      if (!cancelled) {
        setPhotoState({
          inUrl: resolvedIn,
          outUrl: resolvedOut,
          expiresIn: null,
          loading: false,
          error: missingPresign
            ? 'Foto selfie belum memiliki URL presigned dari server.'
            : null,
        });
      }
    }

    void loadSignedUrls();
    return () => {
      cancelled = true;
    };
  }, [attendance]);

  const region = attendance ? regionsMap.get(attendance.region_id) : undefined;
  const tz = region?.timezone ?? DEFAULT_TIMEZONE;

  return (
    <Modal
      open={Boolean(attendance)}
      onClose={() => {
        if (!reviewMutation.isPending) onClose();
      }}
      preventClose={reviewMutation.isPending}
      size="lg"
      title="Inspeksi Foto Selfie & Lokasi Absensi"
      description={
        attendance
          ? `${attendance.employee?.full_name ?? 'Karyawan'} (${formatEmployeeIdentityCode(attendance.employee, '-')}${attendance.employee?.position ? ` · ${formatPositionLabel(attendance.employee.position)}` : ''}) • ${formatDateShort(attendance.attendance_date)}`
          : undefined
      }
      footer={
        <>
          <Button
            variant="secondary"
            data-testid="modal-selfie-close-btn"
            disabled={reviewMutation.isPending}
            onClick={onClose}
          >
            Tutup
          </Button>
          {canReview && effectiveNeedsReview && (
            <Button
              variant="primary"
              data-testid="modal-selfie-review-btn"
              loading={reviewMutation.isPending}
              leftIcon={<CheckCircle2 className="w-4 h-4" />}
              onClick={() => reviewMutation.mutate()}
            >
              Tandai Sudah Ditinjau
            </Button>
          )}
        </>
      }
    >
      {attendance && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded bg-surface border border-border">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={ATTENDANCE_STATUS_BADGE_VARIANT[attendance.status]} dot>
                {formatAttendanceStatusLabel(attendance.status, attendance.late_minutes)}
              </Badge>
              {effectiveNeedsReview && (
                <Badge variant="warning" icon={<ShieldAlert className="w-3 h-3" />}>
                  Perlu Tinjauan HRD
                </Badge>
              )}
              {!effectiveNeedsReview && effectiveReviewedAt && (
                <Badge variant="success" icon={<CheckCircle2 className="w-3 h-3" />}>
                  Sudah Ditinjau
                </Badge>
              )}
              {(attendance.risk_flags ?? []).map((flag) => (
                <Badge
                  key={flag}
                  variant={flag.trim().toUpperCase() === 'IMPOSSIBLE_TRAVEL' ? 'error' : 'muted'}
                >
                  {formatRiskFlagLabel(flag)}
                </Badge>
              ))}
              {attendance.is_outside_radius && (
                <Badge variant="error" icon={<ShieldAlert className="w-3 h-3" />}>
                  Di Luar Radius
                </Badge>
              )}
              {attendance.corrected_at && (
                <Badge variant="accent">Hasil Koreksi Admin</Badge>
              )}
            </div>
            <span className="font-body text-body-sm text-outline">
              {attendance.work_location?.name ?? 'Lokasi Fleksibel'} • {region?.name ?? '-'}
            </span>
          </div>

          {(effectiveNeedsReview || (attendance.risk_flags?.length ?? 0) > 0 || effectiveReviewedAt) && (
            <div className="p-3 rounded border border-warning/40 bg-warning-bg/70 text-on-warning-bg font-body text-body-sm flex flex-col gap-2">
              <span className="font-label text-label-sm flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                Catatan Audit &amp; Penanda Risiko
              </span>
              {(attendance.risk_flags?.length ?? 0) > 0 ? (
                <ul className="list-disc pl-5 flex flex-col gap-0.5">
                  {(attendance.risk_flags ?? []).map((flag) => (
                    <li key={flag}>
                      <strong>{formatRiskFlagLabel(flag)}:</strong> {formatRiskFlagDescription(flag)}
                    </li>
                  ))}
                </ul>
              ) : effectiveNeedsReview ? (
                <p>Absensi ini ditandai otomatis oleh sistem untuk ditinjau HRD.</p>
              ) : null}

              {effectiveReviewedAt && (
                <div className="pt-2 border-t border-warning/30 text-on-surface flex flex-col gap-0.5">
                  <span className="font-label text-label-sm text-on-success-bg flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    Ditinjau pada {formatDateShort(effectiveReviewedAt)} {formatTimeOnly(effectiveReviewedAt, tz)}
                  </span>
                  {effectiveReviewNote && (
                    <p className="font-body text-body-sm text-on-surface-muted">
                      Catatan: {effectiveReviewNote}
                    </p>
                  )}
                </div>
              )}

              {canReview && effectiveNeedsReview && (
                <div className="pt-2 border-t border-warning/30">
                  <Textarea
                    label="Catatan Tinjauan HRD (Opsional)"
                    placeholder="Contoh: Koordinat sesuai surat tugas lapangan, disetujui."
                    rows={2}
                    maxLength={500}
                    value={reviewNote}
                    onChange={(e) => setReviewNote(e.target.value)}
                  />
                </div>
              )}
            </div>
          )}

          {photoState.error && (
            <div className="p-3 rounded border border-error/30 bg-error-bg text-on-error-bg font-body text-body-sm">
              {photoState.error}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Clock In Card */}
            <div className="border border-border rounded-md p-3.5 bg-surface-card flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="font-label text-label-md text-on-surface flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-accent" />
                  Absen Masuk
                </span>
                <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                  {formatTimeOnly(attendance.clock_in_at, tz)}
                </span>
              </div>

              <div className="aspect-[4/3] rounded border border-border bg-surface-muted overflow-hidden flex items-center justify-center">
                {photoState.loading ? (
                  <div className="flex flex-col items-center gap-2 text-outline">
                    <div className="w-6 h-6 rounded-full border-2 border-accent border-t-transparent animate-spin" />
                    <span className="font-label text-label-sm">Memuat foto...</span>
                  </div>
                ) : photoState.inUrl ? (
                  <img
                    src={photoState.inUrl}
                    alt={`Selfie masuk ${attendance.employee?.full_name ?? ''}`}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-1.5 text-outline p-4 text-center">
                    <Camera className="w-6 h-6 opacity-50" />
                    <span className="font-body text-body-sm">Tidak ada foto absen masuk</span>
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-1 text-body-sm text-outline font-body">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" /> Jarak ke site
                  </span>
                  <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                    {attendance.clock_in_distance_m !== null ? `${Math.round(attendance.clock_in_distance_m)} m` : '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Akurasi GPS</span>
                  <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                    {attendance.clock_in_accuracy_m !== null ? `±${Math.round(attendance.clock_in_accuracy_m)} m` : '—'}
                  </span>
                </div>
                {attendance.clock_in_lat !== null && attendance.clock_in_lng !== null && (
                  <span className="font-mono text-mono-sm text-outline tabular-nums">
                    {attendance.clock_in_lat.toFixed(6)}, {attendance.clock_in_lng.toFixed(6)}
                  </span>
                )}
                {attendance.clock_in_notes && (
                  <div className="mt-1.5 pt-1.5 border-t border-border">
                    <span className="font-label text-label-sm text-outline block">Catatan Masuk</span>
                    <p className="text-on-surface mt-0.5">{attendance.clock_in_notes}</p>
                  </div>
                )}
              </div>
            </div>

            {/* Clock Out Card */}
            <div className="border border-border rounded-md p-3.5 bg-surface-card flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="font-label text-label-md text-on-surface flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-success" />
                  Absen Pulang
                </span>
                <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                  {formatTimeOnly(attendance.clock_out_at, tz)}
                </span>
              </div>

              <div className="aspect-[4/3] rounded border border-border bg-surface-muted overflow-hidden flex items-center justify-center">
                {photoState.loading ? (
                  <div className="flex flex-col items-center gap-2 text-outline">
                    <div className="w-6 h-6 rounded-full border-2 border-accent border-t-transparent animate-spin" />
                    <span className="font-label text-label-sm">Memuat foto...</span>
                  </div>
                ) : photoState.outUrl ? (
                  <img
                    src={photoState.outUrl}
                    alt={`Selfie pulang ${attendance.employee?.full_name ?? ''}`}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-1.5 text-outline p-4 text-center">
                    <Camera className="w-6 h-6 opacity-50" />
                    <span className="font-body text-body-sm">Belum ada foto absen pulang</span>
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-1 text-body-sm text-outline font-body">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" /> Jarak ke site
                  </span>
                  <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                    {attendance.clock_out_distance_m !== null ? `${Math.round(attendance.clock_out_distance_m)} m` : '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Akurasi GPS</span>
                  <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                    {attendance.clock_out_accuracy_m !== null ? `±${Math.round(attendance.clock_out_accuracy_m)} m` : '—'}
                  </span>
                </div>
                {attendance.clock_out_lat !== null && attendance.clock_out_lng !== null && (
                  <span className="font-mono text-mono-sm text-outline tabular-nums">
                    {attendance.clock_out_lat.toFixed(6)}, {attendance.clock_out_lng.toFixed(6)}
                  </span>
                )}
                {attendance.clock_out_notes && (
                  <div className="mt-1.5 pt-1.5 border-t border-border">
                    <span className="font-label text-label-sm text-outline block">Catatan Pulang</span>
                    <p className="text-on-surface mt-0.5">{attendance.clock_out_notes}</p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {attendance.correction_reason ? (
            <div className="p-3 rounded border border-accent/30 bg-accent-bg/40 text-body-sm">
              <span className="font-label text-label-md text-on-accent-bg block mb-1">
                Alasan Koreksi Admin
              </span>
              <p className="text-on-surface">{attendance.correction_reason}</p>
            </div>
          ) : !attendance.clock_in_notes && !attendance.clock_out_notes && attendance.notes ? (
            <div className="p-3 rounded border border-border bg-surface text-body-sm">
              <span className="font-label text-label-md text-on-surface block mb-1">Catatan</span>
              <p className="text-on-surface-muted">{attendance.notes}</p>
            </div>
          ) : null}

          {photoState.expiresIn && (
            <p className="font-body text-body-sm text-outline">
              Tautan gambar bersifat sementara dan berlaku selama {Math.round(photoState.expiresIn / 60)} menit.
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}
