import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/cn';

export type ButtonVariant = 'primary' | 'dark' | 'secondary' | 'ghost' | 'danger' | 'outline';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  fullWidth?: boolean;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-brand-yn-blue text-on-accent hover:bg-brand-yn-blue-hover active:bg-brand-yn-blue-hover border border-transparent shadow-sm',
  dark:
    'bg-primary text-on-primary hover:bg-primary-soft active:opacity-95 border border-transparent shadow-sm',
  secondary:
    'bg-surface-card text-on-surface border border-border hover:bg-surface-muted active:bg-surface-muted/80',
  outline:
    'bg-transparent text-brand-yn-blue border border-brand-yn-blue/35 hover:bg-accent-bg active:bg-accent-bg/80',
  ghost:
    'bg-transparent text-on-surface-muted border border-transparent hover:bg-surface-muted hover:text-on-surface',
  danger:
    'bg-error text-on-error hover:opacity-95 active:opacity-90 border border-transparent shadow-sm',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'px-3 py-1.5 text-label-md gap-1.5 rounded',
  md: 'px-4 py-2 text-label-md gap-2 rounded',
  lg: 'px-4 py-3 text-label-lg gap-2.5 rounded',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = 'primary',
      size = 'md',
      loading = false,
      disabled,
      leftIcon,
      rightIcon,
      fullWidth = false,
      type = 'button',
      children,
      ...props
    },
    ref,
  ) => {
    const isDisabled = disabled || loading;

    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        className={cn(
          'inline-flex items-center justify-center font-label transition-all duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-yn-blue focus-visible:ring-offset-2 disabled:bg-disabled-bg disabled:text-disabled-text disabled:border-transparent disabled:shadow-none disabled:pointer-events-none select-none',
          variantClasses[variant],
          sizeClasses[size],
          fullWidth && 'w-full',
          className,
        )}
        {...props}
      >
        {loading ? (
          <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
        ) : (
          leftIcon && <span className="shrink-0 inline-flex items-center">{leftIcon}</span>
        )}
        <span>{children}</span>
        {!loading && rightIcon && (
          <span className="shrink-0 inline-flex items-center">{rightIcon}</span>
        )}
      </button>
    );
  },
);

Button.displayName = 'Button';
