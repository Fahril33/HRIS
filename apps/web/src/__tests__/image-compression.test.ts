import { afterEach, describe, expect, it, vi } from 'vitest';
import { compressImageFile, formatFileSize } from '@/features/mobile/imageCompression';

function stubCanvasPipeline(options: {
  width: number;
  height: number;
  blobSizeForQuality?: (quality: number, canvasW: number) => number;
}) {
  const closedBitmaps: number[] = [];
  const canvasSizes: Array<{ w: number; h: number }> = [];
  const fillStyles: string[] = [];

  vi.stubGlobal(
    'createImageBitmap',
    vi.fn().mockResolvedValue({
      width: options.width,
      height: options.height,
      close: () => closedBitmaps.push(1),
    }),
  );

  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    canvasSizes.push({ w: this.width, h: this.height });
    return {
      set fillStyle(val: string) {
        fillStyles.push(val);
      },
      fillRect: vi.fn(),
      imageSmoothingEnabled: true,
      imageSmoothingQuality: 'high',
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D;
  });

  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
    this: HTMLCanvasElement,
    cb,
    type,
    quality,
  ) {
    const q = typeof quality === 'number' ? quality : 0.8;
    const size = options.blobSizeForQuality
      ? options.blobSizeForQuality(q, this.width)
      : Math.max(1024, Math.round(this.width * 100 * q));
    cb(new Blob([new Uint8Array(size)], { type: type ?? 'image/jpeg' }));
  });

  return { closedBitmaps, canvasSizes, fillStyles };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('compressImageFile — universal mobile & desktop image compression', () => {
  it('downscales a huge 10000x7379 PNG to <= 1600px JPEG with white background and releases bitmap', async () => {
    const { closedBitmaps, canvasSizes, fillStyles } = stubCanvasPipeline({
      width: 10_000,
      height: 7_379,
      blobSizeForQuality: (q) => Math.round(300_000 * q),
    });

    const hugePng = new File([new Uint8Array(6_305_419)], 'screenshot-large.png', {
      type: 'image/png',
    });

    const result = await compressImageFile(hugePng, {
      maxBytes: 1_500_000,
      maxDimension: 1600,
    });

    expect(result.wasCompressed).toBe(true);
    expect(result.file.name).toBe('screenshot-large.jpg');
    expect(result.file.type).toBe('image/jpeg');
    expect(result.width).toBe(1600);
    expect(result.height).toBe(1181);
    expect(result.compressedSize).toBeLessThanOrEqual(1_500_000);
    expect(canvasSizes[0]).toEqual({ w: 1600, h: 1181 });
    expect(fillStyles).toContain('#FFFFFF');
    expect(closedBitmaps.length).toBe(1);
  });

  it('handles Android WebP and empty-MIME camera JPEGs seamlessly', async () => {
    stubCanvasPipeline({
      width: 4000,
      height: 3000,
      blobSizeForQuality: () => 220_000,
    });

    const androidWebp = new File([new Uint8Array(3_200_000)], 'IMG_20261226.webp', {
      type: 'image/webp',
    });
    const webpRes = await compressImageFile(androidWebp);
    expect(webpRes.file.name).toBe('IMG_20261226.jpg');
    expect(webpRes.file.type).toBe('image/jpeg');
    expect(webpRes.width).toBe(1600);

    const emptyMimeJpg = new File([new Uint8Array(2_800_000)], 'PXL_20261226.JPG', {
      type: '',
    });
    const jpgRes = await compressImageFile(emptyMimeJpg);
    expect(jpgRes.file.name).toBe('PXL_20261226.jpg');
    expect(jpgRes.file.type).toBe('image/jpeg');
  });

  it('compresses iPhone HEIC when browser decodes natively (Safari) and gives clear guidance when unsupported', async () => {
    stubCanvasPipeline({
      width: 4032,
      height: 3024,
      blobSizeForQuality: () => 250_000,
    });

    const heicFile = new File([new Uint8Array(4_000_000)], 'IMG_0042.HEIC', {
      type: 'image/heic',
    });
    const safariRes = await compressImageFile(heicFile);
    expect(safariRes.wasCompressed).toBe(true);
    expect(safariRes.file.name).toBe('IMG_0042.jpg');
    expect(safariRes.file.type).toBe('image/jpeg');

    // Simulate non-Safari browser unable to decode HEIC
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('unsupported')));
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn().mockReturnValue('blob:mock'),
      revokeObjectURL: vi.fn(),
    });
    vi.stubGlobal(
      'Image',
      class {
        onerror: (() => void) | null = null;
        set src(_: string) {
          setTimeout(() => this.onerror?.(), 0);
        }
      },
    );

    await expect(compressImageFile(heicFile)).rejects.toThrow(/HEIC\/HEIF/i);
  });

  it('iteratively downscales dimensions if quality reduction alone still exceeds maxBytes', async () => {
    const { canvasSizes } = stubCanvasPipeline({
      width: 3200,
      height: 2400,
      // Exceeds 500 KB at 1600px, drops under 500 KB once downscaled to 1200px
      blobSizeForQuality: (_q, w) => (w >= 1600 ? 600_000 : 320_000),
    });

    const photo = new File([new Uint8Array(2_000_000)], 'detail.jpg', { type: 'image/jpeg' });
    const result = await compressImageFile(photo, { maxBytes: 500_000, maxDimension: 1600 });

    expect(canvasSizes.length).toBeGreaterThanOrEqual(2);
    expect(canvasSizes[0]?.w).toBe(1600);
    expect(canvasSizes[1]?.w).toBe(1200);
    expect(result.compressedSize).toBeLessThanOrEqual(500_000);
  });

  it('passes PDFs through untouched when allowPdf=true and rejects PDFs when allowPdf=false', async () => {
    const pdf = new File([new Uint8Array(50_000)], 'surat-dokter.pdf', {
      type: 'application/pdf',
    });

    const allowed = await compressImageFile(pdf, { allowPdf: true });
    expect(allowed.wasCompressed).toBe(false);
    expect(allowed.file).toBe(pdf);

    await expect(compressImageFile(pdf, { allowPdf: false })).rejects.toThrow(/PDF tidak didukung/i);
  });

  it('formats human-readable file sizes cleanly', () => {
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(180 * 1024)).toBe('180 KB');
    expect(formatFileSize(6_305_419)).toBe('6.01 MB');
  });
});
