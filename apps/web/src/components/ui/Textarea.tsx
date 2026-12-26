import { forwardRef, useId, type TextareaHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  hint?: string;
  error?: string;
  wrapperClassName?: string;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, wrapperClassName, label, hint, error, id, required, rows = 3, ...props }, ref) => {
    const autoId = useId();
    const textareaId = id ?? autoId;

    return (
      <div className={cn('flex flex-col gap-1.5 w-full min-w-0', wrapperClassName)}>
        {label && (
          <label htmlFor={textareaId} className="font-label text-label-md text-on-surface">
            {label}
            {required && <span className="text-error ml-0.5">*</span>}
          </label>
        )}
        <textarea
          ref={ref}
          id={textareaId}
          rows={rows}
          required={required}
          aria-invalid={error ? true : undefined}
          className={cn(
            'w-full min-w-0 rounded border bg-surface-card px-3 py-2 font-body text-[16px] sm:text-body-md text-on-surface placeholder:text-outline transition-colors duration-state-change focus:outline-none focus:ring-2 disabled:bg-surface-muted disabled:text-outline disabled:cursor-not-allowed',
            error
              ? 'border-error focus:border-error focus:ring-error/20'
              : 'border-border focus:border-accent focus:ring-accent/20',
            className,
          )}
          {...props}
        />
        {error ? (
          <p className="font-body text-body-sm text-error">{error}</p>
        ) : hint ? (
          <p className="font-body text-body-sm text-outline">{hint}</p>
        ) : null}
      </div>
    );
  },
);

Textarea.displayName = 'Textarea';
