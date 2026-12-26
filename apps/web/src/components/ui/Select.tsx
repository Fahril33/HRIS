import { forwardRef, useId, type SelectHTMLAttributes } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  hint?: string;
  error?: string;
  placeholder?: string;
  options?: SelectOption[];
  wrapperClassName?: string;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  (
    {
      className,
      wrapperClassName,
      label,
      hint,
      error,
      placeholder,
      options,
      children,
      id,
      required,
      ...props
    },
    ref,
  ) => {
    const autoId = useId();
    const selectId = id ?? autoId;

    return (
      <div className={cn('flex flex-col gap-1.5 w-full min-w-0', wrapperClassName)}>
        {label && (
          <label htmlFor={selectId} className="font-label text-label-md text-on-surface">
            {label}
            {required && <span className="text-error ml-0.5">*</span>}
          </label>
        )}
        <div className="relative flex items-center min-w-0">
          <select
            ref={ref}
            id={selectId}
            required={required}
            aria-invalid={error ? true : undefined}
            className={cn(
              'w-full min-w-0 appearance-none rounded border bg-surface-card pl-3 pr-9 py-2 font-body text-[16px] sm:text-body-md text-on-surface transition-colors duration-state-change focus:outline-none focus:ring-2 disabled:bg-surface-muted disabled:text-outline disabled:cursor-not-allowed',
              error
                ? 'border-error focus:border-error focus:ring-error/20'
                : 'border-border focus:border-accent focus:ring-accent/20',
              className,
            )}
            {...props}
          >
            {placeholder !== undefined && (
              <option value="" disabled={required}>
                {placeholder}
              </option>
            )}
            {options
              ? options.map((opt) => (
                  <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                    {opt.label}
                  </option>
                ))
              : children}
          </select>
          <ChevronDown
            className="w-4 h-4 text-outline pointer-events-none absolute right-3"
            aria-hidden="true"
          />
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

Select.displayName = 'Select';
