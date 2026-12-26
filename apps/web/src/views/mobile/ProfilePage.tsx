import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Award,
  Banknote,
  ChevronRight,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  Headphones,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Phone,
} from 'lucide-react';
import {
  ChangePasswordSchema,
  DEFAULT_TIMEZONE,
  REGION_TIMEZONE_ABBR,
  SelfProfileUpdateSchema,
  USER_ROLE_LABELS,
} from '@hris/shared';
import { Badge, Button, Card, CardContent, Input, Modal, useToast } from '@/components/ui';
import { useAuth } from '@/core/auth/AuthContext';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import { formatEmployeeIdentityCode, formatPositionLabel } from '@/features/admin-ops/format';
import { useConnection } from '@/core/connection/ConnectionProvider';
import {
  clearFormDraft,
  hasFormDraft,
  loadFormDraft,
  saveFormDraft,
} from '@/core/storage/formDraftCache';
import { formatMediumDateId } from '@/features/mobile/formatters';
import type { AuthMeProfile } from '@/features/mobile/types';

interface BackendMeProfile extends AuthMeProfile {
  nik?: string | null;
  account_status?: string;
  is_location_locked?: boolean;
  is_shift_locked?: boolean;
  join_date?: string | null;
  satker?: {
    id: string;
    code: string;
    name: string;
    timezone?: string;
  } | null;
  default_shift?: {
    id: string;
    code: string;
    name: string;
    start_time: string;
    end_time: string;
  } | null;
}

function getInitials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

