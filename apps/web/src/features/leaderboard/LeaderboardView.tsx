import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Award, RefreshCw, Trophy } from 'lucide-react';
import { Badge, Button, Card, CardContent, QueryErrorState, Select } from '@/components/ui';
import { useAuth } from '@/core/auth/AuthContext';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import { useRegionFilter } from '@/core/region/RegionFilterContext';
import { getLocalMonthYear } from '@/features/admin-ops/format';
import {
  LeaderboardDetailModal,
  type LeaderboardDetailTarget,
  type LeaderboardEntry,
  type LeaderboardMyRank,
  type LeaderboardRules,
} from '@/features/leaderboard/LeaderboardDetailModal';

const MONTH_OPTIONS = [
  { value: '1', label: 'Januari' },
  { value: '2', label: 'Februari' },
  { value: '3', label: 'Maret' },
  { value: '4', label: 'April' },
  { value: '5', label: 'Mei' },
  { value: '6', label: 'Juni' },
  { value: '7', label: 'Juli' },
  { value: '8', label: 'Agustus' },
  { value: '9', label: 'September' },
  { value: '10', label: 'Oktober' },
  { value: '11', label: 'November' },
  { value: '12', label: 'Desember' },
];

interface LeaderboardResult {
  period: string;
  scope: string;
  satker: { id: string; name: string } | null;
  rules: LeaderboardRules;
  generated_at: string;
  entries: LeaderboardEntry[];
  my_rank: LeaderboardMyRank | null;
}

