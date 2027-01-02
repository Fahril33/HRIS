import { useEffect, useRef, useState, type ChangeEvent, type PointerEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Eraser, PenTool, Trash2, Upload } from 'lucide-react';
import type { PayslipSignatureSetting } from '@hris/shared';
import { Badge, Button, Input, useToast } from '@/components/ui';
import { stripInvisibleControlChars } from '@/core/auth/authSecurity';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';

const LOCAL_SIGNATURE_KEY = 'hris:global-payslip-signature:v1';
const SAFE_SIG_UPLOAD_MIMES = new Set(['image/png', 'image/webp']);
const SAFE_SIG_RASTER_DATA_URI_RE = /^data:image\/(png|jpeg|jpg|webp);base64,/i;

function isSafeSignatureSrc(src: string | null | undefined): src is string {
  if (!src) return false;
  const trimmed = src.trim();
  if (!trimmed || trimmed.startsWith('//')) return false;
  return SAFE_SIG_RASTER_DATA_URI_RE.test(trimmed) || /^(https?:\/\/|\/)/i.test(trimmed);
}

export interface LocalPayslipSignature {
  signer_name: string;
  signer_title: string;
  signature_url: string | null;
  updated_at?: string | null;
}

export function loadLocalPayslipSignature(): LocalPayslipSignature | null {
  try {
    const raw = localStorage.getItem(LOCAL_SIGNATURE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalPayslipSignature>;
    return {
      signer_name: typeof parsed.signer_name === 'string' ? parsed.signer_name : '',
      signer_title: typeof parsed.signer_title === 'string' ? parsed.signer_title : '',
      signature_url: isSafeSignatureSrc(parsed.signature_url) ? parsed.signature_url : null,
      updated_at: typeof parsed.updated_at === 'string' ? parsed.updated_at : null,
    };
  } catch {
    return null;
  }
}

function saveLocalPayslipSignature(data: LocalPayslipSignature | null) {
  try {
    if (!data) {
      localStorage.removeItem(LOCAL_SIGNATURE_KEY);
    } else {
      localStorage.setItem(LOCAL_SIGNATURE_KEY, JSON.stringify(data));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export interface PayslipSignaturePanelProps {
  onSaved?: (sig: LocalPayslipSignature) => void;
}

export function PayslipSignaturePanel({ onSaved }: PayslipSignaturePanelProps) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  const [signerName, setSignerName] = useState('');
  const [signerTitle, setSignerTitle] = useState('HRD / Bagian Keuangan');
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | null>(null);
  const [hasCanvasStrokes, setHasCanvasStrokes] = useState(false);
  const [isBackendAvailable, setIsBackendAvailable] = useState(true);
  const hydratedRef = useRef(false);

  const signatureQuery = useQuery({
    queryKey: ['settings', 'payslip-signature'],
    queryFn: async (): Promise<PayslipSignatureSetting | null> => {
      try {
        const res = await apiClient.get<PayslipSignatureSetting>('/settings/payslip-signature');
        setIsBackendAvailable(true);
        return res;
      } catch (err) {
        if (err instanceof ApiClientError && (err.status === 404 || err.status === 501)) {
          setIsBackendAvailable(false);
          return loadLocalPayslipSignature();
        }
        throw err;
      }
    },
    retry: false,
    staleTime: 60_000,
  });

  useEffect(() => {
    if (hydratedRef.current) return;
    const data = signatureQuery.data ?? loadLocalPayslipSignature();
    if (!data) return;
    hydratedRef.current = true;
    setSignerName(data.signer_name ?? '');
    setSignerTitle(data.signer_title || 'HRD / Bagian Keuangan');
    setSignatureDataUrl(isSafeSignatureSrc(data.signature_url) ? data.signature_url : null);
  }, [signatureQuery.data]);

  const getCanvasPoint = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    canvas.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const { x, y } = getCanvasPoint(e);
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    setHasCanvasStrokes(true);
  };

  const handlePointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const { x, y } = getCanvasPoint(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const canvas = canvasRef.current;
    if (canvas) {
      setSignatureDataUrl(canvas.toDataURL('image/png'));
    }
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    setHasCanvasStrokes(false);
    setSignatureDataUrl(null);
  };

  const handleUploadPng = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!SAFE_SIG_UPLOAD_MIMES.has(file.type.toLowerCase())) {
      toast.warning('Format tidak valid', 'Unggah file gambar PNG atau WebP transparan (bukan SVG).');
      return;
    }
    if (file.size > 500 * 1024) {
      toast.warning('Ukuran terlalu besar', 'Maksimal ukuran gambar tanda tangan 500 KB (PNG transparan).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        clearCanvas();
        setSignatureDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const cleanName =
        stripInvisibleControlChars(signerName).trim() || 'HRD / Bagian Keuangan';
      const cleanTitle =
        stripInvisibleControlChars(signerTitle).trim() || 'HRD / Bagian Keuangan';
      const safeSigUrl = isSafeSignatureSrc(signatureDataUrl) ? signatureDataUrl : null;
      const payload: LocalPayslipSignature = {
        signer_name: cleanName,
        signer_title: cleanTitle,
        signature_url: safeSigUrl,
        updated_at: new Date().toISOString(),
      };

      const formData = new FormData();
      formData.append('signer_name', payload.signer_name);
      formData.append('signer_title', payload.signer_title);
      if (safeSigUrl && SAFE_SIG_RASTER_DATA_URI_RE.test(safeSigUrl)) {
        const blobRes = await fetch(safeSigUrl);
        const pngBlob = await blobRes.blob();
        if (pngBlob.size > 500 * 1024) {
          throw new Error('Ukuran gambar tanda tangan melebihi batas maksimal 500 KB.');
        }
        formData.append('signature', pngBlob, 'signature.png');
      }

      try {
        const saved = await apiClient.post<PayslipSignatureSetting>(
          '/settings/payslip-signature',
          formData,
          { criticalOperation: 'mutation' },
        );
        setIsBackendAvailable(true);
        const syncedPayload: LocalPayslipSignature = {
          signer_name: saved?.signer_name || payload.signer_name,
          signer_title: saved?.signer_title || payload.signer_title,
          signature_url: isSafeSignatureSrc(saved?.signature_url)
            ? saved.signature_url
            : payload.signature_url,
          updated_at: saved?.updated_at || payload.updated_at,
        };
        saveLocalPayslipSignature(syncedPayload);
        return { payload: syncedPayload, syncedToServer: true };
      } catch (err) {
        if (err instanceof ApiClientError && (err.status === 404 || err.status === 501)) {
          setIsBackendAvailable(false);
          saveLocalPayslipSignature(payload);
          return { payload, syncedToServer: false };
        }
        throw err;
      }
    },
    onSuccess: ({ payload, syncedToServer }) => {
      void queryClient.invalidateQueries({ queryKey: ['settings', 'payslip-signature'] });
      onSaved?.(payload);
      if (syncedToServer) {
        toast.success('TTD Digital disimpan', 'Tanda tangan global akan otomatis tampil pada slip gaji PDF.');
      } else {
        toast.success(
          'TTD Digital tersimpan lokal',
          'Aktif untuk pratinjau cetak PDF lokal dan otomatis tersinkron saat endpoint BE Wave 7B live.',
        );
      }
    },
    onError: (err) => {
      toast.error(
        'Gagal menyimpan TTD Digital',
        err instanceof ApiClientError ? err.message : 'Terjadi kesalahan saat menyimpan.',
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      try {
        await apiClient.del('/settings/payslip-signature', { criticalOperation: 'mutation' });
      } catch (err) {
        if (!(err instanceof ApiClientError && (err.status === 404 || err.status === 501))) {
          throw err;
        }
      }
      saveLocalPayslipSignature(null);
    },
    onSuccess: () => {
      clearCanvas();
      setSignerName('');
      setSignerTitle('HRD / Bagian Keuangan');
      void queryClient.invalidateQueries({ queryKey: ['settings', 'payslip-signature'] });
      toast.success('TTD Digital dihapus');
    },
  });

  return (
    <div className="flex flex-col gap-4" data-testid="payslip-signature-panel">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <PenTool className="w-4 h-4 text-accent" aria-hidden="true" />
          <span className="font-label text-label-md text-on-surface-card">
            Tanda Tangan Digital Global Slip Gaji
          </span>
        </div>
        <Badge variant={isBackendAvailable ? 'success' : 'warning'} size="sm">
          {isBackendAvailable ? 'Tersinkron Server' : 'Mode Pratinjau Lokal (Siap BE Wave 7B)'}
        </Badge>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Input
          label="Nama Penandatangan"
          maxLength={120}
          placeholder="Contoh: Dewi Kartika, S.E."
          value={signerName}
          onChange={(e) => setSignerName(e.target.value)}
        />
        <Input
          label="Jabatan Penandatangan"
          maxLength={120}
          placeholder="Contoh: Manajer HRD & Keuangan"
          value={signerTitle}
          onChange={(e) => setSignerTitle(e.target.value)}
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="font-label text-label-sm text-on-surface">
              Gambar Tanda Tangan (Canvas)
            </span>
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1 font-label text-[11px] text-accent hover:underline cursor-pointer">
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                Upload PNG
                <input
                  type="file"
                  accept="image/png,image/webp"
                  onChange={handleUploadPng}
                  className="sr-only"
                />
              </label>
              <button
                type="button"
                onClick={clearCanvas}
                className="inline-flex items-center gap-1 font-label text-[11px] text-outline hover:text-error"
              >
                <Eraser className="w-3.5 h-3.5" aria-hidden="true" />
                Bersihkan
              </button>
            </div>
          </div>
          <canvas
            ref={canvasRef}
            width={420}
            height={160}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="w-full h-36 rounded-md border border-dashed border-border bg-white touch-none cursor-crosshair"
          />
          <p className="font-body text-[11px] text-outline">
            {hasCanvasStrokes
              ? 'Tanda tangan tergambar di canvas.'
              : 'Goreskan tanda tangan di area putih di atas atau unggah gambar PNG transparan.'}
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <span className="font-label text-label-sm text-on-surface">
            Pratinjau Blok Pengesahan Slip PDF
          </span>
          <div className="flex-1 min-h-36 rounded-md border border-border bg-white p-4 flex flex-col items-center justify-center text-center gap-1">
            <span className="text-[11px] text-outline">Disetujui oleh,</span>
            <div className="h-14 flex items-center justify-center">
              {isSafeSignatureSrc(signatureDataUrl) ? (
                <img
                  src={signatureDataUrl}
                  alt="Pratinjau TTD Digital"
                  className="max-h-14 max-w-[160px] object-contain"
                />
              ) : (
                <span className="text-[11px] italic text-outline/60">Belum ada gambar TTD</span>
              )}
            </div>
            <div className="w-40 border-b border-outline/40 my-0.5" />
            <span className="font-label text-[12px] text-on-surface-card">
              {signerName.trim() || 'HRD / Bagian Keuangan'}
            </span>
            <span className="font-body text-[11px] text-outline">
              {signerTitle.trim() || 'HRD / Bagian Keuangan'}
            </span>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={deleteMutation.isPending || (!signatureDataUrl && !signerName)}
          loading={deleteMutation.isPending}
          leftIcon={<Trash2 className="w-3.5 h-3.5 text-error" />}
          onClick={() => deleteMutation.mutate()}
        >
          Hapus TTD
        </Button>
        <Button
          type="button"
          variant="primary"
          size="md"
          data-testid="payslip-signature-save-btn"
          loading={saveMutation.isPending}
          leftIcon={<CheckCircle2 className="w-4 h-4" />}
          onClick={() => saveMutation.mutate()}
        >
          Simpan TTD Global
        </Button>
      </div>
    </div>
  );
}
