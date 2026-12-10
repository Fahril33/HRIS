import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react';
import type { BulkImportRowResult } from '@hris/shared';
import { Badge, Button, Input, Modal, useToast } from '@/components/ui';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import {
  createBulkImportTemplateBlob,
  parseEmployeeImportFile,
  type BulkImportParseResult,
} from './bulkImportParser';
import { downloadBlob } from './format';

export interface BulkImportModalProps {
  open: boolean;
  onClose: () => void;
}

export function BulkImportModal({ open, onClose }: BulkImportModalProps) {
  const toast = useToast();
  const queryClient = useQueryClient();

  const [fileName, setFileName] = useState('');
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<BulkImportParseResult | null>(null);
  const [defaultPassword, setDefaultPassword] = useState('');
  const [serverResults, setServerResults] = useState<BulkImportRowResult[] | null>(null);

  const resetState = () => {
    setFileName('');
    setParseError(null);
    setParsed(null);
    setDefaultPassword('');
    setServerResults(null);
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  const handleDownloadTemplate = async () => {
    const blob = await createBulkImportTemplateBlob();
    downloadBlob(blob, 'template-import-karyawan.xlsx');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setParseError(null);
    setServerResults(null);
    try {
      const result = await parseEmployeeImportFile(file);
      setParsed(result);
    } catch (err) {
      setParsed(null);
      setParseError(err instanceof Error ? err.message : 'Gagal membaca file');
    }
  };

  const importMutation = useMutation({
    mutationFn: async () => {
      if (!parsed || parsed.validRows.length === 0) {
        throw new Error('Tidak ada baris valid untuk diimpor');
      }
      return apiClient.post<BulkImportRowResult[]>(
        '/employees/bulk-import',
        {
          rows: parsed.validRows,
          ...(defaultPassword.trim() ? { default_password: defaultPassword.trim() } : {}),
        },
        { criticalOperation: 'mutation' },
      );
    },
    onSuccess: (results) => {
      setServerResults(results);
      const okCount = results.filter((r) => r.success).length;
      const failCount = results.length - okCount;
      toast.success(
        `Import selesai: ${okCount} berhasil${failCount > 0 ? `, ${failCount} gagal` : ''}`,
      );
      void queryClient.invalidateQueries({ queryKey: ['employees'] });
    },
    onError: (err) => {
      toast.error('Import gagal', err instanceof ApiClientError ? err.message : 'Gagal mengimpor data');
    },
  });

  const handleSubmit = () => {
    if (defaultPassword.trim() && defaultPassword.trim().length < 8) {
      toast.error('Password default tidak valid', 'Minimal 8 karakter atau kosongkan untuk acak.');
      return;
    }
    importMutation.mutate();
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      size="xl"
      title="Bulk Import Karyawan (Excel / CSV)"
      description="Unggah file .xlsx atau .csv untuk mendaftarkan banyak karyawan sekaligus. Baris akan divalidasi sebelum dikirim."
      footer={
        <>
          <Button variant="secondary" onClick={handleClose}>
            {serverResults ? 'Tutup' : 'Batal'}
          </Button>
          {!serverResults && (
            <Button
              variant="primary"
              disabled={!parsed || parsed.validRows.length === 0}
              loading={importMutation.isPending}
              onClick={handleSubmit}
            >
              Impor {parsed?.validRows.length ?? 0} Baris Valid
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded border border-border bg-surface">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-5 h-5 text-accent shrink-0" />
            <div className="flex flex-col">
              <span className="font-label text-label-md text-on-surface">
                Format Kolom Standar
              </span>
              <span className="font-body text-body-sm text-outline">
                employee_code, full_name, region_code, work_location_name, position, base_salary, contract_start, contract_end
              </span>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            leftIcon={<Download className="w-4 h-4" />}
            onClick={() => void handleDownloadTemplate()}
          >
            Unduh Template .xlsx
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
          <label className="flex flex-col gap-1.5">
            <span className="font-label text-label-md text-on-surface">
              Pilih File Excel (.xlsx) atau CSV (.csv)
            </span>
            <div className="relative flex items-center gap-2 rounded border border-dashed border-border bg-surface-card px-3 py-2.5 hover:border-accent">
              <Upload className="w-4 h-4 text-outline shrink-0" />
              <span className="font-body text-body-sm text-on-surface-muted truncate">
                {fileName || 'Klik untuk memilih berkas...'}
              </span>
              <input
                type="file"
                accept=".xlsx,.csv"
                onChange={(e) => void handleFileChange(e)}
                className="absolute inset-0 opacity-0 cursor-pointer"
              />
            </div>
          </label>

          <Input
            label="Password Awal Default (Opsional)"
            type="text"
            placeholder="Kosongkan agar dibuat acak otomatis"
            hint="Jika diisi, minimal 8 karakter untuk seluruh baris impor."
            value={defaultPassword}
            onChange={(e) => setDefaultPassword(e.target.value)}
          />
        </div>

        {parseError && (
          <div className="p-3 rounded border border-error/30 bg-error-bg text-on-error-bg font-body text-body-sm">
            {parseError}
          </div>
        )}

        {parsed && !serverResults && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="default">Total: {parsed.rows.length} baris</Badge>
              <Badge variant="success">Valid: {parsed.validRows.length}</Badge>
              {parsed.invalidCount > 0 && (
                <Badge variant="error">Tidak Valid: {parsed.invalidCount}</Badge>
              )}
            </div>

            <div className="max-h-72 overflow-auto border border-border rounded">
              <table className="w-full text-left border-collapse">
                <thead className="bg-surface-muted border-b border-border sticky top-0">
                  <tr>
                    <th className="px-3 py-2 font-label text-label-sm text-on-surface-muted">Baris</th>
                    <th className="px-3 py-2 font-label text-label-sm text-on-surface-muted">NIK</th>
                    <th className="px-3 py-2 font-label text-label-sm text-on-surface-muted">Nama</th>
                    <th className="px-3 py-2 font-label text-label-sm text-on-surface-muted">Wilayah</th>
                    <th className="px-3 py-2 font-label text-label-sm text-on-surface-muted">Site</th>
                    <th className="px-3 py-2 font-label text-label-sm text-on-surface-muted">Validasi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {parsed.rows.map((item) => {
                    const isValid = item.errors.length === 0;
                    return (
                      <tr key={item.rowNumber} className={isValid ? '' : 'bg-error-bg/40'}>
                        <td className="px-3 py-2 font-mono text-mono-sm text-outline">{item.rowNumber}</td>
                        <td className="px-3 py-2 font-mono text-mono-sm text-on-surface">
                          {item.data?.employee_code ?? (item.raw.employee_code || '—')}
                        </td>
                        <td className="px-3 py-2 font-body text-body-sm text-on-surface">
                          {item.data?.full_name ?? (item.raw.full_name || '—')}
                        </td>
                        <td className="px-3 py-2 font-mono text-mono-sm text-on-surface">
                          {item.data?.region_code ?? (item.raw.region_code || '—')}
                        </td>
                        <td className="px-3 py-2 font-body text-body-sm text-on-surface-muted">
                          {item.data?.work_location_name ?? (item.raw.work_location_name || '—')}
                        </td>
                        <td className="px-3 py-2">
                          {isValid ? (
                            <span className="inline-flex items-center gap-1 font-label text-label-sm text-on-success-bg">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Valid
                            </span>
                          ) : (
                            <span className="inline-flex items-start gap-1 font-body text-body-sm text-on-error-bg">
                              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span>{item.errors.join('; ')}</span>
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {serverResults && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <Badge variant="success">
                Berhasil: {serverResults.filter((r) => r.success).length}
              </Badge>
              <Badge variant="error">
                Gagal: {serverResults.filter((r) => !r.success).length}
              </Badge>
            </div>
            <div className="max-h-72 overflow-auto border border-border rounded">
              <table className="w-full text-left border-collapse">
                <thead className="bg-surface-muted border-b border-border sticky top-0">
                  <tr>
                    <th className="px-3 py-2 font-label text-label-sm text-on-surface-muted">#</th>
                    <th className="px-3 py-2 font-label text-label-sm text-on-surface-muted">NIK</th>
                    <th className="px-3 py-2 font-label text-label-sm text-on-surface-muted">Hasil Server</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {serverResults.map((res) => (
                    <tr key={`${res.row}-${res.employee_code}`}>
                      <td className="px-3 py-2 font-mono text-mono-sm text-outline">{res.row}</td>
                      <td className="px-3 py-2 font-mono text-mono-sm text-on-surface">{res.employee_code}</td>
                      <td className="px-3 py-2 font-body text-body-sm">
                        {res.success ? (
                          <span className="text-on-success-bg font-label text-label-sm">Berhasil didaftarkan</span>
                        ) : (
                          <span className="text-on-error-bg">{res.error ?? 'Gagal'}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
