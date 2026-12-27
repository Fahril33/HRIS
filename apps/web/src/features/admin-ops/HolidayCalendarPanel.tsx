import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  InfoTooltip,
  Input,
  QueryErrorState,
  Select,
  useToast,
} from '@/components/ui';
import { formatDateShort, getLocalTodayIso } from './format';
import { cn } from '@/lib/cn';

export interface CustomHolidayItem {
  id: string;
  satker_id: string | null;
  holiday_date: string;
  name: string;
  created_at?: string;
}

export interface PublicHolidayItem {
  date: string;
  name: string;
  is_national_holiday: boolean;
}

type DetailScope = 'day' | 'month' | 'year';

const MONTH_NAMES = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const WEEKDAY_LABELS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function normalizeIsoDate(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  // Match YYYY-MM-DD or YYYY-M-D
  const m = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return null;
  return `${m[1]}-${pad2(Number(m[2]))}-${pad2(Number(m[3]))}`;
}

export function parsePublicHolidayPayload(payload: unknown): PublicHolidayItem[] {
  const list = Array.isArray(payload)
    ? payload
    : payload && typeof payload === 'object' && Array.isArray((payload as { data?: unknown }).data)
      ? (payload as { data: unknown[] }).data
      : [];

  const seen = new Set<string>();
  const out: PublicHolidayItem[] = [];

  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const date = normalizeIsoDate(rec.holiday_date ?? rec.date ?? rec.tanggal);
    const nameRaw = rec.holiday_name ?? rec.description ?? rec.keterangan ?? rec.name;
    const name = typeof nameRaw === 'string' ? nameRaw.trim() : '';
    if (!date || !name) continue;

    const isNational =
      typeof rec.is_national_holiday === 'boolean'
        ? rec.is_national_holiday
        : typeof rec.is_cuti === 'boolean'
          ? !rec.is_cuti
          : !/cuti\s+bersama/i.test(name);

    const key = `${date}|${name.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);

    out.push({ date, name, is_national_holiday: isNational });
  }

  return out.sort((a, b) => a.date.localeCompare(b.date));
}

const PUBLIC_HOLIDAY_CACHE_PREFIX = 'hris:public-holidays:id:v1:';
const PUBLIC_HOLIDAY_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const PUBLIC_HOLIDAY_EMPTY_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours for years not yet published (e.g. 404)

interface CachedPublicHolidays {
  fetchedAt: number;
  items: PublicHolidayItem[];
  unavailable?: boolean;
}

const inFlightPublicHolidayRequests = new Map<number, Promise<PublicHolidayItem[]>>();

function readCachedPublicHolidays(year: number): CachedPublicHolidays | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${PUBLIC_HOLIDAY_CACHE_PREFIX}${year}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedPublicHolidays>;
    if (typeof parsed.fetchedAt !== 'number' || !Array.isArray(parsed.items)) {
      return null;
    }
    if (parsed.items.length === 0 && !parsed.unavailable) {
      return null;
    }
    return {
      fetchedAt: parsed.fetchedAt,
      items: parsed.items as PublicHolidayItem[],
      unavailable: Boolean(parsed.unavailable),
    };
  } catch {
    return null;
  }
}

function writeCachedPublicHolidays(
  year: number,
  items: PublicHolidayItem[],
  unavailable = false,
): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: CachedPublicHolidays = { fetchedAt: Date.now(), items, unavailable };
    window.localStorage.setItem(
      `${PUBLIC_HOLIDAY_CACHE_PREFIX}${year}`,
      JSON.stringify(payload),
    );
  } catch {
    // Ignore storage quota errors in restricted browsing modes.
  }
}

async function fetchPublicHolidays(
  year: number,
  options?: { force?: boolean },
): Promise<PublicHolidayItem[]> {
  const cached = readCachedPublicHolidays(year);
  if (!options?.force && cached) {
    const ttl = cached.unavailable ? PUBLIC_HOLIDAY_EMPTY_TTL_MS : PUBLIC_HOLIDAY_CACHE_TTL_MS;
    if (Date.now() - cached.fetchedAt < ttl) {
      return cached.items;
    }
  }

  const existing = inFlightPublicHolidayRequests.get(year);
  if (existing) return existing;

  const task = (async () => {
    const endpoints = [
      `https://api-harilibur.vercel.app/api?year=${year}`,
      `https://dayoffapi.vercel.app/api?year=${year}`,
    ];

    let allNotFound = true;
    let lastError: unknown = null;
    for (const url of endpoints) {
      try {
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 8000);
        const res = await fetch(url, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        }).finally(() => window.clearTimeout(timeout));

        if (res.status === 404) {
          continue;
        }
        allNotFound = false;
        if (!res.ok) {
          lastError = new Error(`HTTP ${res.status}`);
          continue;
        }
        const json: unknown = await res.json();
        const parsed = parsePublicHolidayPayload(json);
        if (parsed.length > 0) {
          writeCachedPublicHolidays(year, parsed, false);
          return parsed;
        }
      } catch (err) {
        allNotFound = false;
        lastError = err;
      }
    }

    // If the year simply hasn't been published by the open API yet (404 / empty),
    // cache the empty result for 24h so we don't spam failing requests.
    if (allNotFound || !lastError) {
      writeCachedPublicHolidays(year, [], true);
      return [];
    }

    // Fall back to stale localStorage cache when the open API is offline/unavailable.
    if (cached && cached.items.length > 0) {
      return cached.items;
    }

    throw lastError instanceof Error
      ? lastError
      : new Error('API hari libur publik tidak dapat diakses saat ini.');
  })().finally(() => {
    inFlightPublicHolidayRequests.delete(year);
  });

  inFlightPublicHolidayRequests.set(year, task);
  return task;
}

