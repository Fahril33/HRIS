import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { Badge, Button, Modal, useToast } from '@/components/ui';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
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

async function createEmployeeImportTemplateBlob(): Promise<Blob> {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  // Sheet name MUST be EMPLOYEES to match hris-attendance-api/internal/modules/employee/import.go
  const ws = wb.addWorksheet('EMPLOYEES');

  ws.columns = [
    { header: 'NIK', key: 'nik', width: 20 },
    { header: 'Kode Karyawan', key: 'employee_code', width: 16 },
    { header: 'Nama Lengkap', key: 'full_name', width: 24 },
    { header: 'Email', key: 'email', width: 26 },
    { header: 'Telepon', key: 'phone', width: 16 },
    { header: 'Role', key: 'role', width: 14 },
    { header: 'Satker', key: 'satker', width: 18 },
    { header: 'Jabatan', key: 'position', width: 18 },
    { header: 'Shift', key: 'shift', width: 16 },
    { header: 'Tanggal Masuk', key: 'join_date', width: 16 },
    { header: 'Password', key: 'password', width: 18 },
  ];

  ws.getRow(1).font = { bold: true };
  ws.addRow({
    nik: '7271010101950001',
    employee_code: 'PLU-001',
    full_name: 'Contoh Karyawan',
    email: 'contoh.karyawan@company.test',
    phone: '081234567890',
    role: 'EMPLOYEE',
    satker: 'PLU',
    position: 'SEC',
    shift: 'PAGI',
    join_date: new Date().toISOString().slice(0, 10),
    password: '',
  });

  const buffer = await wb.xlsx.writeBuffer();
  return new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

export function BulkImportModal({ open, onClose }: BulkImportModalProps) {
  const toast = useToast();
  const queryClient = useQueryClient();

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [result, setResult] = useState<EmployeeImportResult | null>(null);

  const resetState = () => {
    setSelectedFile(null);
    setFileError(null);
    setResult(null);
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  const handleDownloadTemplate = async () => {
    const blob = await createEmployeeImportTemplateBlob();
    downloadBlob(blob, 'template-import-karyawan.xlsx');
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setResult(null);
    if (!file.name.toLowerCase().endsWith('.xlsx')) {
      setSelectedFile(null);
      setFileError('Format berkas tidak didukung. Gunakan file Excel (.xlsx).');
      return;
    }
    if (file.size > MAX_IMPORT_BYTES) {
      setSelectedFile(null);
      setFileError('Ukuran berkas melebihi batas maksimal 5 MB.');
      return;
    }

    setFileError(null);
    setSelectedFile(file);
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

  return (
    <Modal
      open={open}
      onClose={handleClose}
      size="xl"
      title="Import Massal Karyawan (.xlsx)"
      description="Unggah berkas Excel (.xlsx, maks. 5 MB) dengan sheet EMPLOYEES. Mode partial success: baris valid tetap tersimpan meski ada baris gagal."
      footer={
        <>
          <Button variant="secondary" onClick={handleClose}>
            {result ? 'Tutup' : 'Batal'}
          </Button>
          {!result && (
            <Button
              variant="primary"
              data-testid="employee-import-submit-btn"
              disabled={!selectedFile}
              loading={importMutation.isPending}
              onClick={() => importMutation.mutate()}
            >
              Mulai Import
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
                Template Excel Standar (Sheet: EMPLOYEES)
              </span>
              <span className="font-body text-body-sm text-outline">
                Wajib: Nama Lengkap &amp; Email. Opsional: NIK, Kode Karyawan, Telepon, Role, Satker, Jabatan, Shift, Tanggal Masuk, Password (min. 8 karakter; dikosongkan = acak otomatis).
              </span>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            data-testid="employee-import-template-btn"
            leftIcon={<Download className="w-4 h-4" />}
            onClick={() => void handleDownloadTemplate()}
          >
            Unduh Template .xlsx
          </Button>
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="font-label text-label-md text-on-surface">
            Pilih Berkas Excel (.xlsx, maks. 5 MB)
          </span>
          <div className="relative flex items-center gap-2 rounded border border-dashed border-border bg-surface-card px-3 py-3 hover:border-accent transition-colors">
            <Upload className="w-4 h-4 text-outline shrink-0" />
            <span className="font-body text-body-sm text-on-surface-muted truncate">
              {selectedFile
                ? `${selectedFile.name} (${(selectedFile.size / 1024).toFixed(1)} KB)`
                : 'Klik untuk memilih berkas .xlsx...'}
            </span>
            <input
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              data-testid="employee-import-file-input"
              onChange={handleFileChange}
              className="absolute inset-0 opacity-0 cursor-pointer"
            />
          </div>
        </label>

        {fileError && (
          <div className="p-3 rounded border border-error/30 bg-error-bg text-on-error-bg font-body text-body-sm">
            {fileError}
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
