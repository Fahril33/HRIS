import { useEffect, useRef } from 'react';

let overlaySeq = 0;
const activeOverlayStack: string[] = [];

interface OverlayHistoryState {
  __hrisOverlayId?: string;
  [key: string]: unknown;
}

function getCurrentOverlayId(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  const st = window.history.state as OverlayHistoryState | null;
  return st && typeof st === 'object' ? st.__hrisOverlayId : undefined;
}

function pushOverlayState(overlayId: string): boolean {
  if (typeof window === 'undefined' || !window.history?.pushState) return false;
  try {
    const prev =
      window.history.state && typeof window.history.state === 'object'
        ? (window.history.state as Record<string, unknown>)
        : {};
    window.history.pushState({ ...prev, __hrisOverlayId: overlayId }, '');
    return true;
  } catch {
    return false;
  }
}

export interface UseOverlayBackGuardOptions {
  open: boolean;
  onClose: () => void;
  /** When false (e.g. during an active submission), Android/iOS back gesture will not dismiss the overlay. */
  canClose?: boolean;
}

/**
 * Integrates modals and mobile drawers with Android's hardware/gesture Back
 * button and iOS Safari edge-swipe back using a clean LIFO history stack.
 *
 * - Opening an overlay pushes a synthetic history marker.
 * - Pressing Back pops that marker and closes ONLY the topmost overlay instead
 *   of navigating away from the current page.
 * - Closing the overlay normally pops its own marker so browser history never
 *   accumulates dead entries.
 */
export function useOverlayBackGuard({
  open,
  onClose,
  canClose = true,
}: UseOverlayBackGuardOptions): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const canCloseRef = useRef(canClose);
  canCloseRef.current = canClose;

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;

    const overlayId = `hris-overlay-${++overlaySeq}`;
    const pushed = pushOverlayState(overlayId);
    if (!pushed) return;

    activeOverlayStack.push(overlayId);
    let closedByPopState = false;

    const handlePopState = () => {
      const isTopmost = activeOverlayStack[activeOverlayStack.length - 1] === overlayId;
      if (!isTopmost) return;

      // Only handle when our overlay marker was actually popped.
      if (getCurrentOverlayId() === overlayId) return;

      if (canCloseRef.current) {
        closedByPopState = true;
        onCloseRef.current();
      } else {
        // Locked overlay (preventClose): restore marker so user does not leave the page.
        pushOverlayState(overlayId);
      }
    };

    window.addEventListener('popstate', handlePopState);

    return () => {
      window.removeEventListener('popstate', handlePopState);
      const idx = activeOverlayStack.lastIndexOf(overlayId);
      if (idx !== -1) {
        activeOverlayStack.splice(idx, 1);
      }

      if (!closedByPopState && getCurrentOverlayId() === overlayId) {
        try {
          window.history.back();
        } catch {
          // ignore history errors in restricted environments
        }
      }
    };
  }, [open]);
}