export function ProfilePage() {
  const { user, isAdmin, logout, refreshUser } = useAuth();
  const { isOffline } = useConnection();
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [phoneModalOpen, setPhoneModalOpen] = useState(false);
  const [phoneValue, setPhoneValue] = useState('');
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [savingPhone, setSavingPhone] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [savingPassword, setSavingPassword] = useState(false);

  const [helpOpen, setHelpOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

  const { data: profile } = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: () => apiClient.get<BackendMeProfile>('/auth/me'),
    staleTime: 2 * 60 * 1000,
  });

  const phoneDraftKey = 'modal:profile-phone';
  const phoneHydratedRef = useRef(false);
  const phoneBaselineRef = useRef('');

  useEffect(() => {
    if (!phoneModalOpen) {
      phoneHydratedRef.current = false;
      return;
    }
    const base = { phoneValue: profile?.phone ?? '' };
    phoneBaselineRef.current = JSON.stringify(base);
    const restored = hasFormDraft(phoneDraftKey) ? loadFormDraft(phoneDraftKey, base) : base;
    setPhoneValue(restored.phoneValue);
    setPhoneError(null);
    phoneHydratedRef.current = true;
  }, [phoneModalOpen, profile?.phone]);

  useEffect(() => {
    if (!phoneModalOpen || !phoneHydratedRef.current) return;
    const draft = { phoneValue };
    if (JSON.stringify(draft) === phoneBaselineRef.current) {
      clearFormDraft(phoneDraftKey);
    } else {
      saveFormDraft(phoneDraftKey, draft);
    }
  }, [phoneModalOpen, phoneValue]);

  useEffect(() => {
    if (passwordModalOpen) {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordError(null);
    }
  }, [passwordModalOpen]);

  const satkerName = profile?.satker?.name ?? profile?.work_location?.name ?? profile?.region?.name ?? null;
  const tz = (profile?.satker?.timezone ?? profile?.region?.timezone ?? DEFAULT_TIMEZONE) as keyof typeof REGION_TIMEZONE_ABBR;
  const tzAbbr = REGION_TIMEZONE_ABBR[tz] ?? 'WIB';
  const isFlexibleLocation =
    typeof profile?.is_location_locked === 'boolean'
      ? !profile.is_location_locked
      : Boolean(profile?.is_flexible_location);
  const isAccountActive = profile?.account_status
    ? profile.account_status === 'ACTIVE'
    : profile?.is_active !== false;
  const displayName = profile?.full_name ?? user?.full_name ?? 'Karyawan';

  const handleSavePhone = async (e: FormEvent) => {
    e.preventDefault();
    if (savingPhone) return;
    setPhoneError(null);

    const trimmed = phoneValue.trim();
    const parsed = SelfProfileUpdateSchema.safeParse({
      phone: trimmed.length > 0 ? trimmed : null,
    });
    if (!parsed.success) {
      setPhoneError(parsed.error.issues[0]?.message ?? 'Nomor telepon tidak valid');
      return;
    }

    try {
      setSavingPhone(true);
      await apiClient.patch('/auth/me', parsed.data, {
        lockKey: 'auth:update-phone',
        criticalOperation: 'mutation',
      });
      clearFormDraft(phoneDraftKey);
      toast.success('Profil diperbarui', 'Nomor telepon Anda berhasil disimpan.');
      setPhoneModalOpen(false);
      // Refresh profile in background so a flaky network read never reports a false save error.
      void queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
      void refreshUser().catch(() => undefined);
    } catch (err) {
      const msg =
        err instanceof ApiClientError && (err.status === 404 || err.status === 405)
          ? 'Fitur ubah nomor telepon mandiri belum tersedia di API. Hubungi Admin Wilayah.'
          : err instanceof ApiClientError
            ? err.message
            : 'Gagal memperbarui nomor telepon.';
      setPhoneError(msg);
      toast.error('Gagal menyimpan', msg);
    } finally {
      setSavingPhone(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (savingPassword) return;
    setPasswordError(null);

    const parsed = ChangePasswordSchema.safeParse({
      current_password: currentPassword,
      new_password: newPassword,
      confirm_password: confirmPassword,
    });
    if (!parsed.success) {
      setPasswordError(parsed.error.issues[0]?.message ?? 'Periksa kembali kata sandi Anda');
      return;
    }

    try {
      setSavingPassword(true);
      await apiClient.post(
        '/auth/change-password',
        {
          current_password: parsed.data.current_password,
          new_password: parsed.data.new_password,
        },
        {
          lockKey: 'auth:change-password',
          criticalOperation: 'mutation',
          skipUnauthorizedRetry: true,
        },
      );
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast.success(
        'Kata sandi diubah',
        'Semua sesi aktif telah dicabut. Silakan masuk kembali dengan kata sandi baru Anda.',
      );
      // Force local session clear even if /auth/logout returns 401/offline after server revocation.
      await logout({ forceLocalClear: true });
      setPasswordModalOpen(false);
      navigate('/login', { replace: true });
    } catch (err) {
      let msg = 'Gagal mengubah kata sandi.';
      if (err instanceof ApiClientError) {
        if (err.status === 401) {
          msg = err.message || 'Kata sandi saat ini salah.';
        } else if (err.status === 400) {
          msg = err.message || 'Kata sandi baru tidak boleh sama dengan kata sandi saat ini.';
        } else if (err.status === 422) {
          msg = err.message || 'Kata sandi baru harus terdiri dari 8 hingga 72 byte.';
        } else if (err.status === 404 || err.status === 405) {
          msg = 'Fitur ubah kata sandi mandiri belum tersedia di API. Hubungi Admin Wilayah.';
        } else {
          msg = err.message;
        }
      }
      setPasswordError(msg);
      toast.error('Gagal mengubah kata sandi', msg);
    } finally {
      setSavingPassword(false);
    }
  };

  const handleLogout = async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    try {
      await logout();
      setLogoutConfirmOpen(false);
      navigate('/login', { replace: true });
    } catch {
      toast.error('Gagal keluar', 'Sesi belum dicabut. Periksa koneksi lalu coba lagi.');
    } finally {
      setIsLoggingOut(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Employee Identity Card (Object Case: Worker Avatar on #F9F8F6/#FFFFFF with #0022B8 subtle accent) */}
      <Card className="border-t-2 border-t-brand-yn-blue">
        <CardContent className="p-4 flex items-center gap-3.5">
          <div className="w-14 h-14 rounded-full bg-surface-user text-brand-yn-blue font-title text-title-lg flex items-center justify-center border-2 border-brand-yn-blue/25 shrink-0">
            {getInitials(displayName)}
          </div>
          <div className="flex-1 min-w-0 flex flex-col gap-0.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-title text-title-md text-on-surface-card truncate">
                {displayName}
              </h2>
              <Badge variant={isAccountActive ? 'success' : 'error'} size="sm">
                {isAccountActive ? 'Aktif' : profile?.account_status ?? 'Nonaktif'}
              </Badge>
            </div>
            <span data-testid="mobile-profil-identity" className="font-mono text-mono-sm text-outline tabular-nums">
              NIK / Kode: {formatEmployeeIdentityCode(profile ?? user, '-')}
            </span>
            <span className="font-body text-body-sm text-on-surface-muted truncate">
              {satkerName ?? 'Wilayah Aktif'} •{' '}
              {formatPositionLabel(profile?.position, user ? USER_ROLE_LABELS[user.role] : 'Karyawan')}
            </span>
          </div>
        </CardContent>
      </Card>

      {/* Contract & Placement Info */}
      <Card>
        <CardContent className="p-4 flex flex-col gap-3">
          <h3 className="font-title text-title-md text-on-surface-card">Informasi Penempatan</h3>
          <div className="divide-y divide-border">
            <div className="py-2 flex items-center justify-between gap-2">
              <span className="font-body text-body-sm text-outline">Lokasi Site / Satker</span>
              <span className="font-label text-label-md text-on-surface-card text-right">
                {satkerName ?? 'Belum Ditetapkan'}
                {isFlexibleLocation ? ' (Fleksibel)' : ''}
              </span>
            </div>
            <div className="py-2 flex items-center justify-between gap-2">
              <span className="font-body text-body-sm text-outline">Zona Waktu</span>
              <span className="font-label text-label-md text-on-surface-card text-right">
                {profile?.satker?.code ? `${profile.satker.code} · ` : ''}
                {tzAbbr}
              </span>
            </div>
            <div className="py-2 flex items-center justify-between gap-2">
              <span className="font-body text-body-sm text-outline">Shift Default</span>
              <span className="font-label text-label-md text-on-surface-card tabular-nums text-right">
                {profile?.default_shift
                  ? `${profile.default_shift.name} (${profile.default_shift.start_time.slice(0, 5)}–${profile.default_shift.end_time.slice(0, 5)})`
                  : 'Jadwal Reguler'}
              </span>
            </div>
            <div className="py-2 flex items-center justify-between gap-2">
              <span className="font-body text-body-sm text-outline">
                {profile?.contract_start || profile?.contract_end ? 'Masa Kontrak' : 'Tanggal Bergabung'}
              </span>
              <span className="font-label text-label-md text-on-surface-card tabular-nums text-right">
                {profile?.contract_start || profile?.contract_end
                  ? `${formatMediumDateId(profile?.contract_start)} — ${formatMediumDateId(profile?.contract_end)}`
                  : profile?.join_date
                    ? formatMediumDateId(profile.join_date)
                    : '—'}
              </span>
            </div>
            <div className="py-2 flex items-center justify-between gap-2">
              <span className="font-body text-body-sm text-outline">No. Telepon</span>
              <div className="flex items-center gap-2">
                <span className="font-mono text-mono-sm text-on-surface-card tabular-nums">
                  {profile?.phone ?? '-'}
                </span>
                <button
                  type="button"
                  disabled={isOffline}
                  onClick={() => setPhoneModalOpen(true)}
                  className="inline-flex items-center gap-1 text-accent hover:underline font-label text-label-sm disabled:opacity-50"
                >
                  <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Ubah</span>
                </button>
              </div>
            </div>
            <div className="pt-2 flex items-center justify-between gap-2">
              <span className="font-body text-body-sm text-outline">Email</span>
              <span className="font-body text-body-sm text-on-surface-card truncate">
                {profile?.email ?? user?.email ?? '-'}
              </span>
            </div>
          </div>
          <p className="font-body text-body-sm text-outline pt-1">
            Data kepegawaian (Nama, NIK, Email, Lokasi Site, Shift, Kontrak) dikelola oleh Admin HRD dan tidak dapat diubah mandiri.
          </p>
        </CardContent>
      </Card>

      {/* Menu List */}
      <section
        aria-label="Menu Akun & Penggajian"
        className="bg-surface-card border border-border rounded-md shadow-sm divide-y divide-border overflow-hidden"
      >
        <Link
          to="/m/ess"
          className="px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-surface transition-colors duration-state-change ease-state-change"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded bg-accent-bg text-on-accent-bg flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="flex flex-col min-w-0">
              <span className="font-label text-label-lg text-on-surface-card">
                Pengajuan Cuti &amp; Sakit (ESS)
              </span>
              <span className="font-body text-body-sm text-outline truncate">
                Ajukan cuti, izin, sakit &amp; pantau sisa kuota
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <ChevronRight className="w-4 h-4 text-outline" aria-hidden="true" />
          </div>
        </Link>

        <Link
          to="/m/slip"
          className="px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-surface transition-colors duration-state-change ease-state-change"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded bg-accent-bg text-on-accent-bg flex items-center justify-center shrink-0">
              <Banknote className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="flex flex-col min-w-0">
              <span className="font-label text-label-lg text-on-surface-card">
                Slip Gaji &amp; Rincian Potongan
              </span>
              <span className="font-body text-body-sm text-outline truncate">
                Lihat rincian pendapatan &amp; potongan bulanan
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <ChevronRight className="w-4 h-4 text-outline" aria-hidden="true" />
          </div>
        </Link>

        <Link
          to="/m/leaderboard"
          className="px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-surface transition-colors duration-state-change ease-state-change"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded bg-warning-bg text-on-warning-bg flex items-center justify-center shrink-0">
              <Award className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="flex flex-col min-w-0">
              <span className="font-label text-label-lg text-on-surface-card">
                Peringkat Kepatuhan
              </span>
              <span className="font-body text-body-sm text-outline truncate">
                Lihat skor kehadiran &amp; laporan harian bulanan
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <ChevronRight className="w-4 h-4 text-outline" aria-hidden="true" />
          </div>
        </Link>

        <button
          type="button"
          disabled={isOffline}
          onClick={() => {
            setPasswordError(null);
            setNewPassword('');
            setConfirmPassword('');
            setPasswordModalOpen(true);
          }}
          className="w-full text-left px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-surface transition-colors duration-state-change ease-state-change disabled:opacity-50"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded bg-surface-muted text-on-surface-muted flex items-center justify-center shrink-0">
              <KeyRound className="w-4 h-4" aria-hidden="true" />
            </div>
            <span className="font-label text-label-lg text-on-surface-card">Ubah Kata Sandi</span>
          </div>
          <ChevronRight className="w-4 h-4 text-outline shrink-0" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => setHelpOpen(true)}
          className="w-full text-left px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-surface transition-colors duration-state-change ease-state-change"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded bg-surface-muted text-on-surface-muted flex items-center justify-center shrink-0">
              <Headphones className="w-4 h-4" aria-hidden="true" />
            </div>
            <span className="font-label text-label-lg text-on-surface-card">
              Hubungi Admin Wilayah
            </span>
          </div>
          <ChevronRight className="w-4 h-4 text-outline shrink-0" aria-hidden="true" />
        </button>
      </section>

      {isAdmin && (
        <Link
          to="/admin/dashboard"
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded bg-brand-yn-blue text-on-accent font-label text-label-lg hover:bg-brand-yn-blue-hover transition-colors shadow-sm"
        >
          <LayoutDashboard className="w-4 h-4" aria-hidden="true" />
          <span>Kembali ke Dashboard Admin</span>
        </Link>
      )}

      {/* Logout Button */}
      <button
        type="button"
        onClick={() => setLogoutConfirmOpen(true)}
        className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded bg-error-bg text-on-error-bg border border-error/20 font-label text-label-lg hover:opacity-95 transition-opacity duration-state-change"
      >
        <LogOut className="w-4 h-4" aria-hidden="true" />
        <span>Keluar dari Akun</span>
      </button>

      {/* Logout Confirmation Modal */}
      <Modal
        open={logoutConfirmOpen}
        onClose={() => !isLoggingOut && setLogoutConfirmOpen(false)}
        preventClose={isLoggingOut}
        title="Keluar dari Akun?"
        size="sm"
        footer={
          <>
            <Button
              variant="ghost"
              size="sm"
              disabled={isLoggingOut}
              onClick={() => setLogoutConfirmOpen(false)}
            >
              Batal
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={isLoggingOut}
              onClick={() => void handleLogout()}
            >
              Ya, Keluar
            </Button>
          </>
        }
      >
        <p className="font-body text-body-sm text-on-surface-muted">
          Anda perlu login kembali untuk melakukan absensi atau melihat riwayat kehadiran.
        </p>
      </Modal>

      {/* Edit Phone Modal */}
      <Modal
        open={phoneModalOpen}
        onClose={() => {
          if (!savingPhone) setPhoneModalOpen(false);
        }}
        preventClose={savingPhone}
        title="Ubah Nomor Telepon"
        size="sm"
      >
        <form noValidate onSubmit={(e) => void handleSavePhone(e)} className="flex flex-col gap-4">
          <Input
            label="Nomor Telepon / WhatsApp"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            maxLength={25}
            leftIcon={<Phone className="w-4 h-4" />}
            value={phoneValue}
            onChange={(e) => setPhoneValue(e.target.value)}
            placeholder="Contoh: 081234567890"
            hint="Gunakan format angka (08... atau +62...). Kosongkan untuk menghapus nomor."
            error={phoneError ?? undefined}
          />
          <div className="flex items-center justify-end gap-2.5">
            <Button
              variant="secondary"
              disabled={savingPhone}
              onClick={() => setPhoneModalOpen(false)}
            >
              Batal
            </Button>
            <Button type="submit" variant="primary" loading={savingPhone}>
              Simpan
            </Button>
          </div>
        </form>
      </Modal>

      {/* Change Password Modal */}
      <Modal
        open={passwordModalOpen}
        onClose={() => {
          if (!savingPassword) setPasswordModalOpen(false);
        }}
        preventClose={savingPassword}
        title="Ubah Kata Sandi"
        description="Gunakan 8–72 karakter. Setelah berhasil, semua sesi aktif akan keluar dan Anda perlu masuk ulang."
        size="sm"
      >
        <form noValidate onSubmit={(e) => void handleChangePassword(e)} className="flex flex-col gap-4">
          <Input
            label="Kata Sandi Saat Ini"
            type={showCurrentPassword ? 'text' : 'password'}
            autoComplete="current-password"
            maxLength={72}
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Masukkan kata sandi saat ini"
            rightElement={
              <button
                type="button"
                aria-label={showCurrentPassword ? 'Sembunyikan sandi saat ini' : 'Tampilkan sandi saat ini'}
                onClick={() => setShowCurrentPassword((prev) => !prev)}
                className="p-1 text-outline hover:text-on-surface rounded"
              >
                {showCurrentPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            }
          />
          <Input
            label="Kata Sandi Baru"
            type={showNewPassword ? 'text' : 'password'}
            autoComplete="new-password"
            minLength={8}
            maxLength={72}
            required
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Minimal 8 karakter"
            rightElement={
              <button
                type="button"
                aria-label={showNewPassword ? 'Sembunyikan sandi' : 'Tampilkan sandi'}
                onClick={() => setShowNewPassword((prev) => !prev)}
                className="p-1 text-outline hover:text-on-surface rounded"
              >
                {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            }
          />
          <Input
            label="Konfirmasi Kata Sandi Baru"
            type={showNewPassword ? 'text' : 'password'}
            autoComplete="new-password"
            minLength={8}
            maxLength={72}
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Ulangi kata sandi baru"
          />
          {passwordError && (
            <div role="alert" className="rounded bg-error-bg border border-error/30 px-3 py-2 text-body-sm text-on-error-bg">
              {passwordError}
            </div>
          )}
          <div className="flex items-center justify-end gap-2.5">
            <Button
              variant="secondary"
              disabled={savingPassword}
              onClick={() => setPasswordModalOpen(false)}
            >
              Batal
            </Button>
            <Button type="submit" variant="primary" loading={savingPassword}>
              Simpan Sandi
            </Button>
          </div>
        </form>
      </Modal>

      {/* Help Modal */}
      <Modal
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        title="Hubungi Admin Wilayah"
        size="sm"
        footer={
          <Button variant="primary" size="sm" onClick={() => setHelpOpen(false)}>
            Tutup
          </Button>
        }
      >
        <div className="flex flex-col gap-2.5 font-body text-body-md text-on-surface-muted">
          <p>
            Wilayah Operasional:{' '}
            <span className="font-label text-on-surface">
              {profile?.region?.name ?? 'Indonesia'}
            </span>
          </p>
          <p>
            Untuk kendala koreksi absensi, perubahan titik site penempatan, atau pembaruan kontrak, silakan hubungi koordinator lapangan atau Admin HR wilayah Anda dengan menyertakan{' '}
            <span className="font-mono text-mono-sm text-on-surface">
              NIK {profile?.employee_code ?? user?.employee_code ?? '-'}
            </span>
            .
          </p>
        </div>
      </Modal>
    </div>
  );
}

export default ProfilePage;
