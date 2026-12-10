import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

const customTwMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [
        'text-display-lg',
        'text-display-lg-mobile',
        'text-headline-lg',
        'text-headline-lg-mobile',
        'text-title-lg',
        'text-title-md',
        'text-body-md',
        'text-body-sm',
        'text-label-lg',
        'text-label-md',
        'text-label-sm',
        'text-mono-sm',
      ],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return customTwMerge(clsx(inputs));
}
