import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Award, RefreshCw, Trophy } from 'lucide-react';
import { Badge, Button, Card, CardContent, QueryErrorState, Select } from '@/components/ui';
import { useAuth } from '@/core/auth/AuthContext';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import { useRegionFilter } from '@/core/region/RegionFilterContext';
import { getLocalMonthYear } from '@/features/admin-ops/format';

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

interface LeaderboardMetrics {
  attendance_score: number;
  daily_report_score: number;
  present_days: number;
  on_time_days: number;
  late_days: number;
  absent_days: number;
  approved_leave_days: number;
  submitted_reports: number;
}

interface LeaderboardEntry {
  rank: number;
  user_id: string;
  employee_code: string | null;
  full_name: string;
  satker_name: string;
  final_score: number;
  metrics: LeaderboardMetrics;
}

interface LeaderboardMyRank {
  rank: number | null;
  user_id: string;
  employee_code: string | null;
  full_name: string;
  satker_name: string;
  final_score: number;
  is_eligible: boolean;
  metrics: LeaderboardMetrics;
}

interface LeaderboardResult {
  period: string;
  scope: string;
  satker: { id: string; name: string } | null;
  rules: {
    attendance_weight: number;
    daily_report_weight: number;
    min_present_days: number;
  };
  generated_at: string;
  entries: LeaderboardEntry[];
  my_rank: LeaderboardMyRank | null;
}

export function LeaderboardView() {
  const { hasRole } = useAuth();
  const { regionId, activeTimezone } = useRegionFilter();
  // Wave 5A: Both SUPER_ADMIN and centralized HRD can view cross-Satker (scope=all) leaderboard.
  const canViewAllSatkers = hasRole('super_admin', 'branch_admin');

  const defaultMonthYear = useMemo(() => getLocalMonthYear(activeTimezone), [activeTimezone]);
  const [selectedMonth, setSelectedMonth] = useState(defaultMonthYear.month);
  const [selectedYear, setSelectedYear] = useState(defaultMonthYear.year);
  const [scope, setScope] = useState<'satker' | 'all'>(canViewAllSatkers && !regionId ? 'all' : 'satker');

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

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Trophy className="w-5 h-5 text-warning shrink-0" aria-hidden="true" />
            <div>
              <h2 className="font-title text-title-lg text-on-surface-card">
                Leaderboard Kepatuhan
              </h2>
              <p className="font-body text-body-sm text-outline">
                {data?.rules
                  ? `Bobot: Absensi ${data.rules.attendance_weight}% + Laporan Harian ${data.rules.daily_report_weight}% (min. ${data.rules.min_present_days} hari hadir)`
                  : 'Peringkat kepatuhan bulanan karyawan berdasarkan absensi & laporan harian.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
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
              <div className="w-36">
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
              size="md"
              loading={leaderboardQuery.isFetching}
              leftIcon={<RefreshCw className="w-4 h-4" />}
              onClick={() => void leaderboardQuery.refetch()}
            >
              Muat Ulang
            </Button>
          </div>
        </CardContent>
      </Card>

      {data?.my_rank && (
        <Card className="border-accent/40 bg-accent/5">
          <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-accent text-on-accent flex items-center justify-center font-headline text-title-md tabular-nums">
                {data.my_rank.rank ? `#${data.my_rank.rank}` : '—'}
              </div>
              <div>
                <div className="font-label text-label-md text-on-surface-card">
                  Peringkat Anda ({data.my_rank.full_name})
                </div>
                <div className="font-body text-body-sm text-outline">
                  {data.my_rank.is_eligible
                    ? `Hadir ${data.my_rank.metrics.present_days} hari · Laporan ${data.my_rank.metrics.submitted_reports} hari`
                    : `Belum memenuhi syarat minimal ${data.rules.min_present_days} hari hadir (saat ini ${data.my_rank.metrics.present_days} hari)`}
                </div>
              </div>
            </div>
            <Badge variant="accent" className="tabular-nums">
              Skor {data.my_rank.final_score.toFixed(1)}
            </Badge>
          </CardContent>
        </Card>
      )}

      <Card className="overflow-hidden">
        {leaderboardQuery.isLoading ? (
          <div className="p-6 flex flex-col gap-2.5">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div key={idx} className="h-12 rounded bg-surface-muted animate-pulse" />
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
        ) : !data || data.entries.length === 0 ? (
          <div className="p-10 text-center flex flex-col items-center gap-2">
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
                  <th scope="col" className="px-4 py-3 font-label text-label-md text-on-surface-muted">
                    Peringkat
                  </th>
                  <th scope="col" className="px-4 py-3 font-label text-label-md text-on-surface-muted">
                    Karyawan
                  </th>
                  <th scope="col" className="px-4 py-3 font-label text-label-md text-on-surface-muted">
                    Satker
                  </th>
                  <th scope="col" className="px-4 py-3 font-label text-label-md text-on-surface-muted text-right">
                    Hadir / Tepat Waktu
                  </th>
                  <th scope="col" className="px-4 py-3 font-label text-label-md text-on-surface-muted text-right">
                    Laporan
                  </th>
                  <th scope="col" className="px-4 py-3 font-label text-label-md text-on-surface-muted text-right">
                    Skor Akhir
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.entries.map((entry) => (
                  <tr key={entry.user_id} className="hover:bg-surface transition-colors">
                    <td className="px-4 py-3 font-headline text-title-md tabular-nums">
                      <Badge variant={entry.rank <= 3 ? 'warning' : 'muted'}>#{entry.rank}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-label text-label-md text-on-surface-card">
                        {entry.full_name}
                      </div>
                      <div className="font-mono text-mono-sm text-outline">
                        {entry.employee_code ?? '—'}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-body text-body-sm text-on-surface-muted">
                      {entry.satker_name}
                    </td>
                    <td className="px-4 py-3 font-body text-body-sm text-on-surface text-right tabular-nums">
                      {entry.metrics.present_days} ({entry.metrics.on_time_days} tepat)
                    </td>
                    <td className="px-4 py-3 font-body text-body-sm text-on-surface text-right tabular-nums">
                      {entry.metrics.submitted_reports}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Badge variant="success" className="tabular-nums">
                        {entry.final_score.toFixed(1)}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

export default LeaderboardView;