function buildMonthGrid(year: number, monthIndex0: number): Array<{
  iso: string;
  day: number;
  inCurrentMonth: boolean;
  isWeekend: boolean;
}> {
  const firstDay = new Date(year, monthIndex0, 1);
  // Monday-first index (0=Mon ... 6=Sun)
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthIndex0 + 1, 0).getDate();
  const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;

  const cells: Array<{ iso: string; day: number; inCurrentMonth: boolean; isWeekend: boolean }> = [];
  for (let i = 0; i < totalCells; i++) {
    const d = new Date(year, monthIndex0, 1 - startOffset + i);
    const iso = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    const dow = d.getDay();
    cells.push({
      iso,
      day: d.getDate(),
      inCurrentMonth: d.getMonth() === monthIndex0,
      isWeekend: dow === 0 || dow === 6,
    });
  }
  return cells;
}

export interface HolidayCalendarPanelProps {
  holidayYear: number;
  onYearChange: (year: number) => void;
  currentYear: number;
  customHolidays: CustomHolidayItem[];
  isLoadingCustom: boolean;
  isErrorCustom: boolean;
  customErrorMessage?: string;
  onRetryCustom: () => void;
  satkerNameMap: Map<string, { name: string }>;
  timeZone: string;
  onAddCustom: (prefill?: { date?: string; name?: string }) => void;
  onDeleteCustom: (item: CustomHolidayItem) => void;
}

