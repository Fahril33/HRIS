import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Loader2, RotateCcw, Upload, X } from 'lucide-react';
import { Badge, Button, Modal, useToast } from '@/components/ui';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import {
  parseEmployeeImportFile,
  type EmployeeImportPreview,
} from './employeeImportPreview';
import { downloadBlob } from './format';

const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

export interface EmployeeImportRowError {
  row: number;
  identifier: string | null;
  message: string;
}

export interface EmployeeImportResult {
  total_rows: number;
  success_count: number;
  failed_count: number;
  errors: EmployeeImportRowError[];
}

export interface BulkImportModalProps {
  open: boolean;
  onClose: () => void;
}

export function BulkImportModal({ open, onClose }: BulkImportModalProps) {
  const toast = useToast();
  const queryClient = useQueryClient();

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [preview, setPreview] = useState<EmployeeImportPreview | null>(null);
  const [isParsingPreview, setIsParsingPreview] = useState(false);
  const [result, setResult] = useState<EmployeeImportResult | null>(null);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const dragCounterRef = useRef(0);
  const parseSeqRef = useRef(0);

  const resetState = () => {
    parseSeqRef.current += 1;
    setSelectedFile(null);
    setFileError(null);
    setPreview(null);
    setIsParsingPreview(false);
    setResult(null);
    setIsDragging(false);
    dragCounterRef.current = 0;
  };

  const handleClose = () => {
    if (importMutation.isPending) return;
    resetState();
    onClose();
  };

  const handleDownloadTemplate = async () => {
    if (downloadingTemplate) return;
    setDownloadingTemplate(true);
    try {
      const { createEmployeeImportTemplateBlob } = await import('@/features/documents/payrollReports');
      const blob = await createEmployeeImportTemplateBlob();
      downloadBlob(blob, 'template-import-karyawan.xlsx');
      toast.success('Template berhasil diunduh', 'template-import-karyawan.xlsx');
    } catch (err) {
      toast.error(
        'Gagal mengunduh template',
        err instanceof Error ? err.message : 'Coba ulangi kembali.',
      );
    } finally {
      setDownloadingTemplate(false);
    }
  };

  const validateAndSelectFile = (file: File | undefined) => {
    if (!file) return;
    setResult(null);
    setPreview(null);
    if (!file.name.toLowerCase().endsWith('.xlsx')) {
      parseSeqRef.current += 1;
      setSelectedFile(null);
      setIsParsingPreview(false);
      setFileError('Format berkas tidak didukung. Gunakan file Excel (.xlsx).');
      return;
    }
    if (file.size > MAX_IMPORT_BYTES) {
      parseSeqRef.current += 1;
      setSelectedFile(null);
      setIsParsingPreview(false);
      setFileError('Ukuran berkas melebihi batas maksimal 5 MB.');
      return;
    }
    setFileError(null);
    setSelectedFile(file);

    const seq = ++parseSeqRef.current;
    setIsParsingPreview(true);
    void parseEmployeeImportFile(file)
      .then((parsed) => {
        if (parseSeqRef.current !== seq) return;
        setPreview(parsed);
        if (parsed.missingRequiredHeaders.length > 0) {
          setFileError(
            `Header wajib tidak ditemukan: ${parsed.missingRequiredHeaders.join(', ')}. Gunakan template standar .xlsx.`,
          );
        }
      })
      .catch(() => {
        if (parseSeqRef.current !== seq) return;
        setPreview(null);
        setFileError('Berkas Excel tidak dapat dibaca atau rusak. Pastikan format .xlsx valid.');
      })
      .finally(() => {
        if (parseSeqRef.current === seq) {
          setIsParsingPreview(false);
        }
      });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    validateAndSelectFile(file);
  };

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (importMutation.isPending) return;
    dragCounterRef.current += 1;
    setIsDragging(true);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!importMutation.isPending && e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy';
    }
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
    if (dragCounterRef.current === 0) {
      setIsDragging(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current = 0;
    setIsDragging(false);
    if (importMutation.isPending) return;
    const droppedFile = e.dataTransfer.files?.[0];
    validateAndSelectFile(droppedFile);
  };

  const importMutation = useMutation({
    mutationFn: async () => {
      if (!selectedFile) {
        throw new Error('Pilih file Excel (.xlsx) terlebih dahulu.');
      }
      const formData = new FormData();
      formData.append('file', selectedFile);

      return apiClient.post<EmployeeImportResult>('/employees/import', formData, {
        criticalOperation: 'mutation',
        timeoutMs: 30_000,
      });
    },
    onSuccess: (res) => {
      setResult(res);
      if (res.failed_count > 0 && res.success_count === 0) {
        toast.warning(
          'Import selesai dengan kesalahan',
          `0 berhasil, ${res.failed_count} gagal dari ${res.total_rows} baris.`,
        );
      } else {
        toast.success(
          'Import karyawan selesai',
          `${res.success_count} berhasil${res.failed_count > 0 ? `, ${res.failed_count} gagal` : ''} dari ${res.total_rows} baris.`,
        );
      }
      void queryClient.invalidateQueries({ queryKey: ['employees'] });
    },
    onError: (err) => {
      toast.error(
        'Import gagal',
        err instanceof ApiClientError ? err.message : 'Gagal mengimpor data karyawan.',
      );
    },
  });

  const canStartImport =
    Boolean(selectedFile) &&
    !isParsingPreview &&
    !fileError &&
    Boolean(preview) &&
    preview!.missingRequiredHeaders.length === 0 &&
    preview!.validCount > 0;

  return (
    <Modal
      open={open}
      onClose={handleClose}
      preventClose={importMutation.isPending}
      size="xl"
      title="Import Massal Karyawan (.xlsx)"
      description="Unggah berkas Excel (.xlsx, maks. 5 MB) dengan sheet EMPLOYEES. Sistem memeriksa kecocokan template dan isi data sebelum import."
      footer={
        <div className="w-full flex items-center justify-between gap-2">
          <div>
            {(selectedFile || result || fileError) && (
              <Button
                variant="outline"
                size="sm"
                data-testid="employee-import-reupload-btn"
                disabled={importMutation.isPending}
                leftIcon={<RotateCcw className="w-4 h-4" />}
                onClick={resetState}
              >
                Upload Ulang
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <Button variant="secondary" disabled={importMutation.isPending} onClick={handleClose}>
              {result ? 'Tutup' : 'Batal'}
            </Button>
            {!result && (
              <Button
                variant="primary"
                data-testid="employee-import-submit-btn"
                disabled={!canStartImport}
                loading={importMutation.isPending}
                onClick={() => {
                  if (importMutation.isPending || !canStartImport) return;
                  importMutation.mutate();
                }}
              >
                {preview && preview.validCount > 0
                  ? `Mulai Import (${preview.validCount})`
                  : 'Mulai Import'}
              </Button>
            )}
          </div>
        </div>
      }
    >
      <div
        className="relative flex flex-col gap-4"
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {isDragging && ((preview && preview.missingRequiredHeaders.length === 0) || result) && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-30 rounded-md border-2 border-dashed border-accent bg-accent-bg/90 flex flex-col items-center justify-center gap-2 text-center p-4"
          >
            <div className="w-11 h-11 rounded-full bg-accent text-on-accent flex items-center justify-center">
              <Upload className="w-5 h-5" />
            </div>
            <span className="font-title text-title-sm text-on-accent-bg">
              Lepaskan berkas .xlsx untuk mengganti data
            </span>
          </div>
        )}
        {!(preview && preview.missingRequiredHeaders.length === 0) && !result && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded border border-border bg-surface">
              <div className="flex items-center gap-2.5">
                <FileSpreadsheet className="w-5 h-5 text-accent shrink-0" />
                <div className="flex flex-col">
                  <span className="font-label text-label-md text-on-surface">
                    Template Excel Standar (Sheet: EMPLOYEES)
                  </span>
                  <ul className="font-body text-body-sm text-outline list-disc pl-4 space-y-0.5 mt-0.5">
                    <li>
                      <strong className="font-label text-on-surface">Wajib:</strong> Nama Lengkap &amp; Email.
                    </li>
                    <li>
                      <strong className="font-label text-on-surface">Opsional:</strong> NIK, Kode Karyawan, Telepon, Role, Satker, Jabatan, Shift, Tanggal Masuk, Password (min. 8 karakter; dikosongkan = acak otomatis).
                    </li>
                  </ul>
                </div>
              </div>
              <Button
                variant="outline"
                size="sm"
                data-testid="employee-import-template-btn"
                loading={downloadingTemplate}
                leftIcon={<Download className="w-4 h-4" />}
                onClick={() => void handleDownloadTemplate()}
              >
                Unduh Template .xlsx
              </Button>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="font-label text-label-md text-on-surface">
                Unggah Berkas Excel (.xlsx, maks. 5 MB)
              </span>
              <div
                data-testid="employee-import-dropzone"
                className={`relative flex flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed px-4 py-8 text-center transition-colors ${
                  isDragging
                    ? 'border-accent bg-accent-bg/70'
                    : selectedFile
                      ? 'border-success/50 bg-success-bg/30'
                      : 'border-border bg-surface-card hover:border-accent hover:bg-surface/60'
                } ${importMutation.isPending ? 'opacity-60 pointer-events-none' : ''}`}
              >
                {selectedFile ? (
                  <div className="relative z-10 flex items-center gap-3 max-w-full">
                    <FileSpreadsheet className="w-8 h-8 text-success shrink-0" aria-hidden="true" />
                    <div className="flex flex-col text-left min-w-0">
                      <span className="font-label text-label-md text-on-surface-card truncate">
                        {selectedFile.name}
                      </span>
                      <span className="font-mono text-[12px] text-outline tabular-nums">
                        {(selectedFile.size / 1024).toFixed(1)} KB · Siap diimpor
                      </span>
                    </div>
                    <button
                      type="button"
                      aria-label="Hapus berkas terpilih"
                      title="Ganti atau hapus berkas"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        resetState();
                      }}
                      className="p-1.5 rounded-full text-outline hover:text-error hover:bg-error-bg cursor-pointer shrink-0"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                ) : (
                  <>
                    <div
                      className={`w-11 h-11 rounded-full flex items-center justify-center ${
                        isDragging ? 'bg-accent text-on-accent' : 'bg-surface-muted text-on-surface-muted'
                      }`}
                    >
                      <Upload className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <span className="font-label text-label-md text-on-surface-card">
                        {isDragging
                          ? 'Lepaskan berkas .xlsx di sini'
                          : 'Seret & letakkan berkas .xlsx di sini'}
                      </span>
                      <span className="font-body text-body-sm text-outline">
                        atau <span className="text-accent font-label">klik untuk memilih berkas</span> dari perangkat (maks. 5 MB)
                      </span>
                    </div>
                  </>
                )}
                <input
                  type="file"
                  disabled={importMutation.isPending}
                  accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  data-testid="employee-import-file-input"
                  aria-label="Pilih berkas Excel karyawan"
                  onChange={handleFileChange}
                  className={`absolute inset-0 opacity-0 cursor-pointer ${selectedFile ? 'pointer-events-none' : ''}`}
                />
              </div>
            </div>
          </>
        )}

        {fileError && (
          <div className="p-3 rounded border border-error/30 bg-error-bg text-on-error-bg font-body text-body-sm flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{fileError}</span>
          </div>
        )}

        {isParsingPreview && (
          <div className="p-4 rounded border border-border bg-surface flex items-center justify-center gap-2 text-body-sm text-outline">
            <Loader2 className="w-4 h-4 animate-spin text-accent" aria-hidden="true" />
            <span>Memeriksa kecocokan template dan isi berkas...</span>
          </div>
        )}

        {preview && !result && preview.missingRequiredHeaders.length === 0 && (
          <div className="flex flex-col gap-2.5" data-testid="employee-import-preview">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant={preview.hasStandardSheetName ? 'success' : 'warning'} size="sm">
                  Sheet: {preview.sheetName}
                </Badge>
                <Badge variant="default" size="sm" className="tabular-nums">
                  Total: {preview.totalRows} baris
                </Badge>
                <Badge variant="success" size="sm" className="tabular-nums">
                  Valid: {preview.validCount}
                </Badge>
                {preview.invalidCount > 0 && (
                  <Badge variant="error" size="sm" className="tabular-nums">
                    Bermasalah: {preview.invalidCount}
                  </Badge>
                )}
              </div>
              {preview.unknownColumns.length > 0 && (
                <span className="font-body text-[12px] text-on-warning-bg">
                  Kolom diabaikan: {preview.unknownColumns.join(', ')}
                </span>
              )}
            </div>

            {preview.rows.length === 0 ? (
              <div className="p-4 rounded border border-border bg-surface text-center font-body text-body-sm text-outline">
                Template cocok, namun belum ada baris data karyawan di bawah header.
              </div>
            ) : (
              <div className="max-h-[55vh] overflow-auto border border-border rounded">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-surface-muted border-b border-border sticky top-0 z-10">
                    <tr>
                      <th className="px-2.5 py-2 font-label text-label-sm text-on-surface-muted whitespace-nowrap">
                        No
                      </th>
                      <th className="px-2.5 py-2 font-label text-label-sm text-on-surface-muted whitespace-nowrap">
                        Status
                      </th>
                      <th className="px-2.5 py-2 font-label text-label-sm text-on-surface-muted whitespace-nowrap">
                        Nama &amp; Email
                      </th>
                      <th className="px-2.5 py-2 font-label text-label-sm text-on-surface-muted whitespace-nowrap">
                        NIK / Kode
                      </th>
                      <th className="px-2.5 py-2 font-label text-label-sm text-on-surface-muted whitespace-nowrap">
                        Satker / Jabatan / Shift
                      </th>
                      <th className="px-2.5 py-2 font-label text-label-sm text-on-surface-muted whitespace-nowrap">
                        Tgl Masuk
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border bg-surface-card">
                    {preview.rows.map((r, idx) => (
                      <tr
                        key={r.rowNumber}
                        className={r.isValid ? 'hover:bg-surface/60' : 'bg-error-bg/40'}
                      >
                        <td
                          title={`Baris ${r.rowNumber} pada Excel`}
                          className="px-2.5 py-2 font-mono text-[12px] text-outline tabular-nums align-top"
                        >
                          {idx + 1}
                        </td>
                        <td className="px-2.5 py-2 align-top whitespace-nowrap">
                          {r.isValid ? (
                            <Badge variant="success" size="sm">Valid</Badge>
                          ) : (
                            <Badge variant="error" size="sm">Cek Data</Badge>
                          )}
                        </td>
                        <td className="px-2.5 py-2 align-top min-w-[170px] max-w-[230px]">
                          <div className="font-label text-label-sm text-on-surface-card truncate">
                            {r.fullName || '—'}
                          </div>
                          <div className="font-mono text-[11px] text-outline truncate">
                            {r.email || '—'}
                          </div>
                          {r.issues.length > 0 && (
                            <div className="mt-1 font-body text-[11px] text-on-error-bg space-y-0.5">
                              {r.issues.map((issue, idx) => (
                                <div key={idx}>• {issue}</div>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="px-2.5 py-2 align-top font-mono text-[11px] text-on-surface-muted whitespace-nowrap">
                          <div>{r.nik || '—'}</div>
                          <div className="text-outline">{r.employeeCode || '—'}</div>
                        </td>
                        <td className="px-2.5 py-2 align-top font-body text-[12px] text-on-surface-muted whitespace-nowrap">
                          {[r.satker, r.position, r.shift].filter(Boolean).join(' · ') || '—'}
                        </td>
                        <td className="px-2.5 py-2 align-top font-mono text-[11px] text-outline whitespace-nowrap tabular-nums">
                          {r.joinDate || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {result && (
          <div className="flex flex-col gap-3" data-testid="employee-import-result">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="default">Total: {result.total_rows} baris</Badge>
              <Badge variant="success">Berhasil: {result.success_count}</Badge>
              {result.failed_count > 0 && (
                <Badge variant="error">Gagal: {result.failed_count}</Badge>
              )}
            </div>

            {result.errors.length === 0 ? (
              <div className="flex items-center gap-2 p-3 rounded border border-success/30 bg-success-bg/50 text-on-success-bg font-body text-body-sm">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Seluruh {result.success_count} baris karyawan berhasil diimpor.</span>
              </div>
            ) : (
              <div className="max-h-72 overflow-auto border border-border rounded">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-surface-muted border-b border-border sticky top-0">
                    <tr>
                      <th className="px-3 py-2 font-label text-label-sm text-on-surface-muted">
                        Baris
                      </th>
                      <th className="px-3 py-2 font-label text-label-sm text-on-surface-muted">
                        Identitas
                      </th>
                      <th className="px-3 py-2 font-label text-label-sm text-on-surface-muted">
                        Alasan Gagal
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {result.errors.map((errItem, idx) => (
                      <tr key={`${errItem.row}-${idx}`}>
                        <td className="px-3 py-2 font-mono text-mono-sm text-outline">
                          {errItem.row}
                        </td>
                        <td className="px-3 py-2 font-mono text-mono-sm text-on-surface">
                          {errItem.identifier ?? '—'}
                        </td>
                        <td className="px-3 py-2 font-body text-body-sm text-on-error-bg">
                          <span className="inline-flex items-start gap-1">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>{errItem.message}</span>
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
