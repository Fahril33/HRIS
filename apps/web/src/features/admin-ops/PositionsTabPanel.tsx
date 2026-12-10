import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Briefcase, Edit3, Plus } from 'lucide-react';
import { PositionRequestSchema, type Position } from '@hris/shared';
import { Badge, Button, Card, CardContent, Input, Modal, useToast } from '@/components/ui';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';

export function PositionsTabPanel() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Position | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isActive, setIsActive] = useState(true);

  const { data: positions = [], isLoading } = useQuery({
    queryKey: ['positions'],
    queryFn: () => apiClient.get<Position[]>('/positions'),
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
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
      toast.error('Gagal menyimpan jabatan', err instanceof ApiClientError ? err.message : 'Periksa input Anda.');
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
              variant="primary"
              size="sm"
              loading={saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
            >
              Simpan
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Input label="Kode Jabatan" value={code} onChange={(e) => setCode(e.target.value)} placeholder="SEC" />
          <Input label="Nama Jabatan" value={name} onChange={(e) => setName(e.target.value)} placeholder="Security" />
          <Input
            label="Deskripsi (Opsional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Petugas keamanan Satker"
          />
          <label className="inline-flex items-center gap-2 font-body text-body-sm text-on-surface">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
            Jabatan Aktif
          </label>
        </div>
      </Modal>
    </Card>
  );
}
