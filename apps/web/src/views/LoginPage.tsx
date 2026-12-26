import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Eye, EyeOff, HelpCircle, Lock, User, UserPlus, WifiOff } from 'lucide-react';
import { LoginSchema, isAdminRole, type LoginInput } from '@hris/shared';
import { Button, Card, CardContent, Input, Modal, YnLogo, useToast } from '@/components/ui';
import { useAuth } from '@/core/auth/AuthContext';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import { ConnectionStatusPill } from '@/core/connection/ConnectionBanner';
import { useConnection } from '@/core/connection/ConnectionProvider';
import { clearFormDraft, loadFormDraft, saveFormDraft } from '@/core/storage/formDraftCache';

const LOGIN_DRAFT_KEY = 'auth:login';
const EmailLoginSchema = LoginSchema.refine((value) => value.identifier.includes('@'), {
  path: ['identifier'],
  message: 'Gunakan email terdaftar untuk masuk.',
});

export function LoginPage() {
  const { isAuthenticated, user, login } = useAuth();
  const { isOffline } = useConnection();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [showPassword, setShowPassword] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const submittingRef = useRef(false);

  const { data: regOptions } = useQuery({
    queryKey: ['auth', 'registration-options'],
    queryFn: () =>
      apiClient.get<{ is_open: boolean }>('/auth/registration-options', { skipAuth: true }),
    staleTime: 60_000,
    retry: false,
  });

  const cachedDraft = loadFormDraft(LOGIN_DRAFT_KEY, { identifier: '' });

  const {
    register,
    handleSubmit,
    resetField,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput>({
    resolver: zodResolver(EmailLoginSchema),
    mode: 'onBlur',
    reValidateMode: 'onChange',
    defaultValues: { identifier: cachedDraft.identifier, password: '' },
  });

  const watchedIdentifier = watch('identifier');
  useEffect(() => {
    saveFormDraft(LOGIN_DRAFT_KEY, { identifier: watchedIdentifier ?? '' });
  }, [watchedIdentifier]);

  const resolvePostLoginTarget = (role: Parameters<typeof isAdminRole>[0]): string => {
    const fromState = (location.state as { from?: { pathname?: string; search?: string } } | null)?.from;
    const fromPath = fromState?.pathname;
    const fromSearch = typeof fromState?.search === 'string' && fromState.search.startsWith('?') ? fromState.search : '';
    const isSafeInternalPath =
      typeof fromPath === 'string' &&
      fromPath.startsWith('/') &&
      !fromPath.startsWith('//') &&
      fromPath !== '/login' &&
      fromPath !== '/register';
    const defaultTarget = isAdminRole(role) ? '/admin/dashboard' : '/m/absen';
    if (!isSafeInternalPath) return defaultTarget;
    const isAllowedForRole = isAdminRole(role)
      ? fromPath.startsWith('/admin')
      : fromPath.startsWith('/m');
    return isAllowedForRole ? `${fromPath}${fromSearch}` : defaultTarget;
  };

  if (isAuthenticated && user) {
    return <Navigate to={resolvePostLoginTarget(user.role)} replace />;
  }

  const onSubmit = async (values: LoginInput) => {
    if (submittingRef.current || isSubmitting) return;
    if (isOffline) {
      toast.error('Perangkat Offline', 'Hubungkan internet untuk masuk ke akun Anda.');
      return;
    }
    submittingRef.current = true;
    try {
      const loggedIn = await login(values);
      clearFormDraft(LOGIN_DRAFT_KEY);
      toast.success('Berhasil masuk', `Selamat datang, ${loggedIn.full_name}`);
      navigate(resolvePostLoginTarget(loggedIn.role), { replace: true });
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : 'Gagal masuk. Periksa email dan kata sandi Anda.';
      toast.error('Login gagal', msg);
    } finally {
      submittingRef.current = false;
      resetField('password');
      setShowPassword(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-between px-4 py-6 max-w-md mx-auto bg-surface-user">
      {/* Top Brand Header */}
      <header className="flex flex-col items-center text-center pt-2 pb-2 gap-1.5">
        <YnLogo variant="icon" size="lg" />
        <div className="flex flex-col gap-0.5">
          <h1 className="font-headline text-headline-lg-mobile text-on-surface">AbsensiPro</h1>
          <p className="font-body text-body-md text-outline">
            Portal Kehadiran & Operasional Satker
          </p>
        </div>
      </header>

      {/* Center Login Card */}
      <main className="w-full my-auto py-4">
        <Card>
          <CardContent className="p-6 flex flex-col gap-5">
            <div className="flex flex-col gap-1">
              <h2 className="font-title text-title-lg text-on-surface-card">Masuk ke Akun Anda</h2>
              <p className="font-body text-body-sm text-outline">
                Gunakan email terdaftar untuk masuk dan melakukan absensi.
              </p>
            </div>

            {isOffline && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded border border-error/30 bg-error-bg px-3.5 py-2.5 text-on-error-bg"
              >
                <WifiOff className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="text-body-sm">
                  <p className="font-label text-label-md">Perangkat Sedang Offline</p>
                  <p>Hubungkan perangkat ke jaringan internet untuk masuk ke akun Anda.</p>
                </div>
              </div>
            )}

            <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
              <Input
                label="Email"
                type="email"
                placeholder="nama@perusahaan.id"
                autoComplete="email"
                data-testid="auth-login-identifier-input"
                leftIcon={<User className="w-4 h-4" />}
                error={errors.identifier?.message}
                className="py-2.5"
                {...register('identifier')}
              />

              <Input
                label="Kata Sandi"
                type={showPassword ? 'text' : 'password'}
                placeholder="Masukkan kata sandi"
                autoComplete="current-password"
                maxLength={72}
                data-testid="auth-login-password-input"
                leftIcon={<Lock className="w-4 h-4" />}
                error={errors.password?.message}
                className="py-2.5"
                rightElement={
                  <button
                    type="button"
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="p-1 text-outline hover:text-on-surface rounded transition-colors duration-state-change"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                }
                {...register('password')}
              />

              <Button
                type="submit"
                variant="primary"
                size="lg"
                fullWidth
                data-testid="auth-login-submit-btn"
                loading={isSubmitting}
                disabled={isOffline}
                className="mt-1"
              >
                Masuk
              </Button>
            </form>

            <div className="rounded bg-surface-muted/70 border border-border px-3 py-2.5 flex items-start gap-2">
              <HelpCircle className="w-4 h-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
              <p className="font-body text-body-sm text-on-surface-muted">
                Karyawan baru dapat masuk menggunakan email terdaftar setelah akun disetujui HRD.
              </p>
            </div>
          </CardContent>
        </Card>
      </main>

      {/* Bottom Status & Support */}
      <footer className="flex flex-col items-center gap-3 pt-4 pb-2">
        <ConnectionStatusPill variant="light" />
        <button
          type="button"
          onClick={() => setHelpOpen(true)}
          className="font-body text-body-sm text-outline hover:text-accent text-center transition-colors duration-state-change ease-state-change"
        >
          Lupa kata sandi? <span className="text-accent font-label">Hubungi Admin Wilayah</span>
        </button>
        {regOptions?.is_open && (
          <Link
            to="/register"
            className="inline-flex items-center gap-1.5 font-label text-label-md text-primary hover:underline"
          >
            <UserPlus className="w-4 h-4" /> Daftar Akun Baru
          </Link>
        )}
      </footer>

      <Modal
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        title="Bantuan Akses & Reset Kata Sandi"
        size="sm"
        footer={
          <Button variant="primary" size="sm" onClick={() => setHelpOpen(false)}>
            Mengerti
          </Button>
        }
      >
        <div className="flex flex-col gap-3 font-body text-body-md text-on-surface-muted">
          <p>
            Untuk keamanan data kepegawaian, reset kata sandi hanya dapat dilakukan oleh{' '}
            <span className="font-label text-on-surface">Admin Wilayah</span> atau{' '}
            <span className="font-label text-on-surface">Super Admin</span>.
          </p>
          <p>
            Siapkan <span className="font-label text-on-surface">NIK Karyawan</span> dan nama
            lengkap Anda saat menghubungi koordinator lapangan atau admin HR wilayah masing-masing.
          </p>
        </div>
      </Modal>
    </div>
  );
}

export default LoginPage;
