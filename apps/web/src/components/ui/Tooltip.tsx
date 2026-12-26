import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HelpCircle } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface InfoTooltipProps {
  text: string;
  label?: string;
  align?: 'left' | 'center' | 'right';
  className?: string;
}

interface TooltipCoords {
  top: number;
  left: number;
  placement: 'top' | 'bottom';
  arrowLeft: number;
}

const VIEWPORT_PADDING = 12;
const GAP = 8;

/**
 * Accessible tooltip rendered via Portal to `document.body` so it is never clipped
 * by `overflow-hidden` cards, scrolling modals, or viewport edges.
 */
export function InfoTooltip({
  text,
  label = 'Informasi',
  align = 'center',
  className,
}: InfoTooltipProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<TooltipCoords | null>(null);
  const containerRef = useRef<HTMLSpanElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const tooltipRef = useRef<HTMLSpanElement | null>(null);
  const tooltipId = useId();

  const updatePosition = useCallback(() => {
    const trigger = buttonRef.current;
    const tip = tooltipRef.current;
    if (!trigger || !tip) return;

    const triggerRect = trigger.getBoundingClientRect();
    const tipRect = tip.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // Horizontal positioning honoring preferred alignment, clamped to viewport edges.
    let desiredLeft: number;
    if (align === 'left') {
      desiredLeft = triggerRect.left;
    } else if (align === 'right') {
      desiredLeft = triggerRect.right - tipRect.width;
    } else {
      desiredLeft = triggerRect.left + triggerRect.width / 2 - tipRect.width / 2;
    }
    const maxLeft = Math.max(VIEWPORT_PADDING, vw - tipRect.width - VIEWPORT_PADDING);
    const left = Math.min(Math.max(desiredLeft, VIEWPORT_PADDING), maxLeft);

    // Vertical positioning: prefer above trigger, flip below if insufficient top clearance.
    const spaceAbove = triggerRect.top - VIEWPORT_PADDING;
    const spaceBelow = vh - triggerRect.bottom - VIEWPORT_PADDING;
    let placement: 'top' | 'bottom' = 'top';
    let top: number;

    if (spaceAbove >= tipRect.height + GAP || spaceAbove >= spaceBelow) {
      placement = 'top';
      top = Math.max(VIEWPORT_PADDING, triggerRect.top - tipRect.height - GAP);
    } else {
      placement = 'bottom';
      top = Math.min(
        vh - tipRect.height - VIEWPORT_PADDING,
        triggerRect.bottom + GAP,
      );
    }

    const triggerCenterX = triggerRect.left + triggerRect.width / 2;
    const arrowLeft = Math.min(
      Math.max(triggerCenterX - left, 12),
      Math.max(12, tipRect.width - 12),
    );

    setCoords({ top, left, placement, arrowLeft });
  }, [align]);

  useLayoutEffect(() => {
    if (!open) {
      setCoords(null);
      return;
    }
    updatePosition();
  }, [open, updatePosition, text]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const handleReposition = () => {
      updatePosition();
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleReposition, true);
    window.addEventListener('resize', handleReposition);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleReposition, true);
      window.removeEventListener('resize', handleReposition);
    };
  }, [open, updatePosition]);

  return (
    <span
      ref={containerRef}
      className={cn('relative inline-flex items-center align-middle', className)}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-describedby={open ? tooltipId : undefined}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        className="inline-flex items-center justify-center rounded-full p-0.5 text-outline hover:text-accent focus:outline-none focus:ring-2 focus:ring-accent/30 transition-colors"
      >
        <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <span
            ref={tooltipRef}
            id={tooltipId}
            role="tooltip"
            style={{
              position: 'fixed',
              top: coords ? `${coords.top}px` : '-9999px',
              left: coords ? `${coords.left}px` : '-9999px',
              visibility: coords ? 'visible' : 'hidden',
            }}
            className="z-[9999] w-64 max-w-[calc(100vw-24px)] rounded-md bg-primary px-3 py-2 text-left font-body text-[12px] font-normal leading-relaxed text-on-primary shadow-xl pointer-events-none"
          >
            {text}
            {coords && (
              <span
                aria-hidden="true"
                style={{ left: `${coords.arrowLeft}px` }}
                className={cn(
                  'absolute -translate-x-1/2 border-4 border-transparent',
                  coords.placement === 'top'
                    ? 'top-full -mt-px border-t-primary'
                    : 'bottom-full -mb-px border-b-primary',
                )}
              />
            )}
          </span>,
          document.body,
        )}
    </span>
  );
}
