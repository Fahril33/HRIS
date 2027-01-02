import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Briefcase, Edit3, Plus, Sparkles } from 'lucide-react';
import { PositionRequestSchema, type Position } from '@hris/shared';
import { Badge, Button, Card, CardContent, Input, Modal, QueryErrorState, Textarea, useToast } from '@/components/ui';
import { useAuth } from '@/core/auth/AuthContext';
import { apiClient } from '@/core/connection/apiClient';
import {
  clearFormDraft,
  hasFormDraft,
  loadFormDraft,
  saveFormDraft,
} from '@/core/storage/formDraftCache';
import { getErrorMessage } from '@/features/admin-hr/formatters';
import { generatePositionCode } from './codeGenerators';

export function PositionsTabPanel() {
  const { hasRole } = useAuth();
  const isSuperAdmin = hasRole('super_admin');
  const toast = useToast();
  const queryClient = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Position | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isActive, setIsActive] = useState(true);
  const posDraftKey = editing ? `modal:position:edit:${editing.id}` : 'modal:position:create';
  const posHydratedRef = useRef<string | null>(null);
  const posBaselineRef = useRef<string>('');

  useEffect(() => {
    if (!modalOpen || posHydratedRef.current !== posDraftKey) return;
    const payload = { code, name, description, isActive };
    if (JSON.stringify(payload) === posBaselineRef.current) {
      clearFormDraft(posDraftKey);
    } else {
      saveFormDraft(posDraftKey, payload);
    }
  }, [modalOpen, posDraftKey, code, name, description, isActive]);

  const {
    data: positions = [],
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ['positions'],
    queryFn: () => apiClient.get<Position[]>('/positions'),
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!code.trim()) {
        throw new Error('Kode jabatan wajib diisi.');
      }
      if (!name.trim()) {
        throw new Error('Nama jabatan wajib diisi.');
      }
      const parsed = PositionRequestSchema.parse({
        code: code.trim(),
        name: name.trim(),
        description: description.trim() || null,
        is_active: isActive,
      });
      if (editing) {
        return apiClient.put<Position>(`/positions/${editing.id}`, parsed);
      }
      return apiClient.post<Position>('/positions', parsed);
    },
    onSuccess: () => {
      clearFormDraft(posDraftKey);
      toast.success(editing ? 'Jabatan diperbarui' : 'Jabatan ditambahkan');
      setModalOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['positions'] });
    },
    onError: (err) => {
      toast.error('Gagal menyimpan jabatan', getErrorMessage(err, 'Periksa isian kode dan nama jabatan.'));
    },
  });

  const openCreate = () => {
    const key = 'modal:position:create';
    const base = { code: '', name: '', description: '', isActive: true };
    const restored = hasFormDraft(key) ? loadFormDraft(key, base) : base;
    setEditing(null);
    setCode(restored.code);
    setName(restored.name);
    setDescription(restored.description);
    setIsActive(restored.isActive);
    posBaselineRef.current = JSON.stringify(base);
    posHydratedRef.current = key;
    setModalOpen(true);
  };

  const openEdit = (pos: Position) => {
    const key = `modal:position:edit:${pos.id}`;
    const base = {
      code: pos.code,
      name: pos.name,
      description: pos.description ?? '',
      isActive: pos.is_active,
    };
    const restored = hasFormDraft(key) ? loadFormDraft(key, base) : base;
    setEditing(pos);
    setCode(restored.code);
    setName(restored.name);
    setDescription(restored.description);
    setIsActive(restored.isActive);
    posBaselineRef.current = JSON.stringify(base);
    posHydratedRef.current = key;
    setModalOpen(true);
  };

  return (
    <Card>
      <CardContent className="p-5 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-title text-title-md text-on-surface-card">Master Jabatan (Positions)</h2>
            <p className="font-body text-body-sm text-outline">
              Jabatan operasional (Security, Pengawas, Driver, Pramubakti, Tenaga Kebersihan, Petugas PTSP).
            </p>
          </div>
          {isSuperAdmin && (
            <Button variant="primary" size="sm" leftIcon={<Plus className="w-4 h-4" />} onClick={openCreate}>
              Tambah Jabatan
            </Button>
          )}
        </div>

        {isLoading ? (
          <div className="h-32 rounded bg-surface-muted animate-pulse" />
        ) : isError ? (
          <QueryErrorState
            title="Gagal memuat daftar jabatan"
            message={getErrorMessage(error, 'Data master jabatan tidak dapat diambil dari server.')}
            onRetry={() => void refetch()}
            isRetrying={isFetching}
          />
        ) : positions.length === 0 ? (
          <p className="font-body text-body-sm text-outline text-center py-8">
            Belum ada jabatan terdaftar.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {positions.map((pos) => (
              <div
                key={pos.id}
                className="rounded border border-border bg-surface p-3.5 flex items-start justify-between gap-3"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <Briefcase className="w-4 h-4 text-accent shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-label text-label-md text-on-surface truncate">{pos.name}</span>
                      <Badge variant={pos.is_active ? 'success' : 'muted'}>{pos.code}</Badge>
                    </div>
                    {pos.description && (
                      <p className="font-body text-body-sm text-outline mt-1 line-clamp-2">{pos.description}</p>
                    )}
                  </div>
                </div>
                {isSuperAdmin && (
                  <Button variant="ghost" size="sm" onClick={() => openEdit(pos)} aria-label={`Edit ${pos.name}`}>
                    <Edit3 className="w-4 h-4" />
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>

      <Modal
        open={modalOpen}
        onClose={() => !saveMutation.isPending && setModalOpen(false)}
        preventClose={saveMutation.isPending}
        title={editing ? 'Edit Jabatan' : 'Tambah Jabatan Baru'}
        size="sm"
        footer={
          <>
            <Button
              variant="ghost"
              size="sm"
              disabled={saveMutation.isPending}
              onClick={() => setModalOpen(false)}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="position-form"
              variant="primary"
              size="sm"
              loading={saveMutation.isPending}
            >
              Simpan
            </Button>
          </>
        }
      >
        <form
          id="position-form"
          noValidate
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
        >
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="position-code-input"
                className="font-label text-label-md text-on-surface"
              >
                Kode Jabatan <span className="text-error">*</span>
              </label>
              <button
                type="button"
                data-testid="position-autogen-code-btn"
                title="Generate kode jabatan otomatis"
                onClick={() => setCode(generatePositionCode(name))}
                className="inline-flex items-center gap-1 font-label text-[11px] text-accent hover:underline"
              >
                <Sparkles className="w-3 h-3" aria-hidden="true" />
                Auto
              </button>
            </div>
            <Input
              id="position-code-input"
              required
              maxLength={20}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="SEC"
            />
          </div>
          <Input
            label="Nama Jabatan"
            required
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Security"
          />
          <Textarea
            label="Deskripsi (Opsional)"
            rows={2}
            maxLength={500}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Petugas keamanan Satker"
          />
          <label className="inline-flex items-center gap-2 font-body text-body-sm text-on-surface">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
            Jabatan Aktif
          </label>
        </form>
      </Modal>
    </Card>
  );
}