export function LeaderboardView() {
  const { hasRole, user } = useAuth();
  const { regionId, activeTimezone } = useRegionFilter();
  // Wave 5A: Both SUPER_ADMIN and centralized HRD can view cross-Satker (scope=all) leaderboard.
  const canViewAllSatkers = hasRole('super_admin', 'branch_admin');

  const defaultMonthYear = useMemo(() => getLocalMonthYear(activeTimezone), [activeTimezone]);
  const [selectedMonth, setSelectedMonth] = useState(defaultMonthYear.month);
  const [selectedYear, setSelectedYear] = useState(defaultMonthYear.year);
  const [scope, setScope] = useState<'satker' | 'all'>(canViewAllSatkers && !regionId ? 'all' : 'satker');
  const [detailTarget, setDetailTarget] = useState<LeaderboardDetailTarget | null>(null);

  const period = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;
  const yearOptions = useMemo(() => {
    const base = defaultMonthYear.year;
    return [base - 2, base - 1, base, base + 1].map((y) => ({
      value: String(y),
      label: String(y),
    }));
  }, [defaultMonthYear.year]);

  const effectiveScope = canViewAllSatkers ? (regionId ? 'satker' : scope) : 'satker';

  const leaderboardQuery = useQuery({
    queryKey: ['leaderboard', { period, effectiveScope, regionId }],
    queryFn: () =>
      apiClient.get<LeaderboardResult>('/leaderboard', {
        query: {
          period: period || undefined,
          scope: effectiveScope,
          satker_id: effectiveScope === 'satker' && regionId ? regionId : undefined,
          limit: 20,
        },
      }),
  });

  const data = leaderboardQuery.data;
  const selfUserId = data?.my_rank?.user_id ?? user?.id ?? null;
  const isSelfInEntries = Boolean(
    data?.my_rank && data.entries.some((entry) => entry.user_id === data.my_rank?.user_id),
  );
  const periodLabel = `${MONTH_OPTIONS.find((m) => Number(m.value) === selectedMonth)?.label ?? ''} ${selectedYear}`.trim();

  return (
    <div className="flex flex-col gap-3">
      {/* Compact Header Card */}
      <Card>
        <CardContent className="p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <Trophy className="w-4 h-4 text-warning shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="font-title text-title-md text-on-surface-card truncate">
                Leaderboard Kepatuhan
              </h2>
              <p className="font-body text-body-sm text-outline truncate">
                {data?.rules
                  ? `Absensi ${data.rules.attendance_weight}% · Laporan ${data.rules.daily_report_weight}% · Min. ${data.rules.min_present_days} hadir`
                  : 'Peringkat bulanan absensi & laporan harian.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="w-36">
              <Select
                aria-label="Bulan periode"
                value={String(selectedMonth)}
                onChange={(e) => setSelectedMonth(Number(e.target.value))}
                options={MONTH_OPTIONS}
              />
            </div>
            <div className="w-24">
              <Select
                aria-label="Tahun periode"
                value={String(selectedYear)}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                options={yearOptions}
              />
            </div>
            {canViewAllSatkers && !regionId && (
              <div className="w-40">
                <Select
                  aria-label="Cakupan peringkat"
                  value={scope}
                  onChange={(e) => setScope(e.target.value as 'satker' | 'all')}
                  options={[{ value: 'all', label: 'Semua Satker' }]}
                />
              </div>
            )}
            <Button
              variant="secondary"
              size="sm"
              loading={leaderboardQuery.isFetching}
              leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
              aria-label="Muat ulang leaderboard"
              onClick={() => void leaderboardQuery.refetch()}
            >
              Muat Ulang
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        {leaderboardQuery.isLoading ? (
          <div className="p-4 flex flex-col gap-2">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div key={idx} className="h-11 rounded bg-surface-muted animate-pulse" />
            ))}
          </div>
        ) : leaderboardQuery.isError ? (
          <QueryErrorState
            title="Gagal memuat leaderboard"
            message={
              leaderboardQuery.error instanceof ApiClientError
                ? leaderboardQuery.error.message
                : 'Terjadi gangguan saat memuat peringkat kepatuhan.'
            }
            onRetry={() => void leaderboardQuery.refetch()}
            isRetrying={leaderboardQuery.isFetching}
          />
        ) : !data || (data.entries.length === 0 && !data.my_rank) ? (
          <div className="p-8 text-center flex flex-col items-center gap-2">
            <Award className="w-8 h-8 text-outline/50" />
            <p className="font-title text-title-md text-on-surface">Belum ada peringkat</p>
            <p className="font-body text-body-sm text-outline">
              Belum ada karyawan yang memenuhi minimal hari hadir pada periode {period}.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-[#EDF2F8]/80 border-b border-[#E6ECF2]">
                <tr>
                  <th scope="col" className="w-20 px-4 py-2.5 font-label text-label-sm text-on-surface-muted">
                    Rank
                  </th>
                  <th scope="col" className="px-4 py-2.5 font-label text-label-sm text-on-surface-muted">
                    Nama
                  </th>
                  <th scope="col" className="w-28 px-4 py-2.5 font-label text-label-sm text-on-surface-muted text-right">
                    Skor Akhir
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.entries.map((entry) => {
                  const isSelf = Boolean(selfUserId && entry.user_id === selfUserId);
                  const openDetail = () =>
                    setDetailTarget({
                      ...entry,
                      is_eligible: true,
                      is_self: isSelf,
                    });
                  return (
                    <tr
                      key={entry.user_id}
                      role="button"
                      tabIndex={0}
                      onClick={openDetail}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openDetail();
                        }
                      }}
                      className={
                        isSelf
                          ? 'cursor-pointer bg-warning-bg/70 hover:bg-warning-bg border-l-4 border-l-warning transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent'
                          : 'cursor-pointer hover:bg-surface transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent'
                      }
                    >
                      <td className="px-4 py-2.5 tabular-nums">
                        <Badge variant={entry.rank <= 3 ? 'warning' : 'muted'} size="sm">
                          #{entry.rank}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-label text-label-md text-on-surface-card truncate">
                            {entry.full_name}
                          </span>
                          {isSelf && (
                            <Badge variant="warning" size="sm" className="shrink-0">
                              Anda
                            </Badge>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <Badge variant="success" size="sm" className="tabular-nums">
                          {entry.final_score.toFixed(1)}
                        </Badge>
                      </td>
                    </tr>
                  );
                })}

                {data.my_rank && !isSelfInEntries && (
                  <tr
                    role="button"
                    tabIndex={0}
                    onClick={() =>
                      setDetailTarget({
                        ...data.my_rank!,
                        is_self: true,
                      })
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setDetailTarget({
                          ...data.my_rank!,
                          is_self: true,
                        });
                      }
                    }}
                    className="cursor-pointer border-t-2 border-t-warning/40 bg-warning-bg/70 hover:bg-warning-bg border-l-4 border-l-warning transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                  >
                    <td className="px-4 py-2.5 tabular-nums">
                      <Badge variant="muted" size="sm">
                        {data.my_rank.rank ? `#${data.my_rank.rank}` : '—'}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-label text-label-md text-on-surface-card truncate">
                            {data.my_rank.full_name}
                          </span>
                          <Badge variant="warning" size="sm" className="shrink-0">
                            Anda
                          </Badge>
                        </div>
                        {!data.my_rank.is_eligible && (
                          <span className="font-body text-body-sm text-on-warning-bg">
                            Belum memenuhi min. {data.rules.min_present_days} hari hadir
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Badge variant="muted" size="sm" className="tabular-nums">
                        {data.my_rank.final_score.toFixed(1)}
                      </Badge>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <LeaderboardDetailModal
        entry={detailTarget}
        rules={data?.rules}
        periodLabel={periodLabel}
        onClose={() => setDetailTarget(null)}
      />
    </div>
  );
}

export default LeaderboardView;
