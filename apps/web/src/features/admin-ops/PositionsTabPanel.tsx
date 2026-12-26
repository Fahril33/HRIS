import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Briefcase, Edit3, Plus } from 'lucide-react';
import { PositionRequestSchema, type Position } from '@hris/shared';
import { Badge, Button, Card, CardContent, Input, Modal, QueryErrorState, Textarea, useToast } from '@/components/ui';
import { apiClient } from '@/core/connection/apiClient';
import { getErrorMessage } from '@/features/admin-hr/formatters';

export function PositionsTabPanel() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Position | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isActive, setIsActive] = useState(true);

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
      toast.success(editing ? 'Jabatan diperbarui' : 'Jabatan ditambahkan');
      setModalOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['positions'] });
    },
    onError: (err) => {
      toast.error('Gagal menyimpan jabatan', getErrorMessage(err, 'Periksa isian kode dan nama jabatan.'));
    },
  });

  const openCreate = () => {
    setEditing(null);
    setCode('');
    setName('');
    setDescription('');
    setIsActive(true);
    setModalOpen(true);
  };

  const openEdit = (pos: Position) => {
    setEditing(pos);
    setCode(pos.code);
    setName(pos.name);
    setDescription(pos.description ?? '');
    setIsActive(pos.is_active);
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
          <Button variant="primary" size="sm" leftIcon={<Plus className="w-4 h-4" />} onClick={openCreate}>
            Tambah Jabatan
          </Button>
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
                <Button variant="ghost" size="sm" onClick={() => openEdit(pos)} aria-label={`Edit ${pos.name}`}>
                  <Edit3 className="w-4 h-4" />
                </Button>
              </div>
            ))}
          </div>
        )}
      </CardContent>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Jabatan' : 'Tambah Jabatan Baru'}
        size="sm"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setModalOpen(false)}>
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
          <Input
            label="Kode Jabatan"
            required
            maxLength={20}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="SEC"
          />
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
