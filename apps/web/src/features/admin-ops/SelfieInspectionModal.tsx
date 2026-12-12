import { useEffect, useState } from 'react';
import { Camera, Clock, MapPin, ShieldAlert } from 'lucide-react';
import { DEFAULT_TIMEZONE, STORAGE_BUCKETS, type Region } from '@hris/shared';
import { Badge, Button, Modal } from '@/components/ui';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import {
  formatAttendanceStatusLabel,
  formatDateShort,
  formatEmployeeIdentityCode,
  formatPositionLabel,
  formatTimeOnly,
} from './format';
import { ATTENDANCE_STATUS_BADGE_VARIANT, type AttendanceWithRelations, type SignedUrlResponse } from './types';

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
  const [photoState, setPhotoState] = useState<SignedPhotoState>({
    inUrl: null,
    outUrl: null,
    expiresIn: null,
    loading: false,
    error: null,
  });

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
      try {
        const isDirectUrl = (val: string) => /^https?:\/\//i.test(val) || val.startsWith('/');
        const [inRes, outRes] = await Promise.all([
          inPath
            ? isDirectUrl(inPath)
              ? Promise.resolve({ signed_url: inPath, expires_in: 0 })
              : apiClient.post<SignedUrlResponse>('/storage/signed-url', {
                  bucket: STORAGE_BUCKETS.attendancePhotos,
                  path: inPath,
                })
            : Promise.resolve(null),
          outPath
            ? isDirectUrl(outPath)
              ? Promise.resolve({ signed_url: outPath, expires_in: 0 })
              : apiClient.post<SignedUrlResponse>('/storage/signed-url', {
                  bucket: STORAGE_BUCKETS.attendancePhotos,
                  path: outPath,
                })
            : Promise.resolve(null),
        ]);

        if (!cancelled) {
          setPhotoState({
            inUrl: inRes?.signed_url ?? null,
            outUrl: outRes?.signed_url ?? null,
            expiresIn: inRes?.expires_in ?? outRes?.expires_in ?? null,
            loading: false,
            error: null,
          });
        }
      } catch (err) {
        if (!cancelled) {
          const message =
            err instanceof ApiClientError
              ? err.message
              : 'Gagal memuat signed URL foto selfie.';
          setPhotoState({ inUrl: null, outUrl: null, expiresIn: null, loading: false, error: message });
        }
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
      onClose={onClose}
      size="lg"
      title="Inspeksi Foto Selfie & Lokasi Absensi"
      description={
        attendance
          ? `${attendance.employee?.full_name ?? 'Karyawan'} (${formatEmployeeIdentityCode(attendance.employee, '-')}${attendance.employee?.position ? ` · ${formatPositionLabel(attendance.employee.position)}` : ''}) • ${formatDateShort(attendance.attendance_date)}`
          : undefined
      }
      footer={
        <Button variant="secondary" data-testid="modal-selfie-close-btn" onClick={onClose}>
          Tutup
        </Button>
      }
    >
      {attendance && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded bg-surface border border-border">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={ATTENDANCE_STATUS_BADGE_VARIANT[attendance.status]} dot>
                {formatAttendanceStatusLabel(attendance.status, attendance.late_minutes)}
              </Badge>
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
              </div>
            </div>
          </div>

          {attendance.notes && (
            <div className="p-3 rounded border border-border bg-surface text-body-sm">
              <span className="font-label text-label-md text-on-surface block mb-1">Catatan</span>
              <p className="text-on-surface-muted">{attendance.notes}</p>
            </div>
          )}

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
