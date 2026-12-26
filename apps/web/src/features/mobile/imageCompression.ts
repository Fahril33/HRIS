export interface ImageCompressionOptions {
  /** Target maximum output file size in bytes (default: 1.5 MB, safely below 2 MB API limit). */
  maxBytes?: number;
  /** Maximum width or height in pixels (default: 1600px, safe for iOS Safari canvas limits). */
  maxDimension?: number;
  /** Maximum accepted raw input file size before aborting decode (default: 25 MB). */
  maxInputBytes?: number;
  /** Allow PDF files to pass through untouched (up to maxPdfBytes). */
  allowPdf?: boolean;
  /** Maximum PDF size in bytes when allowPdf is true (default: 2 MB). */
  maxPdfBytes?: number;
  /** Output MIME type (default: 'image/jpeg' for universal backend & PDF compatibility). */
  outputMimeType?: 'image/jpeg' | 'image/webp';
}

export interface ImageCompressionResult {
  file: File;
  originalSize: number;
  compressedSize: number;
  wasCompressed: boolean;
  width?: number;
  height?: number;
}

const DEFAULT_MAX_BYTES = Math.floor(1.5 * 1024 * 1024);
const DEFAULT_MAX_DIMENSION = 1600;
const DEFAULT_MAX_INPUT_BYTES = 25 * 1024 * 1024;
const DEFAULT_MAX_PDF_BYTES = 2 * 1024 * 1024;

const IMAGE_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'webp',
  'heic',
  'heif',
  'avif',
  'bmp',
  'gif',
]);

const HEIC_EXTENSIONS = new Set(['heic', 'heif']);
const HEIC_MIME_TYPES = new Set(['image/heic', 'image/heif', 'image/heic-sequence', 'image/heif-sequence']);

function getFileExtension(name: string): string {
  const parts = name.toLowerCase().split('.');
  return parts.length > 1 ? (parts[parts.length - 1] ?? '') : '';
}

function isPdfFile(file: File): boolean {
  const mime = file.type.toLowerCase();
  return mime === 'application/pdf' || getFileExtension(file.name) === 'pdf';
}

function isHeicFile(file: File): boolean {
  const mime = file.type.toLowerCase();
  return HEIC_MIME_TYPES.has(mime) || HEIC_EXTENSIONS.has(getFileExtension(file.name));
}

function isSupportedImageFile(file: File): boolean {
  const mime = file.type.toLowerCase();
  if (mime.startsWith('image/') && mime !== 'image/svg+xml') return true;
  // Android file managers occasionally supply an empty MIME type; fall back to extension.
  if (!mime || mime === 'application/octet-stream') {
    return IMAGE_EXTENSIONS.has(getFileExtension(file.name));
  }
  return false;
}

function replaceExtension(name: string, nextExt: string): string {
  const trimmed = name.trim() || 'foto';
  const dotIdx = trimmed.lastIndexOf('.');
  const base = dotIdx > 0 ? trimmed.slice(0, dotIdx) : trimmed;
  return `${base}.${nextExt}`;
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

interface DecodedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

async function decodeImage(file: File): Promise<DecodedImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: () => bitmap.close(),
        };
      }
      bitmap.close();
    } catch {
      // Fall through to HTMLImageElement decoder (some Safari/WebView builds reject bitmap options).
    }
  }

  const objectUrl = URL.createObjectURL(file);
  const img = new Image();
  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('decode_failed'));
      img.src = objectUrl;
    });
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }

  if (!img.naturalWidth || !img.naturalHeight) {
    URL.revokeObjectURL(objectUrl);
    throw new Error('decode_failed');
  }

  return {
    source: img,
    width: img.naturalWidth,
    height: img.naturalHeight,
    cleanup: () => URL.revokeObjectURL(objectUrl),
  };
}

/**
 * Compresses and normalizes images (PNG, JPEG, WebP, iPhone HEIC/HEIF, Android camera/screenshots)
 * into a size-bounded, universally accepted image file while keeping canvas RAM safe on iOS/Android.
 */
