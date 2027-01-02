import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Briefcase, CalendarDays, Database, MapPin, Plus, RotateCcw, Search, Sparkles, Trash2 } from 'lucide-react';
import {
  APP_CONSTANTS,
  INDONESIA_TIMEZONES,
  REGION_TIMEZONE_ABBR,
  REGION_TIMEZONE_LABELS,
  SatkerRequestSchema,
  type IndonesiaTimezone,
  type Satker,
  type SatkerConfig,
} from '@hris/shared';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input, Modal, QueryErrorState, Select, Textarea, useToast } from '@/components/ui';
import { useAuth } from '@/core/auth/AuthContext';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import {
  clearFormDraft,
  hasFormDraft,
  loadFormDraft,
  saveFormDraft,
} from '@/core/storage/formDraftCache';
import { getErrorMessage } from '@/features/admin-hr/formatters';
import {
  generateSatkerCode,
  validateLateFineTiers,
} from '@/features/admin-ops/codeGenerators';
import { useRegionFilter } from '@/core/region/RegionFilterContext';
import { formatDateShort } from '@/features/admin-ops/format';
import { BackupStatusPanel } from '@/features/admin-ops/BackupStatusPanel';
import { GeofenceMap } from '@/features/admin-ops/GeofenceMap';
import { HolidayCalendarPanel } from '@/features/admin-ops/HolidayCalendarPanel';
import { PositionsTabPanel } from '@/features/admin-ops/PositionsTabPanel';
import type { WorkLocationWithRegion } from '@/features/admin-ops/types';

type ActiveTab = 'geofencing' | 'holidays' | 'positions' | 'backups';

interface SatkerFormState {
  id: string | null;
  code: string;
  name: string;
  address: string;
  timezone: IndonesiaTimezone;
  latitude: string;
  longitude: string;
  radius_meters: number;
  is_active: boolean;
  config: SatkerConfig;
}

interface HolidayItem {
  id: string;
  satker_id: string | null;
  holiday_date: string;
  name: string;
}

interface HolidayFormState {
  satker_id: string; // '' means null (Nasional)
  holiday_date: string;
  name: string;
}

const DEFAULT_SATKER_CONFIG: SatkerConfig = {
  require_selfie: true,
  allow_wfh: false,
  allow_business_trip: true,
  allow_early_clock_out: false,
  default_late_tolerance_minutes: 5,
  cutoff_day: 31,
  late_fine_tiers: [],
};

function toMapLocation(s: Satker): WorkLocationWithRegion {
  return {
    id: s.id,
    region_id: s.id,
    name: s.name,
    address: s.address,
    latitude: s.latitude,
    longitude: s.longitude,
    radius_meters: s.radius_meters,
    is_active: s.is_active,
    created_at: s.created_at,
    updated_at: s.updated_at,
    region: {
      id: s.id,
      code: s.code,
      name: s.name,
      timezone: s.timezone,
    },
  };
}

