import { cn } from '@/lib/cn';

export interface ModuleLoaderProps {
  label?: string;
  className?: string;
}

/**
 * Modular Suspense fallback rendered inside persistent layout shells
 * so navigation chrome remains mounted during route transitions.
 */
export function ModuleLoader({ label = 'Memuat modul...', className }: ModuleLoaderProps) {
  return (
    <div className={cn('min-h-[240px] flex items-center justify-center p-6', className)}>
      <div className="flex items-center gap-2.5 text-outline font-label text-label-md">
        <span
          className="w-4 h-4 rounded-full border-2 border-[#0022B8] border-t-transparent animate-spin"
          aria-hidden="true"
        />
        <span>{label}</span>
      </div>
    </div>
  );
}
