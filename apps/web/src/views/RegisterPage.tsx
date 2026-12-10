import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, WifiOff } from 'lucide-react';
import { Button, Card, CardContent, Input, Select, YnLogo, useToast } from '@/components/ui';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import { useConnection } from '@/core/connection/ConnectionProvider';
import { clearFormDraft, loadFormDraft, saveFormDraft } from '@/core/storage/formDraftCache';

const REGISTER_DRAFT_KEY = 'auth:register';

interface PublicOption {
  id: string;
  code: string;
  name: string;
}

interface RegistrationOptions {
  is_open: boolean;
  ends_at?: string | null;
  satkers: PublicOption[];
  positions: PublicOption[];
}

export function RegisterPage() {
  const { isOffline } = useConnection();
  const toast = useToast();
  const navigate = useNavigate();

  const initialDraft = loadFormDraft(REGISTER_DRAFT_KEY, {
    nik: '',
    fullName: '',
    email: '',
    phone: '',
    satkerId: '',
    positionId: '',
  });

  const [nik, setNik] = useState(initialDraft.nik);
  const [fullName, setFullName] = useState(initialDraft.fullName);
  const [email, setEmail] = useState(initialDraft.email);
  const [phone, setPhone] = useState(initialDraft.phone);
  const [password, setPassword] = useState('');
  const [satkerId, setSatkerId] = useState(initialDraft.satkerId);
  const [positionId, setPositionId] = useState(initialDraft.positionId);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (submitted) return;
    saveFormDraft(REGISTER_DRAFT_KEY, {
      nik,
      fullName,
      email,
      phone,
      satkerId,
      positionId,
    });
  }, [nik, fullName, email, phone, satkerId, positionId, submitted]);

  const validateSingleField = (field: string, value: string): string | undefined => {
    const trimmed = value.trim();
    switch (field) {
      case 'nik':
        if (trimmed.length < 8 || trimmed.length > 30) {
          return 'NIK wajib diisi (8–30 karakter).';
        }
        return undefined;
      case 'full_name':
        if (!trimmed || trimmed.length > 120) {
          return 'Nama lengkap wajib diisi (maksimal 120 karakter).';
        }
        return undefined;
      case 'email':
        if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
          return 'Format email tidak valid (contoh: nama@email.com).';
        }
        return undefined;
      case 'phone':
        if (!trimmed || trimmed.length > 25) {
          return 'Nomor HP wajib diisi (maksimal 25 karakter).';
        }
        return undefined;
      case 'satker_id':
        if (!value) {
          return 'Pilih Satker / lokasi penempatan.';
        }
        return undefined;
      case 'position_id':
        if (!value) {
          return 'Pilih jabatan.';
        }
        return undefined;
      case 'password':
        if (value.length < 8) {
          return 'Kata sandi wajib diisi minimal 8 karakter.';
        }
        return undefined;
      default:
        return undefined;
    }
  };

  const handleFieldBlur = (field: string, value: string) => {
    const errorMsg = validateSingleField(field, value);
    setFieldErrors((prev) => {
      if (!errorMsg) {
        if (!prev[field]) return prev;
        const next = { ...prev };
        delete next[field];
        return next;
      }
      return { ...prev, [field]: errorMsg };
    });
  };

  const handleFieldChange = (field: string, value: string) => {
    if (!fieldErrors[field]) return;
    handleFieldBlur(field, value);
  };

  const { data: options, isLoading } = useQuery({
    queryKey: ['auth', 'registration-options'],
    queryFn: () => apiClient.get<RegistrationOptions>('/auth/registration-options', { skipAuth: true }),
    retry: false,
  });

  const validateForm = (): Record<string, string> => {
    const pairs: Array<[string, string]> = [
      ['nik', nik],
      ['full_name', fullName],
      ['email', email],
      ['phone', phone],
      ['satker_id', satkerId],
      ['position_id', positionId],
      ['password', password],
    ];
    const errors: Record<string, string> = {};
    for (const [field, value] of pairs) {
      const msg = validateSingleField(field, value);
      if (msg) errors[field] = msg;
    }
    return errors;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clientErrors = validateForm();
    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors);
      toast.error('Periksa isian formulir', Object.values(clientErrors)[0]);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      await apiClient.post(
        '/auth/register',
        {
          nik: nik.trim(),
          full_name: fullName.trim(),
          email: email.trim(),
          phone: phone.trim(),
          password,
          satker_id: satkerId,
          position_id: positionId,
        },
        { skipAuth: true },
      );
      clearFormDraft(REGISTER_DRAFT_KEY);
      setSubmitted(true);
      toast.success('Pendaftaran berhasil', 'Akun Anda menunggu verifikasi HRD.');
    } catch (err) {
      if (err instanceof ApiClientError) {
        const nextErrors: Record<string, string> = {};
        if (err.details) {
          for (const [key, val] of Object.entries(err.details)) {
            if (typeof val === 'string' && val.trim()) {
              nextErrors[key] = val;
            }
          }
        }
        if (Object.keys(nextErrors).length > 0) {
          setFieldErrors(nextErrors);
        }
        const detailMsg = Object.values(nextErrors)[0] ?? err.message;
        toast.error('Pendaftaran gagal', detailMsg);
      } else {
        toast.error('Pendaftaran gagal', 'Gagal mendaftarkan akun.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-center px-4 py-8 max-w-md mx-auto bg-surface-user">
      <div className="mb-4">
        <Link to="/login" className="inline-flex items-center gap-1.5 text-label-md font-label text-accent hover:underline">
          <ArrowLeft className="w-4 h-4" /> Kembali ke Login
        </Link>
      </div>

      <Card>
        <CardContent className="p-6 flex flex-col gap-5">
          <div className="flex items-center gap-3">
            <YnLogo variant="icon" size="md" />
            <div>
              <h1 className="font-title text-title-lg text-on-surface-card">Daftar Akun Baru</h1>
              <p className="font-body text-body-sm text-outline">Pendaftaran mandiri karyawan Satker</p>
            </div>
          </div>

          {isOffline && (
            <div className="flex items-start gap-2 rounded border border-error/30 bg-error-bg px-3 py-2 text-on-error-bg text-body-sm">
              <WifiOff className="w-4 h-4 shrink-0 mt-0.5" />
              <span>Perangkat sedang offline. Hubungkan ke internet untuk mendaftar.</span>
            </div>
          )}

          {isLoading ? (
            <p className="font-body text-body-sm text-outline">Memeriksa status pendaftaran...</p>
          ) : !options?.is_open ? (
            <div className="rounded border border-border bg-surface-muted p-4 text-body-sm text-on-surface-muted">
              Masa pendaftaran mandiri saat ini sedang ditutup oleh HRD. Silakan hubungi Admin Satker Anda.
            </div>
          ) : submitted ? (
            <div className="flex flex-col items-center text-center gap-3 py-4">
              <CheckCircle2 className="w-12 h-12 text-success" />
              <h2 className="font-title text-title-md text-on-surface">Pendaftaran Terkirim</h2>
              <p className="font-body text-body-sm text-outline">
                Akun Anda berstatus <strong>Menunggu Verifikasi HRD</strong>. Anda dapat login setelah disetujui oleh HRD.
              </p>
              <Button variant="primary" onClick={() => navigate('/login')}>
                Kembali ke Halaman Login
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-3.5">
              <Input
                label="NIK / No. KTP"
                value={nik}
                onChange={(e) => {
                  setNik(e.target.value);
                  handleFieldChange('nik', e.target.value);
                }}
                onBlur={(e) => handleFieldBlur('nik', e.target.value)}
                required
                minLength={8}
                maxLength={30}
                hint="8–30 karakter"
                error={fieldErrors.nik}
                placeholder="7271010101950001"
              />
              <Input
                label="Nama Lengkap"
                value={fullName}
                onChange={(e) => {
                  setFullName(e.target.value);
                  handleFieldChange('full_name', e.target.value);
                }}
                onBlur={(e) => handleFieldBlur('full_name', e.target.value)}
                required
                maxLength={120}
                error={fieldErrors.full_name}
                placeholder="Ahmad Fauzi"
              />
              <Input
                label="Email"
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  handleFieldChange('email', e.target.value);
                }}
                onBlur={(e) => handleFieldBlur('email', e.target.value)}
                required
                error={fieldErrors.email}
                placeholder="nama@email.com"
              />
              <Input
                label="Nomor HP"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  handleFieldChange('phone', e.target.value);
                }}
                onBlur={(e) => handleFieldBlur('phone', e.target.value)}
                required
                maxLength={25}
                error={fieldErrors.phone}
                placeholder="081234567890"
              />
              <Select
                label="Satker / Lokasi Penempatan"
                value={satkerId}
                onChange={(e) => {
                  setSatkerId(e.target.value);
                  handleFieldChange('satker_id', e.target.value);
                }}
                onBlur={(e) => handleFieldBlur('satker_id', e.target.value)}
                required
                error={fieldErrors.satker_id}
                options={[
                  { value: '', label: 'Pilih Satker...' },
                  ...(options?.satkers ?? []).map((s) => ({ value: s.id, label: `${s.code} — ${s.name}` })),
                ]}
              />
              <Select
                label="Jabatan"
                value={positionId}
                onChange={(e) => {
                  setPositionId(e.target.value);
                  handleFieldChange('position_id', e.target.value);
                }}
                onBlur={(e) => handleFieldBlur('position_id', e.target.value)}
                required
                error={fieldErrors.position_id}
                options={[
                  { value: '', label: 'Pilih Jabatan...' },
                  ...(options?.positions ?? []).map((p) => ({ value: p.id, label: p.name })),
                ]}
              />
              <Input
                label="Kata Sandi"
                type="password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  handleFieldChange('password', e.target.value);
                }}
                onBlur={(e) => handleFieldBlur('password', e.target.value)}
                required
                minLength={8}
                hint="Minimal 8 karakter"
                error={fieldErrors.password}
                placeholder="Minimal 8 karakter"
              />
              <Button type="submit" variant="primary" size="lg" fullWidth loading={submitting} disabled={isOffline} className="mt-1">
                Kirim Pendaftaran
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default RegisterPage;
