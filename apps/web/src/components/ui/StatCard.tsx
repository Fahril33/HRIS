import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export type StatCardTone = 'default' | 'success' | 'warning' | 'accent' | 'error';

export interface StatCardProps {
  label: string;
  value: string | number;
  badge?: string;
  subtitle?: string;
  icon?: ReactNode;
  tone?: StatCardTone;
  loading?: boolean;
  className?: string;
}

const valueToneClasses: Record<StatCardTone, string> = {
  default: 'text-on-surface-card',
  success: 'text-on-success-bg',
  warning: 'text-on-warning-bg',
  accent: 'text-accent',
  error: 'text-on-error-bg',
};

const badgeToneClasses: Record<StatCardTone, string> = {
  default: 'bg-surface-muted text-on-surface-muted',
  success: 'bg-success-bg text-on-success-bg',
  warning: 'bg-warning-bg text-on-warning-bg',
  accent: 'bg-accent-bg text-on-accent-bg',
  error: 'bg-error-bg text-on-error-bg',
};

const borderToneClasses: Record<StatCardTone, string> = {
  default: 'border-l-border',
  success: 'border-l-success',
  warning: 'border-l-warning',
  accent: 'border-l-brand-yn-blue',
  error: 'border-l-error',
};

export function StatCard({
  label,
  value,
  badge,
  subtitle,
  icon,
  tone = 'default',
  loading = false,
  className,
}: StatCardProps) {
  return (
    <article
      aria-busy={loading || undefined}
      className={cn(
        'bg-surface-card border border-border border-l-[3px] rounded-md p-4 shadow-sm flex flex-col justify-between gap-2',
        borderToneClasses[tone],
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-body text-body-sm text-outline">{label}</span>
        {icon && <span className="text-outline shrink-0">{icon}</span>}
      </div>
      {loading ? (
        <div className="flex items-center gap-2 py-1" aria-label={`Memuat ${label}`}>
          <span className="h-7 w-16 rounded bg-surface-muted animate-pulse" />
          <span className="h-4 w-10 rounded-full bg-surface-muted/70 animate-pulse" />
        </div>
      ) : (
        <div className="flex items-baseline gap-2 flex-wrap">
          <span className={cn('font-headline text-headline-lg tabular-nums', valueToneClasses[tone])}>
            {value}
          </span>
          {badge && (
            <span
              className={cn(
                'font-label text-label-md px-2 py-0.5 rounded-full tabular-nums',
                badgeToneClasses[tone],
              )}
            >
              {badge}
            </span>
          )}
        </div>
      )}
      {subtitle && <span className="font-body text-body-sm text-outline">{subtitle}</span>}
    </article>
  );
}