export function RegionsGeofencingPage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { user, isSuperAdmin } = useAuth();
  const { regionId, activeTimezone } = useRegionFilter();

  const [activeTab, setActiveTab] = useState<ActiveTab>('geofencing');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedSatkerId, setSelectedSatkerId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  const [form, setForm] = useState<SatkerFormState>({
    id: null,
    code: '',
    name: '',
    address: '',
    timezone: 'Asia/Makassar',
    latitude: '-0.891700',
    longitude: '119.870700',
    radius_meters: APP_CONSTANTS.DEFAULT_RADIUS_M,
    is_active: true,
    config: { ...DEFAULT_SATKER_CONFIG },
  });

  const [deleteTarget, setDeleteTarget] = useState<Satker | null>(null);
  const [simLateMinutes, setSimLateMinutes] = useState<string>('15');

  // Holiday state
  const currentYear = new Date().getFullYear();
  const [holidayYear, setHolidayYear] = useState<number>(currentYear);
  const [holidayModalOpen, setHolidayModalOpen] = useState(false);
  const [holidayForm, setHolidayForm] = useState<HolidayFormState>({
    satker_id: isSuperAdmin ? '' : (user?.region_id ?? ''),
    holiday_date: `${currentYear}-01-01`,
    name: '',
  });
  const holidayDraftKey = 'modal:holiday:create';
  const holidayBaselineRef = useRef<string>('');
  const holidayHydratedRef = useRef(false);

  useEffect(() => {
    if (!holidayModalOpen) {
      holidayHydratedRef.current = false;
      return;
    }
    if (!holidayHydratedRef.current) {
      const base: HolidayFormState = {
        satker_id: isSuperAdmin ? '' : (user?.region_id ?? ''),
        holiday_date: `${currentYear}-01-01`,
        name: '',
      };
      holidayBaselineRef.current = JSON.stringify(base);
      if (hasFormDraft(holidayDraftKey)) {
        setHolidayForm(loadFormDraft(holidayDraftKey, base));
      }
      holidayHydratedRef.current = true;
    }
  }, [holidayModalOpen, isSuperAdmin, user?.region_id, currentYear]);

  useEffect(() => {
    if (!holidayModalOpen || !holidayHydratedRef.current) return;
    if (JSON.stringify(holidayForm) === holidayBaselineRef.current) {
      clearFormDraft(holidayDraftKey);
    } else {
      saveFormDraft(holidayDraftKey, holidayForm as unknown as Record<string, unknown>);
    }
  }, [holidayModalOpen, holidayForm]);
  const [deleteHolidayTarget, setDeleteHolidayTarget] = useState<HolidayItem | null>(null);

  // Fetch Satkers
  const {
    data: satkersRes,
    isLoading: isLoadingSatkers,
    isError: isErrorSatkers,
    error: satkersError,
    refetch: refetchSatkers,
  } = useQuery({
    queryKey: ['satkers', 'manage', regionId],
    queryFn: () =>
      apiClient.getPaginated<Satker[]>('/satkers', {
        query: { limit: 100 },
      }),
  });
  const satkers = useMemo(() => satkersRes?.data ?? [], [satkersRes?.data]);

  const filteredSatkers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return satkers.filter((s) => {
      if (regionId && s.id !== regionId) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q) ||
        s.address.toLowerCase().includes(q)
      );
    });
  }, [satkers, regionId, searchTerm]);

  const mapLocations = useMemo(() => filteredSatkers.map(toMapLocation), [filteredSatkers]);

  const applySatkerToForm = (s: Satker) => {
    setForm({
      id: s.id,
      code: s.code,
      name: s.name,
      address: s.address ?? '',
      timezone: s.timezone,
      latitude: String(s.latitude),
      longitude: String(s.longitude),
      radius_meters: s.radius_meters,
      is_active: s.is_active,
      config: { ...DEFAULT_SATKER_CONFIG, ...(s.config ?? {}) },
    });
  };

  const lastHydratedSatkerIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (isCreating) {
      lastHydratedSatkerIdRef.current = null;
      return;
    }
    if (filteredSatkers.length > 0) {
      const current = filteredSatkers.find((s) => s.id === selectedSatkerId);
      const target = current ?? filteredSatkers[0]!;
      if (target.id !== selectedSatkerId) {
        setSelectedSatkerId(target.id);
      }
      // Only hydrate form when the selected Satker actually changed (prevents background
      // refetches from silently wiping unsaved edits in the form).
      if (lastHydratedSatkerIdRef.current !== target.id) {
        lastHydratedSatkerIdRef.current = target.id;
        applySatkerToForm(target);
      }
    } else {
      lastHydratedSatkerIdRef.current = null;
      setSelectedSatkerId(null);
    }
  }, [filteredSatkers, selectedSatkerId, isCreating]);

  const handleSelectSatker = (s: Satker) => {
    if (saveSatkerMutation.isPending || deleteSatkerMutation.isPending) return;
    setIsCreating(false);
    setSelectedSatkerId(s.id);
    lastHydratedSatkerIdRef.current = s.id;
    applySatkerToForm(s);
  };

  const handleStartCreate = () => {
    if (saveSatkerMutation.isPending || deleteSatkerMutation.isPending) return;
    setIsCreating(true);
    setSelectedSatkerId(null);
    lastHydratedSatkerIdRef.current = null;
    setForm({
      id: null,
      code: '',
      name: '',
      address: '',
      timezone: 'Asia/Makassar',
      latitude: '-0.891700',
      longitude: '119.870700',
      radius_meters: APP_CONSTANTS.DEFAULT_RADIUS_M,
      is_active: true,
      config: { ...DEFAULT_SATKER_CONFIG },
    });
  };

  const saveSatkerMutation = useMutation({
    mutationFn: async (state: SatkerFormState) => {
      const sortedTiers = [...(state.config.late_fine_tiers ?? [])].sort(
        (a, b) => a.min_minutes - b.min_minutes,
      );
      const tierCheck = validateLateFineTiers(sortedTiers);
      if (!tierCheck.valid) {
        throw new Error(tierCheck.error ?? 'Aturan tier denda terlambat tidak valid.');
      }

      const payload = SatkerRequestSchema.parse({
        code: state.code,
        name: state.name,
        address: state.address,
        timezone: state.timezone,
        latitude: Number(state.latitude),
        longitude: Number(state.longitude),
        radius_meters: Number(state.radius_meters),
        is_active: state.is_active,
        config: {
          ...state.config,
          default_late_tolerance_minutes: Math.max(0, state.config.default_late_tolerance_minutes),
          cutoff_day: state.config.cutoff_day < 1 ? 31 : state.config.cutoff_day,
          late_fine_tiers: sortedTiers,
        },
      });

      if (state.id) {
        return apiClient.put<Satker>(`/satkers/${state.id}`, payload);
      }
      return apiClient.post<Satker>('/satkers', payload);
    },
    onSuccess: (saved, vars) => {
      toast.success(vars.id ? 'Satker diperbarui' : 'Satker ditambahkan', `${saved.code} — ${saved.name}`);
      setIsCreating(false);
      setSelectedSatkerId(saved.id);
      lastHydratedSatkerIdRef.current = saved.id;
      applySatkerToForm(saved);
      void queryClient.invalidateQueries({ queryKey: ['satkers'] });
      void queryClient.invalidateQueries({ queryKey: ['regions', 'global-filter'] });
    },
    onError: (err) => {
      toast.error('Gagal menyimpan Satker', getErrorMessage(err, 'Periksa isian form'));
    },
  });

  const deleteSatkerMutation = useMutation({
    mutationFn: (id: string) => apiClient.del(`/satkers/${id}`),
    onSuccess: () => {
      toast.success('Satker dinonaktifkan');
      setDeleteTarget(null);
      setSelectedSatkerId(null);
      void queryClient.invalidateQueries({ queryKey: ['satkers'] });
      void queryClient.invalidateQueries({ queryKey: ['regions', 'global-filter'] });
    },
    onError: (err) => {
      toast.error('Gagal menghapus Satker', err instanceof ApiClientError ? err.message : 'Satker masih memiliki karyawan aktif');
    },
  });

  // Holidays Query & Mutations
  const {
    data: holidays = [],
    isLoading: isLoadingHolidays,
    isError: isErrorHolidays,
    error: holidaysError,
    refetch: refetchHolidays,
  } = useQuery({
    queryKey: ['holidays', regionId, holidayYear],
    queryFn: () =>
      apiClient.get<HolidayItem[]>('/holidays', {
        query: { satker_id: regionId ?? undefined, year: holidayYear },
      }),
    enabled: activeTab === 'holidays',
  });

  const createHolidayMutation = useMutation({
    mutationFn: async (state: HolidayFormState) => {
      if (!state.holiday_date.trim()) {
        throw new Error('Tanggal libur wajib diisi.');
      }
      if (!state.name.trim()) {
        throw new Error('Nama hari libur wajib diisi.');
      }
      const effectiveSatkerId = isSuperAdmin
        ? state.satker_id || null
        : state.satker_id || user?.region_id || regionId || null;
      return apiClient.post<HolidayItem>('/holidays', {
        satker_id: effectiveSatkerId,
        holiday_date: state.holiday_date,
        name: state.name.trim(),
      });
    },
    onSuccess: () => {
      clearFormDraft(holidayDraftKey);
      toast.success('Hari libur ditambahkan');
      setHolidayModalOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['holidays'] });
    },
    onError: (err) => {
      toast.error('Gagal menyimpan hari libur', getErrorMessage(err, 'Periksa tanggal dan nama hari libur.'));
    },
  });

  const deleteHolidayMutation = useMutation({
    mutationFn: (id: string) => apiClient.del(`/holidays/${id}`),
    onSuccess: () => {
      toast.success('Hari libur dihapus');
      setDeleteHolidayTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['holidays'] });
    },
    onError: (err) => {
      toast.error('Gagal menghapus hari libur', err instanceof ApiClientError ? err.message : 'Terjadi kesalahan');
    },
  });

  const draftCenter = useMemo(() => {
    const lat = Number(form.latitude);
    const lng = Number(form.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return { lat, lng };
  }, [form.latitude, form.longitude]);

  const satkerNameMap = useMemo(() => {
    const m = new Map<string, Satker>();
    satkers.forEach((s) => m.set(s.id, s));
    return m;
  }, [satkers]);

  return (
    <div className="flex flex-col gap-5">
      {/* Sub-navigation bar */}
      <div className="bg-surface-card border border-border rounded-md px-4 py-3 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" className="inline-flex bg-surface-muted p-1 rounded border border-border gap-1">
          <button
            type="button"
            role="tab"
            data-testid="admin-wilayah-tab-geofencing"
            aria-selected={activeTab === 'geofencing'}
            onClick={() => setActiveTab('geofencing')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-sm font-label text-label-md transition-colors ${
              activeTab === 'geofencing'
                ? 'bg-surface-card text-on-surface-card shadow-sm'
                : 'text-on-surface-muted hover:text-on-surface'
            }`}
          >
            <MapPin className="w-4 h-4" />
            <span>Satker & Geofencing</span>
          </button>
          <button
            type="button"
            role="tab"
            data-testid="admin-wilayah-tab-holidays"
            aria-selected={activeTab === 'holidays'}
            onClick={() => setActiveTab('holidays')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-sm font-label text-label-md transition-colors ${
              activeTab === 'holidays'
                ? 'bg-surface-card text-on-surface-card shadow-sm'
                : 'text-on-surface-muted hover:text-on-surface'
            }`}
          >
            <CalendarDays className="w-4 h-4" />
            <span>Kalender Hari Libur</span>
          </button>
          <button
            type="button"
            role="tab"
            data-testid="admin-wilayah-tab-positions"
            aria-selected={activeTab === 'positions'}
            onClick={() => setActiveTab('positions')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-sm font-label text-label-md transition-colors ${
              activeTab === 'positions'
                ? 'bg-surface-card text-on-surface-card shadow-sm'
                : 'text-on-surface-muted hover:text-on-surface'
            }`}
          >
            <Briefcase className="w-4 h-4" />
            <span>Master Jabatan</span>
          </button>
          {isSuperAdmin && (
            <button
              type="button"
              role="tab"
              data-testid="admin-wilayah-tab-backups"
              aria-selected={activeTab === 'backups'}
              onClick={() => setActiveTab('backups')}
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-sm font-label text-label-md transition-colors ${
                activeTab === 'backups'
                  ? 'bg-surface-card text-on-surface-card shadow-sm'
                  : 'text-on-surface-muted hover:text-on-surface'
              }`}
            >
              <Database className="w-4 h-4" />
              <span>Backup Sistem</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeTab === 'geofencing' && isSuperAdmin && (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus className="w-4 h-4" />}
              onClick={handleStartCreate}
            >
              Tambah Satker
            </Button>
          )}
        </div>
      </div>

      {activeTab === 'geofencing' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 bg-surface-card border border-border rounded-md shadow-sm overflow-hidden lg:h-[calc(100vh-12.5rem)] lg:min-h-[620px]">
          {/* Left Panel (3 cols): Satkers List */}
          <section className="lg:col-span-3 border-b lg:border-b-0 lg:border-r border-border flex flex-col min-h-0 max-h-[340px] lg:max-h-none bg-surface-card">
            <header className="p-3.5 border-b border-border flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-title text-title-md text-on-surface-card">
                  Daftar Satker
                </h2>
                <Badge variant="accent">{filteredSatkers.length}</Badge>
              </div>
              <Input
                type="search"
                placeholder="Cari kode / nama Satker..."
                leftIcon={<Search className="w-4 h-4" />}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </header>

            <div className="p-3 flex flex-col gap-2 overflow-y-auto flex-1">
              {isLoadingSatkers ? (
                <div className="flex flex-col gap-2.5">
                  {Array.from({ length: 4 }).map((_, idx) => (
                    <div key={idx} className="h-20 rounded-md bg-surface-muted animate-pulse" />
                  ))}
                </div>
              ) : isErrorSatkers ? (
                <QueryErrorState
                  title="Gagal memuat Satker"
                  message={getErrorMessage(satkersError, 'Daftar Satker tidak dapat dimuat.')}
                  onRetry={() => void refetchSatkers()}
                />
              ) : filteredSatkers.length === 0 ? (
                <p className="font-body text-body-sm text-outline text-center py-8 px-2">
                  Belum ada Satker terdaftar. Klik &ldquo;Tambah Satker&rdquo; untuk membuat Satker pertama.
                </p>
              ) : (
                filteredSatkers.map((s) => {
                  const selected = s.id === selectedSatkerId && !isCreating;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => handleSelectSatker(s)}
                      className={`w-full text-left p-3 rounded-md border transition-colors ${
                        selected
                          ? 'bg-accent-bg border-accent border-l-4 shadow-sm'
                          : 'bg-surface-card border-border hover:bg-[#EDF2F8]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-label text-label-md text-[#162032] truncate">
                          {s.name}
                        </span>
                        <Badge variant={s.is_active ? 'success' : 'muted'}>
                          {s.is_active ? 'Aktif' : 'Nonaktif'}
                        </Badge>
                      </div>
                      <p className="font-mono text-[11px] text-accent mt-0.5">{s.code}</p>
                      <p className="font-body text-body-sm text-[#5B677A] mt-1 line-clamp-1">
                        {s.address}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 mt-2 font-mono text-[11px] text-[#5B677A]">
                        <span className="px-1.5 py-0.5 rounded bg-surface-muted border border-border">
                          {REGION_TIMEZONE_ABBR[s.timezone]}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-surface-muted border border-border">
                          {s.radius_meters}m
                        </span>
                        {s.config?.allow_wfh && (
                          <span className="px-1.5 py-0.5 rounded bg-[#E6F3EE] text-[#165E43]">
                            WFH
                          </span>
                        )}
                        {(s.config?.allow_business_trip ?? true) && (
                          <span className="px-1.5 py-0.5 rounded bg-accent-bg text-on-accent-bg">
                            Dinas Luar
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </section>

          {/* Center Panel (5 cols): Unobstructed Interactive Map (isolated stacking context) */}
          <section className="lg:col-span-5 relative isolate z-0 min-h-[420px] lg:min-h-0 flex flex-col bg-surface-muted overflow-hidden">
            <GeofenceMap
              locations={mapLocations}
              selectedId={selectedSatkerId}
              draftCenter={draftCenter}
              draftRadius={form.radius_meters}
              isPickingLocation={isSuperAdmin}
              onSelectLocation={(loc) => {
                const found = satkers.find((s) => s.id === loc.id);
                if (found) handleSelectSatker(found);
              }}
              onMapClick={(lat, lng) => {
                if (!isSuperAdmin) return;
                setForm((prev) => ({
                  ...prev,
                  latitude: lat.toFixed(6),
                  longitude: lng.toFixed(6),
                }));
              }}
            />

            {draftCenter && (
              <div className="pointer-events-none absolute top-3 left-3 z-[450] bg-surface-card/95 border border-border rounded-full px-3 py-1.5 shadow-sm flex items-center gap-2 font-mono text-[11px] text-[#162032]">
                <MapPin className="w-3.5 h-3.5 text-accent shrink-0" aria-hidden="true" />
                <span>
                  {draftCenter.lat.toFixed(5)}, {draftCenter.lng.toFixed(5)} • {form.radius_meters}m
                </span>
              </div>
            )}
          </section>

          {/* Right Panel (4 cols): Dedicated Non-Overlapping Satker & Contract Config Form */}
          <aside className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-border bg-surface-card flex flex-col min-h-0">
            <header className="px-4 py-3 border-b border-border flex items-center justify-between gap-2 shrink-0 bg-[#F4F7FB]/60">
              <h3 className="font-title text-title-md text-[#162032]">
                {isCreating ? 'Tambah Satker Baru' : form.id ? 'Detail & Config Satker' : 'Pilih Satker'}
              </h3>
              {!isSuperAdmin && <Badge variant="muted">Read Only</Badge>}
            </header>

            <form
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                if (!isSuperAdmin) return;
                saveSatkerMutation.mutate(form);
              }}
              className="flex-1 min-h-0 flex flex-col"
            >
              <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3.5">
                {!isSuperAdmin && (
                  <div className="rounded border border-info/30 bg-info-bg px-3 py-2 text-body-sm text-on-info-bg">
                    Mode <strong>Hanya Baca (Read Only)</strong> — perubahan data Satker, koordinat geofence, dan aturan kontrak hanya dapat dilakukan oleh Admin.
                  </div>
                )}
                <div className="flex flex-col gap-2.5">
                  <span className="font-label text-label-sm uppercase tracking-wider text-[#5B677A]">
                    1. Identitas Satker
                  </span>
                  <div className="grid grid-cols-3 gap-2 items-end">
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center justify-between gap-1">
                        <label
                          htmlFor="satker-code-input"
                          className="font-label text-label-md text-on-surface"
                        >
                          Kode <span className="text-error">*</span>
                        </label>
                        {isSuperAdmin && (
                          <button
                            type="button"
                            title="Generate kode Satker otomatis"
                            data-testid="admin-wilayah-autogen-code-btn"
                            onClick={() =>
                              setForm((p) => ({
                                ...p,
                                code: generateSatkerCode(p.name),
                              }))
                            }
                            className="inline-flex items-center gap-1 font-label text-[11px] text-accent hover:underline"
                          >
                            <Sparkles className="w-3 h-3" aria-hidden="true" />
                            Auto
                          </button>
                        )}
                      </div>
                      <Input
                        id="satker-code-input"
                        maxLength={20}
                        value={form.code}
                        disabled={!isSuperAdmin}
                        onChange={(e) => setForm((p) => ({ ...p, code: e.target.value }))}
                        placeholder="STK-PLW-01"
                        required
                      />
                    </div>
                    <div className="col-span-2">
                      <Select
                        label="Zona Waktu"
                        value={form.timezone}
                        disabled={!isSuperAdmin}
                        onChange={(e) => setForm((p) => ({ ...p, timezone: e.target.value as IndonesiaTimezone }))}
                        options={INDONESIA_TIMEZONES.map((tz) => ({
                          value: tz,
                          label: REGION_TIMEZONE_LABELS[tz],
                        }))}
                      />
                    </div>
                  </div>

                  <Input
                    label="Nama Satker / Kantor Klien"
                    maxLength={120}
                    value={form.name}
                    disabled={!isSuperAdmin}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder="Kantor Pelayanan Palu"
                    required
                  />

                  <Textarea
                    label="Alamat Lengkap"
                    rows={2}
                    maxLength={500}
                    value={form.address}
                    disabled={!isSuperAdmin}
                    onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
                    placeholder="Jl. Moh. Yamin No. 12, Palu"
                    required
                  />
                </div>

                <div className="border-t border-border pt-3 flex flex-col gap-2.5">
                  <span className="font-label text-label-sm uppercase tracking-wider text-[#5B677A]">
                    2. Koordinat &amp; Radius Geofence
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      label="Latitude"
                      type="number"
                      step="any"
                      inputMode="decimal"
                      min={-90}
                      max={90}
                      value={form.latitude}
                      disabled={!isSuperAdmin}
                      onChange={(e) => setForm((p) => ({ ...p, latitude: e.target.value }))}
                      required
                    />
                    <Input
                      label="Longitude"
                      type="number"
                      step="any"
                      inputMode="decimal"
                      min={-180}
                      max={180}
                      value={form.longitude}
                      disabled={!isSuperAdmin}
                      onChange={(e) => setForm((p) => ({ ...p, longitude: e.target.value }))}
                      required
                    />
                  </div>

                  <div className="flex flex-col gap-1.5 bg-[#F4F7FB] border border-border rounded p-2.5">
                    <div className="flex items-center justify-between gap-2 text-label-sm font-label text-[#162032]">
                      <span>Radius Geofence (meter)</span>
                      <input
                        type="number"
                        aria-label="Radius Geofence dalam meter"
                        inputMode="numeric"
                        min={10}
                        max={5000}
                        step={10}
                        disabled={!isSuperAdmin}
                        value={form.radius_meters}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v)) {
                            setForm((p) => ({ ...p, radius_meters: Math.max(10, Math.min(5000, Math.round(v))) }));
                          }
                        }}
                        className="w-24 rounded border border-border bg-surface-card px-2 py-0.5 text-right font-mono text-label-sm text-accent font-semibold"
                      />
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={5000}
                      step={10}
                      disabled={!isSuperAdmin}
                      value={form.radius_meters}
                      onChange={(e) => setForm((p) => ({ ...p, radius_meters: Number(e.target.value) }))}
                      className="w-full accent-[#0B63CE]"
                    />
                  </div>
                </div>

                <div className="border-t border-border pt-3 flex flex-col gap-2.5">
                  <span className="font-label text-label-sm uppercase tracking-wider text-[#5B677A]">
                    3. Aturan Kontrak Satker
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      label="Toleransi Telat (mnt)"
                      type="number"
                      inputMode="numeric"
                      step={1}
                      min={0}
                      max={120}
                      disabled={!isSuperAdmin}
                      value={
                        form.config.default_late_tolerance_minutes < 0
                          ? ''
                          : String(form.config.default_late_tolerance_minutes)
                      }
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (raw === '') {
                          setForm((p) => ({
                            ...p,
                            config: { ...p.config, default_late_tolerance_minutes: -1 },
                          }));
                          return;
                        }
                        const parsed = Number(raw);
                        if (Number.isFinite(parsed)) {
                          setForm((p) => ({
                            ...p,
                            config: {
                              ...p.config,
                              default_late_tolerance_minutes: Math.max(0, Math.min(120, Math.round(parsed))),
                            },
                          }));
                        }
                      }}
                      onBlur={() => {
                        if (form.config.default_late_tolerance_minutes < 0) {
                          setForm((p) => ({
                            ...p,
                            config: { ...p.config, default_late_tolerance_minutes: 0 },
                          }));
                        }
                      }}
                    />
                    <Input
                      label="Cut-off Bulanan (Tgl)"
                      type="number"
                      inputMode="numeric"
                      step={1}
                      min={1}
                      max={31}
                      disabled={!isSuperAdmin}
                      value={form.config.cutoff_day < 1 ? '' : String(form.config.cutoff_day)}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (raw === '') {
                          setForm((p) => ({
                            ...p,
                            config: { ...p.config, cutoff_day: 0 },
                          }));
                          return;
                        }
                        const parsed = Number(raw);
                        if (Number.isFinite(parsed)) {
                          setForm((p) => ({
                            ...p,
                            config: {
                              ...p.config,
                              cutoff_day: Math.max(1, Math.min(31, Math.round(parsed))),
                            },
                          }));
                        }
                      }}
                      onBlur={() => {
                        if (form.config.cutoff_day < 1) {
                          setForm((p) => ({
                            ...p,
                            config: { ...p.config, cutoff_day: 31 },
                          }));
                        }
                      }}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1 text-body-sm text-[#162032]">
                    <label className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        disabled={!isSuperAdmin}
                        checked={form.config.require_selfie}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, config: { ...p.config, require_selfie: e.target.checked } }))
                        }
                      />
                      Wajib Selfie
                    </label>
                    <label className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        disabled={!isSuperAdmin}
                        checked={form.config.allow_wfh}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, config: { ...p.config, allow_wfh: e.target.checked } }))
                        }
                      />
                      Izinkan WFH
                    </label>
                    <label className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        data-testid="admin-wilayah-allow-business-trip-checkbox"
                        disabled={!isSuperAdmin}
                        checked={form.config.allow_business_trip ?? true}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            config: { ...p.config, allow_business_trip: e.target.checked },
                          }))
                        }
                      />
                      Izinkan Dinas Luar
                    </label>
                    <label className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        disabled={!isSuperAdmin}
                        checked={form.config.allow_early_clock_out}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            config: { ...p.config, allow_early_clock_out: e.target.checked },
                          }))
                        }
                      />
                      Pulang Cepat
                    </label>
                    <label className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        disabled={!isSuperAdmin}
                        checked={form.is_active}
                        onChange={(e) => setForm((p) => ({ ...p, is_active: e.target.checked }))}
                      />
                      Satker Aktif
                    </label>
                  </div>

                  {/* 3b. Custom Hari Boleh WFH (Wave 7B Shell) */}
                  {form.config.allow_wfh && (
                    <div
                      className="rounded border border-border bg-surface px-3 py-2.5 flex flex-col gap-2"
                      data-testid="admin-wilayah-wfh-days"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-label text-[12px] text-on-surface-card">
                          Hari Boleh WFH (Opsional)
                        </span>
                        <span className="font-body text-[11px] text-outline">
                          {(form.config.wfh_allowed_days?.length ?? 0) === 0
                            ? 'Semua hari diizinkan'
                            : `${form.config.wfh_allowed_days?.length ?? 0} hari dipilih`}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {(
                          [
                            [1, 'Sen'],
                            [2, 'Sel'],
                            [3, 'Rab'],
                            [4, 'Kam'],
                            [5, 'Jum'],
                            [6, 'Sab'],
                            [7, 'Min'],
                          ] as const
                        ).map(([isoDay, label]) => {
                          const current = form.config.wfh_allowed_days ?? [];
                          const active = current.includes(isoDay);
                          return (
                            <button
                              key={isoDay}
                              type="button"
                              disabled={!isSuperAdmin}
                              aria-pressed={active}
                              onClick={() => {
                                setForm((p) => {
                                  const prev = p.config.wfh_allowed_days ?? [];
                                  const next = prev.includes(isoDay)
                                    ? prev.filter((d) => d !== isoDay)
                                    : [...prev, isoDay].sort((a, b) => a - b);
                                  return {
                                    ...p,
                                    config: {
                                      ...p.config,
                                      wfh_allowed_days: next.length > 0 ? next : null,
                                    },
                                  };
                                });
                              }}
                              className={`px-2.5 py-1 rounded text-[11px] font-label border transition-colors disabled:opacity-60 ${
                                active
                                  ? 'bg-accent text-white border-accent'
                                  : 'bg-surface-card text-on-surface-muted border-border hover:text-on-surface'
                              }`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                      <p className="font-body text-[11px] text-outline">
                        Kosongkan pilihan jika WFH berlaku setiap hari. Contoh: pilih <strong>Jum</strong> untuk WFH khusus hari Jumat.
                      </p>
                    </div>
                  )}

                  {/* 4. Tier Denda Terlambat */}
                  <div className="border-t border-border pt-3 mt-1 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-col">
                        <span className="font-label text-label-sm uppercase tracking-wider text-[#5B677A]">
                          4. Tier Denda Terlambat
                        </span>
                        <span className="font-body text-[11px] text-outline">
                          Rentang durasi telat (menit) dan nominal denda (IDR).
                        </span>
                      </div>
                      {isSuperAdmin && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          data-testid="admin-wilayah-add-tier-btn"
                          leftIcon={<Plus className="w-3.5 h-3.5" />}
                          onClick={() =>
                            setForm((p) => {
                              const prevTiers = [...(p.config.late_fine_tiers ?? [])];
                              if (
                                prevTiers.length > 0 &&
                                prevTiers[prevTiers.length - 1]!.max_minutes === null
                              ) {
                                const last = prevTiers[prevTiers.length - 1]!;
                                prevTiers[prevTiers.length - 1] = {
                                  ...last,
                                  max_minutes: last.min_minutes + 14,
                                };
                              }
                              const finiteMaxes = prevTiers
                                .map((t) => t.max_minutes)
                                .filter((v): v is number => typeof v === 'number' && v > 0);
                              const lastMax =
                                finiteMaxes.length > 0 ? Math.max(...finiteMaxes) : 0;
                              const nextMin = lastMax > 0 ? lastMax + 1 : 1;
                              const nextMax = nextMin + 14;
                              return {
                                ...p,
                                config: {
                                  ...p.config,
                                  late_fine_tiers: [
                                    ...prevTiers,
                                    { min_minutes: nextMin, max_minutes: nextMax, amount_idr: 15000 },
                                  ],
                                },
                              };
                            })
                          }
                        >
                          Tambah Tier
                        </Button>
                      )}
                    </div>

                    {(() => {
                      const tiers = form.config.late_fine_tiers ?? [];
                      const tierCheck = validateLateFineTiers(tiers);
                      return (
                        <>
                          {tiers.length === 0 ? (
                            <p className="rounded border border-dashed border-border bg-surface px-3 py-2.5 font-body text-[12px] text-outline">
                              Belum ada aturan denda keterlambatan (Rp 0). Klik <strong>Tambah Tier</strong> untuk menambahkan rentang.
                            </p>
                          ) : (
                            <div className="flex flex-col gap-2" data-testid="admin-wilayah-fine-tiers">
                              <div className="grid grid-cols-12 gap-1.5 px-1 text-[11px] font-label text-outline">
                                <span className="col-span-3">Min (mnt)</span>
                                <span className="col-span-3">Maks (mnt)</span>
                                <span className="col-span-5">Nominal Denda (IDR)</span>
                                <span className="col-span-1" />
                              </div>
                              {tiers.map((tier, idx) => (
                                <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                                  <input
                                    type="number"
                                    min={1}
                                    step={1}
                                    aria-label={`Menit minimum tier ${idx + 1}`}
                                    disabled={!isSuperAdmin}
                                    value={tier.min_minutes <= 0 ? '' : tier.min_minutes}
                                    onChange={(e) => {
                                      const raw = e.target.value;
                                      const val = raw === '' ? 0 : Math.round(Number(raw));
                                      if (!Number.isFinite(val)) return;
                                      setForm((p) => {
                                        const next = [...(p.config.late_fine_tiers ?? [])];
                                        next[idx] = { ...next[idx]!, min_minutes: val };
                                        return { ...p, config: { ...p.config, late_fine_tiers: next } };
                                      });
                                    }}
                                    onBlur={() => {
                                      if (tier.min_minutes < 1) {
                                        setForm((p) => {
                                          const next = [...(p.config.late_fine_tiers ?? [])];
                                          if (next[idx]) next[idx] = { ...next[idx]!, min_minutes: 1 };
                                          return { ...p, config: { ...p.config, late_fine_tiers: next } };
                                        });
                                      }
                                    }}
                                    className="col-span-3 rounded border border-border bg-surface-card px-2 py-1.5 font-mono text-[12px] tabular-nums disabled:opacity-60"
                                  />
                                  <input
                                    type="number"
                                    min={1}
                                    step={1}
                                    aria-label={`Menit maksimum tier ${idx + 1}`}
                                    placeholder={idx === tiers.length - 1 ? '∞' : ''}
                                    title={
                                      idx === tiers.length - 1
                                        ? 'Kosongkan untuk rentang terbuka (≥ menit minimum)'
                                        : undefined
                                    }
                                    disabled={!isSuperAdmin}
                                    value={tier.max_minutes === null || tier.max_minutes <= 0 ? '' : tier.max_minutes}
                                    onChange={(e) => {
                                      const raw = e.target.value;
                                      const val = raw === '' ? null : Math.round(Number(raw));
                                      if (val !== null && !Number.isFinite(val)) return;
                                      setForm((p) => {
                                        const next = [...(p.config.late_fine_tiers ?? [])];
                                        next[idx] = { ...next[idx]!, max_minutes: val };
                                        return { ...p, config: { ...p.config, late_fine_tiers: next } };
                                      });
                                    }}
                                    onBlur={() => {
                                      if (tier.max_minutes !== null && tier.max_minutes < 1) {
                                        setForm((p) => {
                                          const next = [...(p.config.late_fine_tiers ?? [])];
                                          if (next[idx]) {
                                            next[idx] = {
                                              ...next[idx]!,
                                              max_minutes: Math.max(1, next[idx]!.min_minutes),
                                            };
                                          }
                                          return { ...p, config: { ...p.config, late_fine_tiers: next } };
                                        });
                                      }
                                    }}
                                    className="col-span-3 rounded border border-border bg-surface-card px-2 py-1.5 font-mono text-[12px] tabular-nums disabled:opacity-60"
                                  />
                                  <input
                                    type="number"
                                    min={0}
                                    step={1000}
                                    aria-label={`Nominal denda IDR tier ${idx + 1}`}
                                    disabled={!isSuperAdmin}
                                    value={tier.amount_idr < 0 ? '' : tier.amount_idr}
                                    onChange={(e) => {
                                      const raw = e.target.value;
                                      const val = raw === '' ? -1 : Math.max(0, Math.round(Number(raw)));
                                      if (!Number.isFinite(val)) return;
                                      setForm((p) => {
                                        const next = [...(p.config.late_fine_tiers ?? [])];
                                        next[idx] = { ...next[idx]!, amount_idr: val };
                                        return { ...p, config: { ...p.config, late_fine_tiers: next } };
                                      });
                                    }}
                                    onBlur={() => {
                                      if (tier.amount_idr < 0) {
                                        setForm((p) => {
                                          const next = [...(p.config.late_fine_tiers ?? [])];
                                          if (next[idx]) next[idx] = { ...next[idx]!, amount_idr: 0 };
                                          return { ...p, config: { ...p.config, late_fine_tiers: next } };
                                        });
                                      }
                                    }}
                                    className="col-span-5 rounded border border-border bg-surface-card px-2 py-1.5 font-mono text-[12px] text-right tabular-nums disabled:opacity-60"
                                  />
                                  <div className="col-span-1 flex justify-end">
                                    {isSuperAdmin && (
                                      <button
                                        type="button"
                                        aria-label={`Hapus tier ${idx + 1}`}
                                        onClick={() =>
                                          setForm((p) => ({
                                            ...p,
                                            config: {
                                              ...p.config,
                                              late_fine_tiers: (p.config.late_fine_tiers ?? []).filter(
                                                (_, i) => i !== idx,
                                              ),
                                            },
                                          }))
                                        }
                                        className="p-1.5 rounded text-outline hover:text-error hover:bg-error-bg"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                          {!tierCheck.valid && tierCheck.error && (
                            <p className="rounded border border-error/30 bg-error-bg px-2.5 py-1.5 font-body text-[12px] text-on-error-bg">
                              {tierCheck.error}
                            </p>
                          )}
                          {tiers.length > 0 && tierCheck.valid && (
                            <div className="rounded border border-border bg-surface px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[12px]">
                              <div className="flex items-center gap-2">
                                <span className="font-label text-outline">Simulasi Telat:</span>
                                <input
                                  type="number"
                                  min={0}
                                  max={600}
                                  aria-label="Simulasi menit keterlambatan"
                                  value={simLateMinutes}
                                  onChange={(e) => setSimLateMinutes(e.target.value)}
                                  className="w-16 rounded border border-border bg-surface-card px-2 py-0.5 font-mono text-[12px] tabular-nums"
                                />
                                <span className="font-body text-outline">menit</span>
                              </div>
                              <span className="font-label text-on-surface-card tabular-nums">
                                {(() => {
                                  const m = Math.max(0, Math.round(Number(simLateMinutes) || 0));
                                  const tol = Math.max(0, form.config.default_late_tolerance_minutes ?? 0);
                                  if (m <= tol) return 'Estimasi: Rp 0 (dalam toleransi)';
                                  const matched = tiers.find(
                                    (t) =>
                                      m >= t.min_minutes &&
                                      (t.max_minutes === null || m <= t.max_minutes),
                                  );
                                  if (!matched) return 'Estimasi: Rp 0 (di luar rentang tier)';
                                  return `Estimasi Denda: Rp ${matched.amount_idr.toLocaleString('id-ID')}`;
                                })()}
                              </span>
                            </div>
                          )}
                        </>
                      );
                    })()}
                  </div>
                </div>
              </div>

              {isSuperAdmin && (
                <div className="px-4 py-3 border-t border-border bg-[#F4F7FB]/60 flex items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    data-testid="admin-wilayah-satker-reset-btn"
                    leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                    onClick={() => {
                      if (form.id) {
                        const existing = satkers.find((s) => s.id === form.id);
                        if (existing) {
                          applySatkerToForm(existing);
                          return;
                        }
                      }
                      handleStartCreate();
                    }}
                  >
                    Reset
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    fullWidth
                    loading={saveSatkerMutation.isPending}
                  >
                    {form.id ? 'Simpan Perubahan' : 'Buat Satker'}
                  </Button>
                  {form.id && (
                    <Button
                      type="button"
                      variant="danger"
                      size="sm"
                      aria-label="Hapus Satker"
                      onClick={() => {
                        const target = satkers.find((s) => s.id === form.id);
                        if (target) setDeleteTarget(target);
                      }}
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  )}
                </div>
              )}
            </form>
          </aside>
        </div>
      ) : activeTab === 'positions' ? (
        <PositionsTabPanel />
      ) : activeTab === 'backups' && isSuperAdmin ? (
        <BackupStatusPanel />
      ) : (
        <HolidayCalendarPanel
          holidayYear={holidayYear}
          onYearChange={setHolidayYear}
          currentYear={currentYear}
          customHolidays={holidays}
          isLoadingCustom={isLoadingHolidays}
          isErrorCustom={isErrorHolidays}
          customErrorMessage={
            isErrorHolidays
              ? getErrorMessage(holidaysError, 'Daftar hari libur gagal diambil dari server.')
              : undefined
          }
          onRetryCustom={() => void refetchHolidays()}
          satkerNameMap={satkerNameMap}
          timeZone={activeTimezone}
          onAddCustom={(prefill) => {
            clearFormDraft(holidayDraftKey);
            holidayHydratedRef.current = false;
            setHolidayForm({
              satker_id: isSuperAdmin ? (regionId ?? '') : (user?.region_id ?? ''),
              holiday_date: prefill?.date ?? `${holidayYear}-01-01`,
              name: prefill?.name ?? '',
            });
            setHolidayModalOpen(true);
          }}
          onDeleteCustom={(h) => setDeleteHolidayTarget(h)}
        />
      )}

      {/* Delete Satker Confirmation */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => !deleteSatkerMutation.isPending && setDeleteTarget(null)}
        preventClose={deleteSatkerMutation.isPending}
        title="Nonaktifkan Satker?"
        size="sm"
        footer={
          <>
            <Button
              variant="ghost"
              size="sm"
              disabled={deleteSatkerMutation.isPending}
              onClick={() => setDeleteTarget(null)}
            >
              Batal
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={deleteSatkerMutation.isPending}
              onClick={() => {
                if (deleteSatkerMutation.isPending || !deleteTarget) return;
                deleteSatkerMutation.mutate(deleteTarget.id);
              }}
            >
              Nonaktifkan
            </Button>
          </>
        }
      >
        <p className="font-body text-body-sm text-on-surface-muted">
          Satker <strong>{deleteTarget?.name}</strong> akan dinonaktifkan (soft delete). Aksi ditolak jika masih ada karyawan aktif di Satker ini.
        </p>
      </Modal>

      {/* Create Holiday Modal */}
      <Modal
        open={holidayModalOpen}
        onClose={() => !createHolidayMutation.isPending && setHolidayModalOpen(false)}
        preventClose={createHolidayMutation.isPending}
        title="Tambah Hari Libur"
        size="sm"
        footer={
          <>
            <Button
              variant="ghost"
              size="sm"
              disabled={createHolidayMutation.isPending}
              onClick={() => setHolidayModalOpen(false)}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="create-holiday-form"
              variant="primary"
              size="sm"
              loading={createHolidayMutation.isPending}
            >
              Simpan
            </Button>
          </>
        }
      >
        <form
          id="create-holiday-form"
          noValidate
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (createHolidayMutation.isPending) return;
            createHolidayMutation.mutate(holidayForm);
          }}
        >
          <p className="font-body text-body-sm text-outline">
            Hari libur yang sudah tersimpan tidak dapat diedit; untuk merevisi, hapus lalu buat ulang.
          </p>
          <Select
            label="Cakupan Satker"
            disabled={!isSuperAdmin}
            hint={!isSuperAdmin ? 'HRD hanya dapat menambahkan hari libur untuk Satkernya.' : undefined}
            value={isSuperAdmin ? holidayForm.satker_id : (holidayForm.satker_id || user?.region_id || regionId || '')}
            onChange={(e) => setHolidayForm((p) => ({ ...p, satker_id: e.target.value }))}
            options={[
              ...(isSuperAdmin ? [{ value: '', label: 'Nasional (Semua Satker)' }] : []),
              ...satkers.map((s) => ({ value: s.id, label: `${s.code} — ${s.name}` })),
            ]}
          />
          <Input
            label="Tanggal Libur"
            type="date"
            value={holidayForm.holiday_date}
            onChange={(e) => setHolidayForm((p) => ({ ...p, holiday_date: e.target.value }))}
            required
          />
          <Input
            label="Nama Hari Libur"
            maxLength={120}
            value={holidayForm.name}
            onChange={(e) => setHolidayForm((p) => ({ ...p, name: e.target.value }))}
            placeholder="Hari Raya Idul Fitri"
            required
          />
        </form>
      </Modal>

      {/* Delete Holiday Confirmation */}
      <Modal
        open={Boolean(deleteHolidayTarget)}
        onClose={() => !deleteHolidayMutation.isPending && setDeleteHolidayTarget(null)}
        preventClose={deleteHolidayMutation.isPending}
        title="Hapus Hari Libur?"
        size="sm"
        footer={
          <>
            <Button
              variant="ghost"
              size="sm"
              disabled={deleteHolidayMutation.isPending}
              onClick={() => setDeleteHolidayTarget(null)}
            >
              Batal
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={deleteHolidayMutation.isPending}
              onClick={() => {
                if (deleteHolidayMutation.isPending || !deleteHolidayTarget) return;
                deleteHolidayMutation.mutate(deleteHolidayTarget.id);
              }}
            >
              Hapus
            </Button>
          </>
        }
      >
        <p className="font-body text-body-sm text-on-surface-muted">
          Hapus hari libur <strong>{deleteHolidayTarget?.name}</strong> ({deleteHolidayTarget?.holiday_date})?
        </p>
      </Modal>
    </div>
  );
}

export default RegionsGeofencingPage;