export async function compressImageFile(
  file: File,
  options: ImageCompressionOptions = {},
): Promise<ImageCompressionResult> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxDimension = options.maxDimension ?? DEFAULT_MAX_DIMENSION;
  const maxInputBytes = options.maxInputBytes ?? DEFAULT_MAX_INPUT_BYTES;
  const allowPdf = options.allowPdf ?? false;
  const maxPdfBytes = options.maxPdfBytes ?? DEFAULT_MAX_PDF_BYTES;
  const outputMimeType = options.outputMimeType ?? 'image/jpeg';
  const outputExt = outputMimeType === 'image/webp' ? 'webp' : 'jpg';

  if (file.size === 0) {
    throw new Error('Berkas kosong dan tidak dapat diunggah.');
  }

  if (isPdfFile(file)) {
    if (!allowPdf) {
      throw new Error('Format PDF tidak didukung pada kolom foto ini. Pilih gambar (JPG/PNG/WebP/HEIC).');
    }
    if (file.size > maxPdfBytes) {
      const maxMb = (maxPdfBytes / (1024 * 1024)).toFixed(0);
      throw new Error(`Ukuran berkas PDF maksimal ${maxMb} MB.`);
    }
    return {
      file,
      originalSize: file.size,
      compressedSize: file.size,
      wasCompressed: false,
    };
  }

  if (!isSupportedImageFile(file)) {
    throw new Error(
      allowPdf
        ? 'Format berkas tidak didukung. Gunakan gambar (JPG, PNG, WebP, HEIC) atau PDF.'
        : 'Format gambar tidak didukung. Gunakan JPG, PNG, WebP, atau foto kamera iPhone/Android.',
    );
  }

  if (file.size > maxInputBytes) {
    const maxInMb = Math.round(maxInputBytes / (1024 * 1024));
    throw new Error(`Ukuran gambar terlalu besar (maksimal ${maxInMb} MB sebelum kompresi).`);
  }

  let decoded: DecodedImage;
  try {
    decoded = await decodeImage(file);
  } catch {
    if (isHeicFile(file)) {
      throw new Error(
        'Format HEIC/HEIF dari iPhone belum didukung langsung oleh browser ini. Ubah ke JPG/PNG di galeri perangkat atau gunakan Safari.',
      );
    }
    throw new Error('Gambar tidak dapat dibaca atau rusak. Pilih foto lain.');
  }

  try {
    const srcW = decoded.width;
    const srcH = decoded.height;
    const mime = file.type.toLowerCase();
    const alreadyOptimal =
      mime === outputMimeType &&
      file.size <= Math.min(maxBytes, 200 * 1024) &&
      srcW <= maxDimension &&
      srcH <= maxDimension;

    if (alreadyOptimal) {
      return {
        file,
        originalSize: file.size,
        compressedSize: file.size,
        wasCompressed: false,
        width: srcW,
        height: srcH,
      };
    }

    const initialScale = Math.min(1, maxDimension / Math.max(srcW, srcH));
    let targetW = Math.max(1, Math.round(srcW * initialScale));
    let targetH = Math.max(1, Math.round(srcH * initialScale));

    const qualities = [0.84, 0.72, 0.6, 0.48, 0.36];
    let bestBlob: Blob | null = null;
    let bestW = targetW;
    let bestH = targetH;

    for (let round = 0; round < 4; round++) {
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      try {
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('Perangkat gagal memproses gambar.');
        }
        // Paint white background so transparent PNGs never turn black when encoded as JPEG.
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(decoded.source, 0, 0, targetW, targetH);

        for (const quality of qualities) {
          const blob = await canvasToBlob(canvas, outputMimeType, quality);
          if (!blob) continue;
          if (!bestBlob || blob.size < bestBlob.size) {
            bestBlob = blob;
            bestW = targetW;
            bestH = targetH;
          }
          if (blob.size <= maxBytes) {
            const compressedFile = new File([blob], replaceExtension(file.name, outputExt), {
              type: blob.type || outputMimeType,
              lastModified: Date.now(),
            });
            return {
              file: compressedFile,
              originalSize: file.size,
              compressedSize: compressedFile.size,
              wasCompressed: true,
              width: targetW,
              height: targetH,
            };
          }
        }
      } finally {
        // Release GPU/RAM backing buffer immediately (critical on iOS Safari & low-end Android).
        canvas.width = 0;
        canvas.height = 0;
      }

      if (Math.max(targetW, targetH) <= 480) break;
      targetW = Math.max(320, Math.round(targetW * 0.75));
      targetH = Math.max(240, Math.round(targetH * 0.75));
    }

    if (bestBlob && bestBlob.size <= maxBytes) {
      const compressedFile = new File([bestBlob], replaceExtension(file.name, outputExt), {
        type: bestBlob.type || outputMimeType,
        lastModified: Date.now(),
      });
      return {
        file: compressedFile,
        originalSize: file.size,
        compressedSize: compressedFile.size,
        wasCompressed: true,
        width: bestW,
        height: bestH,
      };
    }

    const limitMb = (maxBytes / (1024 * 1024)).toFixed(1).replace('.', ',');
    throw new Error(
      `Ukuran gambar setelah kompresi masih melebihi ${limitMb} MB. Coba pilih foto dengan resolusi lebih kecil.`,
    );
  } finally {
    decoded.cleanup();
  }
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
