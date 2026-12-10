import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/cn';

export type BadgeVariant = 'default' | 'accent' | 'success' | 'warning' | 'error' | 'muted' | 'dark';
export type BadgeSize = 'sm' | 'md';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  size?: BadgeSize;
  dot?: boolean;
  icon?: ReactNode;
}

const variantClasses: Record<BadgeVariant, string> = {
  default: 'bg-surface-muted text-on-surface-muted border-border',
  muted: 'bg-surface-muted text-outline border-border',
  accent: 'bg-accent-bg text-on-accent-bg border-accent/20',
  success: 'bg-success-bg text-on-success-bg border-success/20',
  warning: 'bg-warning-bg text-on-warning-bg border-warning/20',
  error: 'bg-error-bg text-on-error-bg border-error/20',
  dark: 'bg-primary text-on-primary border-primary-soft',
};

const dotClasses: Record<BadgeVariant, string> = {
  default: 'bg-outline',
  muted: 'bg-outline',
  accent: 'bg-accent',
  success: 'bg-success',
  warning: 'bg-warning',
  error: 'bg-error',
  dark: 'bg-on-primary',
};

const sizeClasses: Record<BadgeSize, string> = {
  sm: 'px-2 py-0.5 text-label-sm',
  md: 'px-2.5 py-0.5 text-label-md',
};

export function Badge({
  className,
  variant = 'default',
  size = 'sm',
  dot = false,
  icon,
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border font-label tabular-nums whitespace-nowrap',
        variantClasses[variant],
        sizeClasses[size],
        className,
      )}
      {...props}
    >
      {dot && <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', dotClasses[variant])} aria-hidden="true" />}
      {icon && <span className="shrink-0 inline-flex items-center">{icon}</span>}
      <span>{children}</span>
    </span>
  );
}
