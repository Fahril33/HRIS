import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, Info, ShieldAlert, WifiOff } from 'lucide-react';
import { isAdminRole } from '@hris/shared';
import { Button, Card, CardContent, Input, QueryErrorState, Select, YnLogo, useToast } from '@/components/ui';
import { useAuth } from '@/core/auth/AuthContext';
import {
  clearAuthFailures,
  evaluatePasswordStrength,
  getAuthLockoutRemainingSeconds,
  recordAuthFailure,
  stripInvisibleControlChars,
} from '@/core/auth/authSecurity';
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
  const { isAuthenticated, user } = useAuth();
  const { isOffline } = useConnection();
  const toast = useToast();
  const navigate = useNavigate();

  const initialDraft = loadFormDraft(REGISTER_DRAFT_KEY, {
    nik: '',
    fullName: '',
    email: '',
    phone: '',
    bankName: '',
    bankAccountNumber: '',
    bankAccountName: '',
    satkerId: '',
    positionId: '',
  });

  const [nik, setNik] = useState(initialDraft.nik);
  const [fullName, setFullName] = useState(initialDraft.fullName);
  const [email, setEmail] = useState(initialDraft.email);
  const [phone, setPhone] = useState(initialDraft.phone);
  const [bankName, setBankName] = useState(initialDraft.bankName ?? '');
  const [bankAccountNumber, setBankAccountNumber] = useState(initialDraft.bankAccountNumber ?? '');
  const [bankAccountName, setBankAccountName] = useState(initialDraft.bankAccountName ?? '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [honeypot, setHoneypot] = useState('');
  const [lockoutSeconds, setLockoutSeconds] = useState(() =>
    getAuthLockoutRemainingSeconds('register'),
  );
  const submittingRef = useRef(false);
  const [satkerId, setSatkerId] = useState(initialDraft.satkerId);
  const [positionId, setPositionId] = useState(initialDraft.positionId);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (lockoutSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setLockoutSeconds(getAuthLockoutRemainingSeconds('register'));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockoutSeconds]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') setShowPassword(false);
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  const passwordStrength = useMemo(
    () => (password ? evaluatePasswordStrength(password, { email, nik }) : null),
    [password, email, nik],
  );

  useEffect(() => {
    if (submitted) return;
    saveFormDraft(REGISTER_DRAFT_KEY, {
      nik,
      fullName,
      email,
      phone,
      bankName,
      bankAccountNumber,
      bankAccountName,
      satkerId,
      positionId,
    });
  }, [
    nik,
    fullName,
    email,
    phone,
    bankName,
    bankAccountNumber,
    bankAccountName,
    satkerId,
    positionId,
    submitted,
  ]);

  const validateSingleField = (field: string, value: string): string | undefined => {
    const sanitized = stripInvisibleControlChars(value);
    const trimmed = sanitized.trim();
    switch (field) {
      case 'nik': {
        const cleanNik = sanitized.replace(/\s+/g, '');
        if (cleanNik.length < 8 || cleanNik.length > 30) {
          return 'NIK wajib diisi (8–30 karakter tanpa spasi).';
        }
        return undefined;
      }
      case 'full_name': {
        const collapsed = trimmed.replace(/\s+/g, ' ');
        if (collapsed.length < 2 || collapsed.length > 120) {
          return 'Nama lengkap wajib diisi (2–120 karakter, tidak hanya spasi).';
        }
        return undefined;
      }
      case 'email': {
        const cleanEmail = trimmed.toLowerCase();
        if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          return 'Format email tidak valid (contoh: nama@email.com).';
        }
        return undefined;
      }
      case 'phone': {
        if (!trimmed || trimmed.length > 25) {
          return 'Nomor HP wajib diisi (maksimal 25 karakter).';
        }
        if (!/^[0-9+\-\s()]+$/.test(trimmed)) {
          return 'Nomor HP hanya boleh berisi angka dan simbol +, -, (, ).';
        }
        const digitCount = trimmed.replace(/\D/g, '').length;
        if (digitCount < 8 || digitCount > 16) {
          return 'Nomor HP harus berisi 8–16 digit angka (spasi/simbol tidak dihitung).';
        }
        return undefined;
      }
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
      case 'password': {
        const check = evaluatePasswordStrength(value, { email, nik });
        if (!check.isAcceptable) {
          return check.reason ?? 'Kata sandi belum memenuhi syarat keamanan.';
        }
        return undefined;
      }
      case 'confirm_password':
        if (value.trim() !== password.trim()) {
          return 'Konfirmasi kata sandi tidak cocok.';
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

  const {
    data: options,
    isLoading,
    isError: isOptionsError,
    isFetching: isFetchingOptions,
    refetch: refetchOptions,
  } = useQuery({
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
      ['confirm_password', confirmPassword],
    ];
    const errors: Record<string, string> = {};
    for (const [field, value] of pairs) {
      const msg = validateSingleField(field, value);
      if (msg) errors[field] = msg;
    }
    return errors;
  };

  if (isAuthenticated && user) {
    return <Navigate to={isAdminRole(user.role) ? '/admin/dashboard' : '/m/absen'} replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || submitting) return;
    if (honeypot.trim().length > 0) {
      return;
    }
    const activeLock = getAuthLockoutRemainingSeconds('register');
    if (activeLock > 0) {
      setLockoutSeconds(activeLock);
      toast.error('Pendaftaran dibatasi sementara', `Coba lagi dalam ${activeLock} detik.`);
      return;
    }
    if (isOffline) {
      toast.error('Perangkat Offline', 'Pendaftaran tidak dapat dikirim saat offline.');
      return;
    }
    const clientErrors = validateForm();
    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors);
      toast.error('Periksa isian formulir', Object.values(clientErrors)[0]);
      return;
    }

    submittingRef.current = true;
    setFieldErrors({});
    setSubmitting(true);
    try {
      const cleanBankName = stripInvisibleControlChars(bankName).trim().replace(/\s+/g, ' ');
      const cleanBankAccount = stripInvisibleControlChars(bankAccountNumber).replace(/\D/g, '');
      const cleanBankAccountName = stripInvisibleControlChars(bankAccountName)
        .trim()
        .replace(/\s+/g, ' ');
      if (cleanBankAccount && (cleanBankAccount.length < 6 || cleanBankAccount.length > 32)) {
        setFieldErrors({ bank_account_number: 'Nomor rekening harus berisi 6–32 digit angka.' });
        toast.warning('Nomor rekening tidak valid', 'Nomor rekening harus berisi 6–32 digit angka.');
        return;
      }
      await apiClient.post(
        '/auth/register',
        {
          nik: stripInvisibleControlChars(nik).replace(/\s+/g, ''),
          full_name: stripInvisibleControlChars(fullName).trim().replace(/\s+/g, ' '),
          email: stripInvisibleControlChars(email).trim().toLowerCase(),
          phone: stripInvisibleControlChars(phone).trim().replace(/\s+/g, ' '),
          password: password.trim(),
          satker_id: satkerId,
          position_id: positionId,
          ...(cleanBankAccount ? { bank_account_number: cleanBankAccount } : {}),
          ...(cleanBankName ? { bank_name: cleanBankName } : {}),
          ...(cleanBankAccountName ? { bank_account_name: cleanBankAccountName } : {}),
        },
        { skipAuth: true, lockKey: 'auth:register', criticalOperation: 'mutation' },
      );
      clearAuthFailures('register');
      setLockoutSeconds(0);
      clearFormDraft(REGISTER_DRAFT_KEY);
      setPassword('');
      setConfirmPassword('');
      setSubmitted(true);
      toast.success('Pendaftaran berhasil', 'Akun Anda menunggu verifikasi HRD.');
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.status === 429 || err.status === 400 || err.status === 409) {
          const nextLock = recordAuthFailure('register', {
            serverRetryAfterSeconds: err.status === 429 ? 90 : undefined,
          });
          if (nextLock > 0) setLockoutSeconds(nextLock);
        }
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
      submittingRef.current = false;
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
          ) : isOptionsError ? (
            <QueryErrorState
              title="Gagal memeriksa status pendaftaran"
              message="Tidak dapat terhubung ke server. Periksa koneksi internet Anda lalu coba muat ulang."
              onRetry={() => void refetchOptions()}
              isRetrying={isFetchingOptions}
            />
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
              {/* Invisible honeypot field for bot deterrence */}
              <div className="sr-only" aria-hidden="true">
                <label htmlFor="reg-company-website">Website</label>
                <input
                  id="reg-company-website"
                  name="company_website"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={honeypot}
                  onChange={(e) => setHoneypot(e.target.value)}
                />
              </div>
              {lockoutSeconds > 0 && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded border border-warning/40 bg-warning-bg px-3 py-2 text-on-warning-bg text-body-sm"
                >
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span className="tabular-nums">
                    Terlalu banyak percobaan pendaftaran. Silakan tunggu <strong>{lockoutSeconds} detik</strong>.
                  </span>
                </div>
              )}
              <div className="rounded border border-info/30 bg-info-bg px-3 py-2 flex items-start gap-2 text-body-sm text-on-info-bg">
                <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Setelah dikirim, pendaftaran Anda akan diverifikasi oleh HRD sebelum akun dapat digunakan untuk login.
                </span>
              </div>
              <Input
                label="NIK / No. KTP"
                inputMode="numeric"
                value={nik}
                onChange={(e) => {
                  const noSpaces = e.target.value.replace(/\s+/g, '');
                  setNik(noSpaces);
                  handleFieldChange('nik', noSpaces);
                }}
                onBlur={(e) => handleFieldBlur('nik', e.target.value)}
                required
                minLength={8}
                maxLength={30}
                hint="8–30 karakter (tanpa spasi)"
                error={fieldErrors.nik}
                placeholder="7271010101950001"
              />
              <Input
                label="Nama Lengkap"
                autoComplete="name"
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
                autoComplete="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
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
                type="tel"
                inputMode="tel"
                autoComplete="tel"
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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Nama Bank (Opsional)"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  maxLength={100}
                  placeholder="Contoh: BRI / Mandiri"
                />
                <Input
                  label="Nomor Rekening (Opsional)"
                  inputMode="numeric"
                  value={bankAccountNumber}
                  onChange={(e) => setBankAccountNumber(e.target.value.replace(/[^0-9]/g, ''))}
                  maxLength={32}
                  placeholder="Contoh: 123456789012"
                />
              </div>
              <Input
                label="Nama Pemilik Rekening (Opsional)"
                value={bankAccountName}
                onChange={(e) => setBankAccountName(e.target.value)}
                maxLength={120}
                placeholder="Sesuai buku tabungan / rekening"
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
                hint={
                  (options?.satkers?.length ?? 0) === 0
                    ? 'Daftar Satker belum tersedia. Hubungi HRD Anda.'
                    : undefined
                }
                options={[
                  {
                    value: '',
                    label:
                      (options?.satkers?.length ?? 0) === 0
                        ? 'Belum ada Satker tersedia'
                        : 'Pilih Satker...',
                  },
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
                hint={
                  (options?.positions?.length ?? 0) === 0
                    ? 'Daftar jabatan belum tersedia. Hubungi HRD Anda.'
                    : undefined
                }
                options={[
                  {
                    value: '',
                    label:
                      (options?.positions?.length ?? 0) === 0
                        ? 'Belum ada jabatan tersedia'
                        : 'Pilih Jabatan...',
                  },
                  ...(options?.positions ?? []).map((p) => ({ value: p.id, label: p.name })),
                ]}
              />
              <div className="flex flex-col gap-1.5">
                <Input
                  label="Kata Sandi"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    handleFieldChange('password', e.target.value);
                  }}
                  onBlur={(e) => handleFieldBlur('password', e.target.value)}
                  required
                  minLength={8}
                  maxLength={72}
                  hint="Minimal 8 karakter, kombinasi huruf & angka (maks. 72 byte)"
                  error={fieldErrors.password}
                  placeholder="Contoh: Kerja2026!"
                  rightElement={
                    <button
                      type="button"
                      aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="p-1 text-outline hover:text-on-surface rounded"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  }
                />
                {passwordStrength && (
                  <div className="flex items-center gap-2" aria-live="polite">
                    <div className="flex-1 grid grid-cols-4 gap-1">
                      {[1, 2, 3, 4].map((bar) => (
                        <span
                          key={bar}
                          className={`h-1.5 rounded-full ${
                            passwordStrength.score >= bar
                              ? passwordStrength.score >= 4
                                ? 'bg-success'
                                : passwordStrength.score >= 2
                                  ? 'bg-accent'
                                  : 'bg-error'
                              : 'bg-surface-muted'
                          }`}
                        />
                      ))}
                    </div>
                    <span
                      className={`font-label text-[12px] shrink-0 ${
                        passwordStrength.score >= 4
                          ? 'text-on-success-bg'
                          : passwordStrength.score >= 2
                            ? 'text-accent'
                            : 'text-error'
                      }`}
                    >
                      {passwordStrength.label}
                    </span>
                  </div>
                )}
              </div>
              <Input
                label="Konfirmasi Kata Sandi"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  handleFieldChange('confirm_password', e.target.value);
                }}
                onBlur={(e) => handleFieldBlur('confirm_password', e.target.value)}
                required
                minLength={8}
                maxLength={72}
                error={fieldErrors.confirm_password}
                placeholder="Ulangi kata sandi"
              />
              <Button
                type="submit"
                variant="primary"
                size="lg"
                fullWidth
                loading={submitting}
                disabled={isOffline || lockoutSeconds > 0}
                className="mt-1"
              >
                {lockoutSeconds > 0 ? `Tunggu ${lockoutSeconds}d` : 'Kirim Pendaftaran'}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default RegisterPage;
