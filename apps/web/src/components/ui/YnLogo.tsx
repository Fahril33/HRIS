import { cn } from '@/lib/cn';

export interface YnLogoProps {
  /** 'full' renders LOGO HRIS FULL.png (for expanded sidenav); 'icon' renders LOGO HRIS.png (for compact logo spots) */
  variant?: 'icon' | 'full';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const iconBoxClasses: Record<NonNullable<YnLogoProps['size']>, string> = {
  sm: 'h-7 w-7',
  md: 'h-9 w-9',
  lg: 'h-12 w-12',
};

const fullSizeClasses: Record<NonNullable<YnLogoProps['size']>, string> = {
  sm: 'h-8 w-auto max-w-[160px]',
  md: 'h-11 w-auto max-w-[196px]',
  lg: 'h-12 w-auto max-w-[216px]',
};

/**
 * Yudha Nusantara (YN) Brand Logo without border or background container.
 * Uses tight crop scaling on the square icon PNG to eliminate built-in transparent padding.
 */
export function YnLogo({ variant = 'icon', size = 'md', className }: YnLogoProps) {
  if (variant === 'full') {
    return (
      <img
        src="/assets/LOGO%20HRIS%20FULL.png"
        alt="Yudha Nusantara"
        draggable={false}
        className={cn(
          'block object-contain shrink-0 select-none',
          fullSizeClasses[size],
          className,
        )}
      />
    );
  }

  return (
    <span
      className={cn(
        'inline-flex items-center justify-center overflow-hidden shrink-0 select-none',
        iconBoxClasses[size],
        className,
      )}
    >
      <img
        src="/assets/LOGO%20HRIS.png"
        alt="YN"
        draggable={false}
        className="w-full h-full object-contain scale-[1.7] pointer-events-none"
      />
    </span>
  );
}
