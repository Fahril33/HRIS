import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, RefreshCw, Trophy, WifiOff } from 'lucide-react';
import { Badge, Button, Card, CardContent, UserAvatar } from '@/components/ui';
import { apiClient } from '@/core/connection/apiClient';
import type { LeaderboardEntry } from '@/features/leaderboard/LeaderboardDetailModal';

interface DashboardLeaderboardResponse {
  period: string;
  entries: LeaderboardEntry[];
}

export interface DashboardLeaderboardCardProps {
  regionId: string | null;
  selectedDate: string;
}

const MONTH_NAMES_ID = [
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

function getPeriodFromDate(isoDate: string): { period: string; label: string } {
  const match = /^(\d{4})-(\d{2})/.exec(isoDate);
  if (!match || !match[1] || !match[2]) {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth() + 1;
    return {
      period: `${y}-${String(m).padStart(2, '0')}`,
      label: `${MONTH_NAMES_ID[m - 1] ?? ''} ${y}`.trim(),
    };
  }
  const year = match[1];
  const monthNum = Number(match[2]);
  const monthName = MONTH_NAMES_ID[monthNum - 1] ?? '';
  return {
    period: `${year}-${match[2]}`,
    label: `${monthName} ${year}`.trim(),
  };
}

function getRankStyle(rank: number): { badgeClass: string; rowClass: string } {
  if (rank === 1) {
    return {
      badgeClass: 'bg-warning-bg text-on-warning-bg border-warning/40',
      rowClass: 'bg-warning-bg/25',
    };
  }
  if (rank === 2) {
    return {
      badgeClass: 'bg-surface-muted text-on-surface border-border',
      rowClass: 'bg-surface/60',
    };
  }
  return {
    badgeClass: 'bg-surface-muted/70 text-outline border-border',
    rowClass: '',
  };
}

export function DashboardLeaderboardCard({
  regionId,
  selectedDate,
}: DashboardLeaderboardCardProps) {
  const { period, label: periodLabel } = useMemo(
    () => getPeriodFromDate(selectedDate),
    [selectedDate],
  );
  const scope = regionId ? 'satker' : 'all';

  const query = useQuery({
    queryKey: ['leaderboard', 'dashboard-top3', { period, scope, regionId }],
    queryFn: ({ signal }) =>
      apiClient.get<DashboardLeaderboardResponse>('/leaderboard', {
        query: {
          period,
          scope,
          satker_id: regionId ?? undefined,
          limit: 3,
        },
        signal,
      }),
    staleTime: 60_000,
    retry: false,
  });

  const topEntries = (query.data?.entries ?? []).slice(0, 3);

  return (
    <Card data-testid="dashboard-leaderboard-card">
      <CardContent className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Trophy className="w-4 h-4 text-warning shrink-0" aria-hidden="true" />
            <div className="flex flex-col min-w-0">
              <h3 className="font-title text-title-md text-on-surface-card truncate">
                Top 3 Leaderboard
              </h3>
              <span className="font-body text-[12px] text-outline truncate">
                Periode {periodLabel}
              </span>
            </div>
          </div>
          <Link
            to="/admin/leaderboard"
            className="font-label text-label-sm text-accent hover:underline inline-flex items-center gap-1 shrink-0 pt-0.5"
          >
            Selengkapnya <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>

        {query.isLoading ? (
          <div className="flex flex-col gap-2" aria-busy="true" aria-label="Memuat top 3 leaderboard">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="flex items-center gap-2.5 rounded-md border border-border/60 px-2.5 py-2"
              >
                <div className="w-6 h-6 rounded-full bg-surface-muted animate-pulse shrink-0" />
                <div className="w-8 h-8 rounded-full bg-surface-muted animate-pulse shrink-0" />
                <div className="flex-1 flex flex-col gap-1.5">
                  <div className="h-3.5 w-2/3 rounded bg-surface-muted animate-pulse" />
                  <div className="h-3 w-1/2 rounded bg-surface-muted/70 animate-pulse" />
                </div>
                <div className="h-4 w-10 rounded bg-surface-muted animate-pulse shrink-0" />
              </div>
            ))}
          </div>
        ) : query.isError ? (
          <div
            role="alert"
            className="rounded-md border border-error/25 bg-error-bg/50 px-3 py-3 flex flex-col items-center text-center gap-2"
          >
            <div className="flex items-center gap-1.5 text-on-error-bg font-label text-label-sm">
              <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Gagal memuat leaderboard</span>
            </div>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={() => void query.refetch()}
            >
              Coba Lagi
            </Button>
          </div>
        ) : topEntries.length === 0 ? (
          <p className="font-body text-body-sm text-outline py-2">
            Belum ada karyawan yang memenuhi syarat peringkat untuk periode {periodLabel}.
          </p>
        ) : (
          <ol className="flex flex-col gap-2">
            {topEntries.map((entry, idx) => {
              const rank = entry.rank || idx + 1;
              const style = getRankStyle(rank);
              const scoreText = Number.isFinite(entry.final_score)
                ? entry.final_score.toFixed(1).replace('.', ',')
                : '0,0';

              return (
                <li
                  key={entry.user_id}
                  className={`flex items-center gap-2.5 rounded-md border border-border/70 px-2.5 py-2 ${style.rowClass}`}
                >
                  <span
                    className={`w-6 h-6 rounded-full border inline-flex items-center justify-center font-mono text-[11px] font-semibold tabular-nums shrink-0 ${style.badgeClass}`}
                    aria-label={`Peringkat ${rank}`}
                  >
                    {rank}
                  </span>
                  <UserAvatar
                    src={entry.avatar_url}
                    name={entry.full_name}
                    size="sm"
                    variant="muted"
                  />
                  <div className="flex-1 min-w-0 flex flex-col">
                    <span className="font-label text-label-md text-on-surface-card truncate">
                      {entry.full_name}
                    </span>
                    <span className="font-body text-[12px] text-outline truncate">
                      {entry.satker_name || '—'}
                    </span>
                  </div>
                  <Badge variant={rank === 1 ? 'warning' : 'muted'} className="tabular-nums shrink-0">
                    {scoreText}
                  </Badge>
                </li>
              );
            })}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
