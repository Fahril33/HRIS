import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useOverlayBackGuard } from '@/core/navigation/useOverlayBackGuard';
import { cn } from '@/lib/cn';

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  size?: ModalSize;
  children: ReactNode;
  footer?: ReactNode;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  /** Locks closing via backdrop, Escape, and header X button (e.g. while a mutation is pending). */
  preventClose?: boolean;
  className?: string;
}

const sizeClasses: Record<ModalSize, string> = {
  sm: 'max-w-sm',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
};

// Module-level modal stack ensures nested modals only close the topmost layer on Escape
// and restore body scroll lock only when the final modal closes.
const openModalStack: symbol[] = [];
let savedBodyOverflow: string | null = null;
const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Modal({
  open,
  onClose,
  title,
  description,
  size = 'md',
  children,
  footer,
  closeOnBackdrop = true,
  closeOnEscape = true,
  preventClose = false,
  className,
}: ModalProps) {
  const effectiveCloseOnBackdrop = closeOnBackdrop && !preventClose;
  const effectiveCloseOnEscape = closeOnEscape && !preventClose;
  const effectiveCanClose = !preventClose && (closeOnBackdrop || closeOnEscape);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const closeOnEscapeRef = useRef(effectiveCloseOnEscape);
  closeOnEscapeRef.current = effectiveCloseOnEscape;
  const mouseDownOnBackdropRef = useRef(false);
  const dialogPanelRef = useRef<HTMLDivElement | null>(null);

  useOverlayBackGuard({
    open,
    onClose: () => onCloseRef.current(),
    canClose: effectiveCanClose,
  });

  useEffect(() => {
    if (!open) return;

    const modalId = Symbol('modal');
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (openModalStack.length === 0) {
      savedBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    openModalStack.push(modalId);

    // Move keyboard focus inside the newly opened dialog if focus is outside it
    const panel = dialogPanelRef.current;
    if (panel && !panel.contains(document.activeElement)) {
      const firstFocusable = panel.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
      (firstFocusable ?? panel).focus({ preventScroll: true });
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (openModalStack[openModalStack.length - 1] !== modalId) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (closeOnEscapeRef.current) {
          onCloseRef.current();
        }
        return;
      }

      // Focus trap for Tab / Shift+Tab within the topmost modal
      if (e.key === 'Tab' && dialogPanelRef.current) {
        const focusables = Array.from(
          dialogPanelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        ).filter((el) => el.offsetParent !== null || el === document.activeElement);
        if (focusables.length === 0) {
          e.preventDefault();
          dialogPanelRef.current.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (!first || !last) return;
        if (e.shiftKey) {
          if (document.activeElement === first || !dialogPanelRef.current.contains(document.activeElement)) {
            e.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      const idx = openModalStack.lastIndexOf(modalId);
      if (idx !== -1) openModalStack.splice(idx, 1);
      if (openModalStack.length === 0) {
        document.body.style.overflow = savedBodyOverflow ?? '';
        savedBodyOverflow = null;
      }
      if (previouslyFocused && document.contains(previouslyFocused)) {
        previouslyFocused.focus();
      }
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-primary/50 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Dialog'}
      onMouseDown={(e) => {
        mouseDownOnBackdropRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (
          effectiveCloseOnBackdrop &&
          e.target === e.currentTarget &&
          mouseDownOnBackdropRef.current
        ) {
          onClose();
        }
        mouseDownOnBackdropRef.current = false;
      }}
    >
      <div
        ref={dialogPanelRef}
        tabIndex={-1}
        className={cn(
          'w-full bg-surface-card text-on-surface-card border border-border rounded-md shadow-xl flex flex-col max-h-[90vh] max-h-[90dvh] transition-all duration-surface-enter ease-surface-enter focus:outline-none',
          sizeClasses[size],
          className,
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {(title || description) && (
          <div className="px-5 py-4 border-b border-border flex items-start justify-between gap-4 shrink-0">
            <div className="min-w-0">
              {title && <h2 className="font-title text-title-lg text-on-surface-card">{title}</h2>}
              {description && (
                <p className="font-body text-body-sm text-outline mt-0.5">{description}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                if (effectiveCanClose) onClose();
              }}
              disabled={!effectiveCanClose}
              aria-label="Tutup dialog"
              className="p-1.5 rounded text-outline hover:text-on-surface hover:bg-surface-muted transition-colors duration-state-change disabled:opacity-40 disabled:pointer-events-none shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="p-5 overflow-y-auto flex-1">{children}</div>

        {footer && (
          <div className="px-5 py-3.5 border-t border-border bg-surface/50 rounded-b-md flex items-center justify-end gap-2.5 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

export const Dialog = Modal;
