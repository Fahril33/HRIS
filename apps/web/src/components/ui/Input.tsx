import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
  leftIcon?: ReactNode;
  rightElement?: ReactNode;
  wrapperClassName?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  (
    {
      className,
      wrapperClassName,
      label,
      hint,
      error,
      leftIcon,
      rightElement,
      id,
      required,
      ...props
    },
    ref,
  ) => {
    const autoId = useId();
    const inputId = id ?? autoId;

    return (
      <div className={cn('flex flex-col gap-1.5 w-full min-w-0', wrapperClassName)}>
        {label && (
          <label htmlFor={inputId} className="font-label text-label-md text-on-surface">
            {label}
            {required && <span className="text-error ml-0.5">*</span>}
          </label>
        )}
        <div className="relative flex items-center min-w-0">
          {leftIcon && (
            <span
              aria-hidden="true"
              className="absolute left-3 text-outline pointer-events-none flex items-center"
            >
              {leftIcon}
            </span>
          )}
          <input
            ref={ref}
            id={inputId}
            required={required}
            aria-invalid={error ? true : undefined}
            className={cn(
              'w-full min-w-0 rounded border bg-surface-card py-2 font-body text-[16px] sm:text-body-md text-on-surface placeholder:text-outline transition-colors duration-state-change focus:outline-none focus:ring-2 disabled:bg-surface-muted disabled:text-outline disabled:cursor-not-allowed',
              leftIcon ? 'pl-9' : 'pl-3',
              rightElement ? 'pr-10' : 'pr-3',
              error
                ? 'border-error focus:border-error focus:ring-error/20'
                : 'border-border focus:border-accent focus:ring-accent/20',
              className,
            )}
            {...props}
          />
          {rightElement && (
            <div className="absolute right-2.5 flex items-center">{rightElement}</div>
          )}
        </div>
        {error ? (
          <p className="font-body text-body-sm text-error">{error}</p>
        ) : hint ? (
          <p className="font-body text-body-sm text-outline">{hint}</p>
        ) : null}
      </div>
    );
  },
);

Input.displayName = 'Input';
