import type { ReactNode } from 'react';
import { Inbox } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({ icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center px-6 py-10 gap-3',
        className,
      )}
    >
      <div className="w-11 h-11 rounded-full bg-surface-muted text-outline flex items-center justify-center">
        {icon ?? <Inbox className="w-5 h-5" aria-hidden="true" />}
      </div>
      <div className="flex flex-col gap-1 max-w-sm">
        <p className="font-title text-title-md text-on-surface-card">{title}</p>
        {description && <p className="font-body text-body-sm text-outline">{description}</p>}
      </div>
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}
