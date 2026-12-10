import {
  PHOTO_MAX_BYTES,
  STORAGE_BUCKETS,
  buildAttendancePhotoPath,
} from '@hris/shared';
import { requireSupabase } from '@/lib/supabase';

export interface SelfieWatermarkData {
  dateTimeLabel: string;
  employeeName: string;
  employeeCode: string;
  siteName: string;
  lat: number;
  lng: number;
  accuracyM: number;
}

export interface CapturedSelfie {
  blob: Blob;
  dataUrl: string;
  ext: 'webp' | 'jpg';
  mimeType: 'image/webp' | 'image/jpeg';
  sizeBytes: number;
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: 'image/webp' | 'image/jpeg',
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Gagal membaca hasil gambar selfie'));
    reader.readAsDataURL(blob);
  });
}

function drawWatermarkedFrame(
  source: HTMLVideoElement,
  targetWidth: number,
  targetHeight: number,
  watermark: SelfieWatermarkData,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Perangkat tidak mendukung pemrosesan kanvas foto');
  }

  // Mirror front camera horizontally so selfie feels natural.
  ctx.save();
  ctx.translate(targetWidth, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(source, 0, 0, targetWidth, targetHeight);
  ctx.restore();

  // Watermark strip at bottom matching Stitch M2 preview.
  const barHeight = Math.max(54, Math.round(targetHeight * 0.145));
  const barY = targetHeight - barHeight;

  ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
  ctx.fillRect(0, barY, targetWidth, barHeight);

  // Accent top divider line (YN Cobalt Blue)
  ctx.fillStyle = '#0022B8';
  ctx.fillRect(0, barY, targetWidth, 2);

  const padX = Math.max(12, Math.round(targetWidth * 0.025));
  const titleSize = Math.max(12, Math.round(targetWidth * 0.022));
  const subSize = Math.max(10, Math.round(targetWidth * 0.0185));

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `600 ${titleSize}px "Plus Jakarta Sans", sans-serif`;
  ctx.textBaseline = 'top';
  ctx.fillText(
    `${watermark.dateTimeLabel} • ${watermark.employeeName} (${watermark.employeeCode})`,
    padX,
    barY + Math.round(barHeight * 0.16),
    targetWidth - padX * 2,
  );

  ctx.fillStyle = '#CBD5E1';
  ctx.font = `500 ${subSize}px "Spline Sans Mono", monospace`;
  ctx.fillText(
    `${watermark.siteName} • ${watermark.lat.toFixed(6)}, ${watermark.lng.toFixed(6)} (±${Math.round(watermark.accuracyM)}m)`,
    padX,
    barY + Math.round(barHeight * 0.56),
    targetWidth - padX * 2,
  );

  return canvas;
}

/**
 * Captures a frame from the live WebRTC video stream onto HTML5 Canvas,
 * stamps attendance metadata watermark, and iteratively compresses to <= 120 KB.
 */
export async function captureAndStampSelfie(
  videoEl: HTMLVideoElement,
  watermark: SelfieWatermarkData,
): Promise<CapturedSelfie> {
  const srcW = videoEl.videoWidth || 640;
  const srcH = videoEl.videoHeight || 480;

  // Start at a crisp mobile-friendly max width of 720px.
  const initialScale = srcW > 720 ? 720 / srcW : 1;
  let width = Math.max(320, Math.round(srcW * initialScale));
  let height = Math.max(240, Math.round(srcH * initialScale));

  const formatAttempts: Array<{ mimeType: 'image/webp' | 'image/jpeg'; ext: 'webp' | 'jpg'; qualities: number[] }> = [
    { mimeType: 'image/webp', ext: 'webp', qualities: [0.82, 0.7, 0.58, 0.45, 0.34] },
    { mimeType: 'image/jpeg', ext: 'jpg', qualities: [0.78, 0.64, 0.5, 0.38, 0.28] },
  ];

  for (let round = 0; round < 3; round++) {
    const canvas = drawWatermarkedFrame(videoEl, width, height, watermark);

    for (const format of formatAttempts) {
      for (const quality of format.qualities) {
        const blob = await canvasToBlob(canvas, format.mimeType, quality);
        if (!blob || blob.type !== format.mimeType) continue;
        if (blob.size <= PHOTO_MAX_BYTES) {
          const dataUrl = await blobToDataUrl(blob);
          return {
            blob,
            dataUrl,
            ext: format.ext,
            mimeType: format.mimeType,
            sizeBytes: blob.size,
          };
        }
      }
    }

    // Downscale further if even lowest quality exceeded 120 KB
    width = Math.max(280, Math.round(width * 0.78));
    height = Math.max(210, Math.round(height * 0.78));
  }

  throw new Error('Ukuran foto selfie melebihi batas 120 KB. Coba ambil ulang di pencahayaan lebih merata.');
}

/**
 * Uploads the compressed watermarked selfie directly to private bucket `attendance-photos`.
 */
export async function uploadAttendanceSelfie(
  userId: string,
  localDate: string,
  kind: 'in' | 'out',
  captured: CapturedSelfie,
): Promise<string> {
  const supabase = requireSupabase();
  const path = buildAttendancePhotoPath(userId, localDate, kind, captured.ext);

  const { error } = await supabase.storage
    .from(STORAGE_BUCKETS.attendancePhotos)
    .upload(path, captured.blob, {
      contentType: captured.mimeType,
      upsert: false,
    });

  if (error) {
    throw new Error(`Gagal mengunggah foto selfie: ${error.message}`);
  }

  return path;
}