export function HolidayCalendarPanel({
  holidayYear,
  onYearChange,
  currentYear,
  customHolidays,
  isLoadingCustom,
  isErrorCustom,
  customErrorMessage,
  onRetryCustom,
  satkerNameMap,
  timeZone,
  onAddCustom,
  onDeleteCustom,
}: HolidayCalendarPanelProps) {
  const toast = useToast();
  const todayIso = useMemo(() => getLocalTodayIso(timeZone), [timeZone]);
  const initialMonth0 = useMemo(() => {
    const todayYear = Number(todayIso.slice(0, 4));
    return todayYear === holidayYear ? Number(todayIso.slice(5, 7)) - 1 : 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [monthIndex0, setMonthIndex0] = useState<number>(initialMonth0);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [detailScope, setDetailScope] = useState<DetailScope>('month');
  const [customSearch, setCustomSearch] = useState('');
  const [isForceSyncing, setIsForceSyncing] = useState(false);

  const cachedEntry = useMemo(() => readCachedPublicHolidays(holidayYear), [holidayYear]);

  const publicHolidaysQuery = useQuery({
    queryKey: ['public-holidays', 'indonesia', holidayYear],
    queryFn: () => fetchPublicHolidays(holidayYear),
    initialData: cachedEntry?.items,
    initialDataUpdatedAt: cachedEntry?.fetchedAt,
    staleTime: cachedEntry?.unavailable ? PUBLIC_HOLIDAY_EMPTY_TTL_MS : PUBLIC_HOLIDAY_CACHE_TTL_MS,
    gcTime: PUBLIC_HOLIDAY_CACHE_TTL_MS,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: 0,
  });

  const handleForceSync = async () => {
    if (isForceSyncing) return;
    setIsForceSyncing(true);
    try {
      const fresh = await fetchPublicHolidays(holidayYear, { force: true });
      await publicHolidaysQuery.refetch();
      if (fresh.length === 0) {
        toast.info(
          `Data tahun ${holidayYear} belum tersedia`,
          'API hari libur publik belum merilis data untuk tahun tersebut. Gunakan libur custom di kanan.',
        );
      } else {
        toast.success(
          'Kalender disinkronkan',
          `${fresh.length} hari libur nasional/cuti bersama tahun ${holidayYear} dimuat.`,
        );
      }
    } catch {
      toast.error(
        'Sinkronisasi gagal',
        cachedEntry && cachedEntry.items.length > 0
          ? 'API publik tidak terjangkau — menampilkan cache lokal terakhir.'
          : 'API hari libur publik tidak dapat diakses saat ini.',
      );
    } finally {
      setIsForceSyncing(false);
    }
  };

  const publicHolidays = publicHolidaysQuery.data ?? [];

  const publicByDate = useMemo(() => {
    const map = new Map<string, PublicHolidayItem[]>();
    for (const h of publicHolidays) {
      const list = map.get(h.date) ?? [];
      list.push(h);
      map.set(h.date, list);
    }
    return map;
  }, [publicHolidays]);

  const customByDate = useMemo(() => {
    const map = new Map<string, CustomHolidayItem[]>();
    for (const h of customHolidays) {
      const key = h.holiday_date.slice(0, 10);
      const list = map.get(key) ?? [];
      list.push(h);
      map.set(key, list);
    }
    return map;
  }, [customHolidays]);

  const customKeySet = useMemo(
    () =>
      new Set(
        customHolidays.map(
          (h) => `${h.holiday_date.slice(0, 10)}|${h.name.trim().toLowerCase()}`,
        ),
      ),
    [customHolidays],
  );

  const calendarCells = useMemo(
    () => buildMonthGrid(holidayYear, monthIndex0),
    [holidayYear, monthIndex0],
  );

  const handleShiftMonth = (delta: number) => {
    const next = monthIndex0 + delta;
    if (next < 0) {
      onYearChange(holidayYear - 1);
      setMonthIndex0(11);
      setSelectedDate(null);
      if (detailScope === 'day') setDetailScope('month');
    } else if (next > 11) {
      onYearChange(holidayYear + 1);
      setMonthIndex0(0);
      setSelectedDate(null);
      if (detailScope === 'day') setDetailScope('month');
    } else {
      setMonthIndex0(next);
    }
  };

  const handleSelectYear = (nextYear: number) => {
    onYearChange(nextYear);
    setSelectedDate(null);
    if (detailScope === 'day') setDetailScope('month');
  };

  const handleClickDate = (iso: string, inCurrentMonth: boolean) => {
    if (!inCurrentMonth) {
      const y = Number(iso.slice(0, 4));
      const m0 = Number(iso.slice(5, 7)) - 1;
      if (y !== holidayYear) onYearChange(y);
      setMonthIndex0(m0);
    }
    if (selectedDate === iso) {
      setSelectedDate(null);
      if (detailScope === 'day') setDetailScope('month');
    } else {
      setSelectedDate(iso);
      setDetailScope('day');
    }
  };

  const monthPrefix = `${holidayYear}-${pad2(monthIndex0 + 1)}`;

  type MergedHolidayRow =
    | { kind: 'public'; key: string; date: string; name: string; isNational: boolean; alreadyCustom: boolean }
    | { kind: 'custom'; key: string; date: string; name: string; item: CustomHolidayItem; satkerLabel: string };

  const detailItems = useMemo<MergedHolidayRow[]>(() => {
    const matchesScope = (iso: string) => {
      if (detailScope === 'day') return Boolean(selectedDate && iso === selectedDate);
      if (detailScope === 'month') return iso.startsWith(monthPrefix);
      return iso.startsWith(String(holidayYear));
    };

    const rows: MergedHolidayRow[] = [];

    for (const h of publicHolidays) {
      if (!matchesScope(h.date)) continue;
      rows.push({
        kind: 'public',
        key: `pub-${h.date}-${h.name}`,
        date: h.date,
        name: h.name,
        isNational: h.is_national_holiday,
        alreadyCustom: customKeySet.has(`${h.date}|${h.name.trim().toLowerCase()}`),
      });
    }

    for (const h of customHolidays) {
      const iso = h.holiday_date.slice(0, 10);
      if (!matchesScope(iso)) continue;
      const satker = h.satker_id ? satkerNameMap.get(h.satker_id) : null;
      rows.push({
        kind: 'custom',
        key: `cus-${h.id}`,
        date: iso,
        name: h.name,
        item: h,
        satkerLabel: satker ? satker.name : 'Nasional (Semua Satker)',
      });
    }

    return rows.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  }, [detailScope, selectedDate, monthPrefix, holidayYear, publicHolidays, customHolidays, customKeySet, satkerNameMap]);

  const filteredCustomHolidays = useMemo(() => {
    const q = customSearch.trim().toLowerCase();
    const sorted = [...customHolidays].sort((a, b) =>
      a.holiday_date.localeCompare(b.holiday_date),
    );
    if (!q) return sorted;
    return sorted.filter((h) => {
      const satkerName = h.satker_id ? (satkerNameMap.get(h.satker_id)?.name ?? '') : 'nasional';
      return (
        h.name.toLowerCase().includes(q) ||
        h.holiday_date.toLowerCase().includes(q) ||
        satkerName.toLowerCase().includes(q)
      );
    });
  }, [customHolidays, customSearch, satkerNameMap]);

  const yearOptions = useMemo(() => {
    const set = new Set([currentYear - 1, currentYear, currentYear + 1, holidayYear]);
    return [...set]
      .sort((a, b) => a - b)
      .map((y) => ({ value: String(y), label: String(y) }));
  }, [currentYear, holidayYear]);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.25fr)_minmax(340px,0.95fr)] gap-4 items-start">
      {/* LEFT COLUMN: Visual Calendar + Detail List below */}
      <div className="flex flex-col gap-4 min-w-0">
        {/* Calendar Visual Card */}
        <Card className="overflow-hidden">
          <div className="px-4 py-3 border-b border-border flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Bulan sebelumnya"
                onClick={() => handleShiftMonth(-1)}
                className="p-1.5 rounded text-on-surface-muted hover:bg-surface-muted cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              </button>
              <span className="font-title text-title-md text-on-surface-card min-w-[140px] text-center tabular-nums">
                {MONTH_NAMES[monthIndex0]} {holidayYear}
              </span>
              <button
                type="button"
                aria-label="Bulan berikutnya"
                onClick={() => handleShiftMonth(1)}
                className="p-1.5 rounded text-on-surface-muted hover:bg-surface-muted cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <Select
                aria-label="Tahun libur"
                value={String(holidayYear)}
                onChange={(e) => handleSelectYear(Number(e.target.value))}
                options={yearOptions}
                wrapperClassName="w-24"
              />
              <Button
                variant="secondary"
                size="sm"
                loading={isForceSyncing || publicHolidaysQuery.isFetching}
                leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                title="Paksa muat ulang data hari libur nasional dari API terbuka"
                onClick={() => void handleForceSync()}
              >
                Sync
              </Button>
            </div>
          </div>

          <div className="p-3 sm:p-4 flex flex-col gap-2">
            {/* Weekday headers */}
            <div className="grid grid-cols-7 gap-1 text-center">
              {WEEKDAY_LABELS.map((label, idx) => (
                <div
                  key={label}
                  className={cn(
                    'py-1 font-label text-[12px]',
                    idx >= 5 ? 'text-error/80' : 'text-outline',
                  )}
                >
                  {label}
                </div>
              ))}
            </div>

            {/* Day cells */}
            <div className="grid grid-cols-7 gap-1">
              {calendarCells.map((cell) => {
                const pubList = publicByDate.get(cell.iso) ?? [];
                const cusList = customByDate.get(cell.iso) ?? [];
                const hasPublic = pubList.length > 0;
                const hasCustom = cusList.length > 0;
                const isSelected = selectedDate === cell.iso;
                const isToday = cell.iso === todayIso;
                const tooltipParts = [
                  ...pubList.map((p) => `${p.name}${p.is_national_holiday ? ' (Nasional)' : ' (Cuti Bersama)'}`),
                  ...cusList.map((c) => `${c.name} (Custom)`),
                ];

                return (
                  <button
                    key={cell.iso}
                    type="button"
                    title={tooltipParts.length > 0 ? tooltipParts.join(' • ') : formatDateShort(cell.iso)}
                    onClick={() => handleClickDate(cell.iso, cell.inCurrentMonth)}
                    className={cn(
                      'relative h-11 sm:h-12 rounded-md border flex flex-col items-center justify-center gap-0.5 cursor-pointer select-none transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                      !cell.inCurrentMonth && 'opacity-35',
                      isSelected
                        ? 'bg-accent text-on-accent border-accent font-semibold'
                        : hasPublic
                          ? 'bg-error-bg/55 border-error/25 text-on-error-bg hover:bg-error-bg'
                          : hasCustom
                            ? 'bg-warning-bg/65 border-warning/30 text-on-warning-bg hover:bg-warning-bg'
                            : 'bg-surface-card border-border/70 hover:bg-surface-muted',
                      !isSelected && cell.isWeekend && !hasPublic && !hasCustom && 'text-error/75 bg-surface/60',
                      isToday && !isSelected && 'ring-1 ring-inset ring-accent',
                    )}
                  >
                    <span className="font-mono text-[13px] tabular-nums leading-none">
                      {cell.day}
                    </span>
                    <span className="flex items-center gap-1 h-1.5" aria-hidden="true">
                      {hasPublic && (
                        <span
                          className={cn(
                            'w-1.5 h-1.5 rounded-full',
                            isSelected ? 'bg-white' : 'bg-error',
                          )}
                        />
                      )}
                      {hasCustom && (
                        <span
                          className={cn(
                            'w-1.5 h-1.5 rounded-full',
                            isSelected ? 'bg-warning-bg' : 'bg-warning',
                          )}
                        />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Compact legend */}
            <div className="pt-2 border-t border-border flex flex-wrap items-center gap-x-4 gap-y-1 font-body text-[12px] text-outline">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-error" aria-hidden="true" />
                Libur Nasional (API)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-warning" aria-hidden="true" />
                Libur Custom
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-sm ring-1 ring-accent" aria-hidden="true" />
                Hari Ini
              </span>
              {publicHolidaysQuery.isError ? (
                <div className="w-full flex flex-wrap items-center justify-between gap-2 pt-1.5 text-error">
                  <span>API hari libur publik tidak dapat dijangkau. Data custom tetap aktif.</span>
                  <button
                    type="button"
                    onClick={() => void handleForceSync()}
                    className="font-label text-[12px] text-accent hover:underline cursor-pointer"
                  >
                    Coba Lagi
                  </button>
                </div>
              ) : !publicHolidaysQuery.isLoading && publicHolidays.length === 0 ? (
                <span className="w-full pt-1 text-outline">
                  Data libur nasional {holidayYear} belum dirilis di API publik — Anda tetap dapat menambahkan hari libur custom di panel kanan.
                </span>
              ) : cachedEntry?.fetchedAt && publicHolidays.length > 0 ? (
                <span className="w-full pt-1 text-outline/80 tabular-nums">
                  Sumber: API publik (disimpan lokal {formatDateShort(new Date(cachedEntry.fetchedAt).toISOString().slice(0, 10))}, cache 7 hari).
                </span>
              ) : null}
            </div>
          </div>
        </Card>

        {/* Detail List below calendar (Day / Month / Year) */}
        <Card className="overflow-hidden">
          <div className="px-4 py-3 border-b border-border flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <CalendarDays className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
              <h3 className="font-title text-title-sm text-on-surface-card truncate">
                {detailScope === 'day' && selectedDate
                  ? `Detail ${formatDateShort(selectedDate)}`
                  : detailScope === 'month'
                    ? `Hari Libur ${MONTH_NAMES[monthIndex0]} ${holidayYear}`
                    : `Hari Libur Tahun ${holidayYear}`}
              </h3>
              <Badge variant="muted" size="sm" className="tabular-nums">
                {detailItems.length}
              </Badge>
              <InfoTooltip
                align="left"
                label="Info sumber data hari libur"
                text="Data dari API publik hanya bersifat referensi visual. Untuk memengaruhi perhitungan absensi & cuti karyawan, klik Simpan agar masuk ke daftar Hari Libur Custom HRIS."
              />
            </div>

            <div className="inline-flex items-center rounded-md border border-border bg-surface p-0.5">
              {(
                [
                  { id: 'day', label: 'Hari', disabled: !selectedDate },
                  { id: 'month', label: 'Bulan', disabled: false },
                  { id: 'year', label: 'Tahun', disabled: false },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  disabled={tab.disabled}
                  onClick={() => setDetailScope(tab.id)}
                  className={cn(
                    'px-2.5 py-1 rounded text-[12px] font-label cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed',
                    detailScope === tab.id
                      ? 'bg-accent text-on-accent'
                      : 'text-on-surface-muted hover:text-on-surface',
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {publicHolidaysQuery.isLoading && detailItems.length === 0 ? (
            <div className="p-4 flex flex-col gap-2">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-10 rounded bg-surface-muted animate-pulse" />
              ))}
            </div>
          ) : detailItems.length === 0 ? (
            <div className="px-4 py-6 text-center flex flex-col items-center gap-2">
              <p className="font-body text-body-sm text-outline">
                {detailScope === 'day' && selectedDate
                  ? `Tidak ada hari libur pada ${formatDateShort(selectedDate)}.`
                  : `Tidak ada hari libur pada periode ini.`}
              </p>
              {detailScope === 'day' && selectedDate && (
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Plus className="w-3.5 h-3.5" />}
                  onClick={() => onAddCustom({ date: selectedDate })}
                >
                  Tambah Libur Custom di Tanggal Ini
                </Button>
              )}
            </div>
          ) : (
            <ul className="divide-y divide-border max-h-[380px] overflow-y-auto">
              {detailItems.map((row) => (
                <li
                  key={row.key}
                  className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-surface/70"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span className="font-mono text-[12px] text-outline tabular-nums whitespace-nowrap pt-0.5 w-24 shrink-0">
                      {formatDateShort(row.date)}
                    </span>
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <span className="font-label text-label-md text-on-surface-card truncate" title={row.name}>
                        {row.name}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {row.kind === 'public' ? (
                          <Badge
                            variant={row.isNational ? 'error' : 'muted'}
                            size="sm"
                          >
                            {row.isNational ? 'Libur Nasional' : 'Cuti Bersama'}
                          </Badge>
                        ) : (
                          <>
                            <Badge variant="warning" size="sm">
                              Custom
                            </Badge>
                            <span className="font-body text-[12px] text-outline truncate">
                              {row.satkerLabel}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0">
                    {row.kind === 'public' ? (
                      row.alreadyCustom ? (
                        <Badge variant="success" size="sm">
                          Tersimpan
                        </Badge>
                      ) : (
                        <Button
                          variant="ghost"
                          size="sm"
                          title="Salin ke daftar hari libur custom HRIS"
                          leftIcon={<Plus className="w-3.5 h-3.5" />}
                          onClick={() => onAddCustom({ date: row.date, name: row.name })}
                        >
                          Simpan
                        </Button>
                      )
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Hapus ${row.name}`}
                        onClick={() => onDeleteCustom(row.item)}
                      >
                        <Trash2 className="w-4 h-4 text-error" />
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* RIGHT COLUMN: List Hari Libur Custom */}
      <Card className="overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="font-title text-title-md text-on-surface-card truncate">
                Hari Libur Custom
              </h3>
              <Badge variant="warning" size="sm" className="tabular-nums">
                {customHolidays.length}
              </Badge>
              <InfoTooltip
                align="right"
                label="Info hari libur custom"
                text="Daftar ini adalah sumber resmi di server HRIS. Hari libur nasional berlaku untuk seluruh Satker, sedangkan libur Satker hanya berlaku di Satker terkait."
              />
            </div>
            <p className="font-body text-[12px] text-outline mt-0.5">
              Tersimpan di server HRIS untuk perhitungan absensi &amp; cuti tahun {holidayYear}.
            </p>
          </div>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Plus className="w-3.5 h-3.5" />}
            onClick={() =>
              onAddCustom({
                date: selectedDate ?? `${holidayYear}-${pad2(monthIndex0 + 1)}-01`,
              })
            }
          >
            Tambah
          </Button>
        </div>

        <div className="p-3 border-b border-border bg-surface/40">
          <Input
            aria-label="Cari hari libur custom"
            placeholder="Cari nama, tanggal, atau satker..."
            leftIcon={<Search className="w-4 h-4" />}
            value={customSearch}
            onChange={(e) => setCustomSearch(e.target.value)}
          />
        </div>

        {isLoadingCustom ? (
          <div className="p-4 flex flex-col gap-2">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 rounded bg-surface-muted animate-pulse" />
            ))}
          </div>
        ) : isErrorCustom ? (
          <div className="p-4">
            <QueryErrorState
              title="Gagal memuat hari libur custom"
              message={customErrorMessage ?? 'Daftar hari libur gagal diambil dari server.'}
              onRetry={onRetryCustom}
            />
          </div>
        ) : filteredCustomHolidays.length === 0 ? (
          <div className="px-4 py-10 text-center flex flex-col items-center gap-2">
            <p className="font-body text-body-sm text-outline">
              {customHolidays.length === 0
                ? `Belum ada hari libur custom terdaftar pada tahun ${holidayYear}.`
                : 'Tidak ada hari libur custom yang cocok dengan pencarian.'}
            </p>
            {customHolidays.length === 0 && (
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Plus className="w-3.5 h-3.5" />}
                onClick={() => onAddCustom({ date: selectedDate ?? `${holidayYear}-01-01` })}
              >
                Tambah Hari Libur Custom
              </Button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-border max-h-[620px] overflow-y-auto">
            {filteredCustomHolidays.map((h) => {
              const satker = h.satker_id ? satkerNameMap.get(h.satker_id) : null;
              return (
                <li
                  key={h.id}
                  className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-surface/70"
                >
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <span className="font-label text-label-md text-on-surface-card truncate" title={h.name}>
                      {h.name}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5 font-body text-[12px] text-outline">
                      <span className="font-mono tabular-nums text-on-surface-muted">
                        {formatDateShort(h.holiday_date)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">
                        {satker ? satker.name : 'Nasional (Semua Satker)'}
                      </span>
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Hapus ${h.name}`}
                    onClick={() => onDeleteCustom(h)}
                  >
                    <Trash2 className="w-4 h-4 text-error" />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
