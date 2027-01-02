import { useEffect, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useOverlayBackGuard } from '@/core/navigation/useOverlayBackGuard';
import { cn } from '@/lib/cn';

export type UserAvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';
export type UserAvatarVariant = 'brand' | 'muted' | 'accent';

export interface UserAvatarProps {
  src?: string | null;
  name: string;
  size?: UserAvatarSize;
  variant?: UserAvatarVariant;
  /** When true (default), clicking a loaded profile photo opens a responsive lightbox preview modal. */
  previewable?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<UserAvatarSize, string> = {
  xs: 'w-7 h-7 text-[11px]',
  sm: 'w-8 h-8 text-label-sm',
  md: 'w-9 h-9 text-label-md',
  lg: 'w-14 h-14 text-title-lg',
  xl: 'w-24 h-24 text-headline-md-mobile',
};

const VARIANT_CLASSES: Record<UserAvatarVariant, string> = {
  brand: 'bg-accent-bg text-on-accent-bg border border-accent/25',
  muted: 'bg-surface-muted text-on-surface-muted border border-border',
  accent: 'bg-accent text-on-accent border border-accent/30',
};

export function getAvatarInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return 'U';
  return cleaned
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

export function isSafeAvatarUrl(src: string | null | undefined): src is string {
  if (!src) return false;
  const trimmed = src.trim();
  if (!trimmed || trimmed.startsWith('//')) return false;
  return /^(https?:\/\/|data:image\/(png|jpeg|jpg|webp|gif|avif);base64,|blob:|\/)/i.test(trimmed);
}

const MAX_CACHED_AVATAR_URLS = 200;
const loadedAvatarUrls = new Set<string>();
const failedAvatarUrls = new Set<string>();

function rememberAvatarStatus(cache: Set<string>, url: string) {
  if (cache.has(url)) return;
  if (cache.size >= MAX_CACHED_AVATAR_URLS) {
    const oldest = cache.values().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.add(url);
}

/**
 * Circular user avatar with safe URL validation, persistent in-memory load
 * cache (prevents flashing/re-decoding on route transitions), and automatic
 * fallback to 2-letter uppercase initials when `avatar_url` is absent or fails.
 */
export function UserAvatar({
  src,
  name,
  size = 'sm',
  variant = 'muted',
  previewable = true,
  className,
}: UserAvatarProps) {
  const safeSrc = isSafeAvatarUrl(src) ? src : null;
  const [imgError, setImgError] = useState(() => Boolean(safeSrc && failedAvatarUrls.has(safeSrc)));
  const [isLoaded, setIsLoaded] = useState(() => Boolean(safeSrc && loadedAvatarUrls.has(safeSrc)));
  const [previewOpen, setPreviewOpen] = useState(false);

  useEffect(() => {
    if (!safeSrc) {
      setImgError(false);
      setIsLoaded(false);
      setPreviewOpen(false);
      return;
    }
    setImgError(failedAvatarUrls.has(safeSrc));
    setIsLoaded(loadedAvatarUrls.has(safeSrc));
  }, [safeSrc]);

  useOverlayBackGuard({
    open: previewOpen,
    onClose: () => setPreviewOpen(false),
  });

  useEffect(() => {
    if (!previewOpen) return;
    const handleKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setPreviewOpen(false);
      }
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [previewOpen]);

  const canRenderImage = Boolean(safeSrc && !imgError);
  const canPreview = Boolean(previewable && canRenderImage && safeSrc && isLoaded);

  const handleOpenPreview = (e: MouseEvent) => {
    if (!canPreview) return;
    e.stopPropagation();
    setPreviewOpen(true);
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (!canPreview) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      setPreviewOpen(true);
    }
  };

  return (
    <>
      <span
        role={canPreview ? 'button' : undefined}
        tabIndex={canPreview ? 0 : undefined}
        title={canPreview ? `Lihat foto profil ${name}` : undefined}
        aria-label={canPreview ? `Perbesar foto profil ${name}` : undefined}
        onClick={canPreview ? handleOpenPreview : undefined}
        onKeyDown={canPreview ? handleKeyDown : undefined}
        className={cn(
          'relative inline-flex items-center justify-center rounded-full overflow-hidden font-label shrink-0 select-none',
          SIZE_CLASSES[size],
          VARIANT_CLASSES[variant],
          canPreview &&
            'cursor-pointer hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1',
          className,
        )}
      >
        {canRenderImage && safeSrc ? (
          <>
            {!isLoaded && <span aria-hidden="true">{getAvatarInitials(name)}</span>}
            <img
              src={safeSrc}
              alt={`Foto profil ${name}`}
              loading="eager"
              decoding={loadedAvatarUrls.has(safeSrc) ? 'sync' : 'async'}
              referrerPolicy="no-referrer"
              onLoad={() => {
                failedAvatarUrls.delete(safeSrc);
                rememberAvatarStatus(loadedAvatarUrls, safeSrc);
                setIsLoaded(true);
              }}
              onError={() => {
                rememberAvatarStatus(failedAvatarUrls, safeSrc);
                setImgError(true);
                setIsLoaded(false);
              }}
              className={cn(
                'w-full h-full object-cover',
                !isLoaded && 'absolute inset-0 opacity-0',
                isLoaded && 'opacity-100',
              )}
            />
          </>
        ) : (
          <span aria-hidden="true">{getAvatarInitials(name)}</span>
        )}
      </span>

      {previewOpen &&
        safeSrc &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Foto profil ${name}`}
            onClick={(e) => {
              e.stopPropagation();
              setPreviewOpen(false);
            }}
            className="fixed inset-0 z-[90] flex flex-col items-center justify-center gap-3 p-4 sm:p-6 bg-black/75"
          >
            <button
              type="button"
              aria-label="Tutup pratinjau foto profil"
              onClick={(e) => {
                e.stopPropagation();
                setPreviewOpen(false);
              }}
              className="fixed top-4 right-4 z-[91] w-10 h-10 rounded-full bg-black/60 text-white hover:bg-black/80 flex items-center justify-center cursor-pointer transition-colors"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
            <img
              src={safeSrc}
              alt={`Foto profil ${name}`}
              onClick={(e) => e.stopPropagation()}
              className="max-w-[90vw] max-h-[75dvh] sm:max-w-[72vw] sm:max-h-[78dvh] md:max-w-[520px] md:max-h-[520px] w-auto h-auto rounded-lg object-contain bg-black/20 shadow-2xl"
            />
            <span className="font-label text-label-md text-white/95 text-center max-w-[90vw] truncate">
              {name}
            </span>
          </div>,
          document.body,
        )}
    </>
  );
}
