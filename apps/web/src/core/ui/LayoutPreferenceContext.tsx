import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Monitor, Smartphone, Sparkles } from 'lucide-react';

export type LayoutMode = 'auto' | 'mobile' | 'desktop';

const STORAGE_KEY = 'absensipro.ui.layoutMode';

interface LayoutPreferenceContextValue {
  layoutMode: LayoutMode;
  effectiveLayout: 'mobile' | 'desktop';
  setLayoutMode: (mode: LayoutMode) => void;
  cycleLayoutMode: () => void;
}

const LayoutPreferenceContext = createContext<LayoutPreferenceContextValue | null>(null);

function readStoredLayoutMode(): LayoutMode {
  if (typeof window === 'undefined') return 'auto';
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === 'auto' || raw === 'mobile' || raw === 'desktop') return raw;
  } catch {
    // ignore storage restriction
  }
  return 'auto';
}

export function LayoutPreferenceProvider({ children }: { children: ReactNode }) {
  const [layoutMode, setLayoutModeState] = useState<LayoutMode>(() => readStoredLayoutMode());
  const [isDesktopViewport, setIsDesktopViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => setIsDesktopViewport(window.innerWidth >= 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const setLayoutMode = useCallback((mode: LayoutMode) => {
    setLayoutModeState(mode);
    try {
      window.localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      // ignore storage restriction
    }
  }, []);

  const cycleLayoutMode = useCallback(() => {
    setLayoutMode(
      layoutMode === 'auto' ? 'desktop' : layoutMode === 'desktop' ? 'mobile' : 'auto',
    );
  }, [layoutMode, setLayoutMode]);

  const effectiveLayout: 'mobile' | 'desktop' =
    layoutMode === 'auto' ? (isDesktopViewport ? 'desktop' : 'mobile') : layoutMode;

  const value = useMemo<LayoutPreferenceContextValue>(
    () => ({ layoutMode, effectiveLayout, setLayoutMode, cycleLayoutMode }),
    [layoutMode, effectiveLayout, setLayoutMode, cycleLayoutMode],
  );

  return (
    <LayoutPreferenceContext.Provider value={value}>
      {children}
    </LayoutPreferenceContext.Provider>
  );
}

export function useLayoutPreference(): LayoutPreferenceContextValue {
  const ctx = useContext(LayoutPreferenceContext);
  if (!ctx) {
    return {
      layoutMode: 'auto',
      effectiveLayout: 'mobile',
      setLayoutMode: () => undefined,
      cycleLayoutMode: () => undefined,
    };
  }
  return ctx;
}

export function LayoutModeToggle({ variant = 'light' }: { variant?: 'light' | 'dark' }) {
  const { layoutMode, cycleLayoutMode } = useLayoutPreference();
  const Icon =
    layoutMode === 'desktop' ? Monitor : layoutMode === 'mobile' ? Smartphone : Sparkles;
  const label =
    layoutMode === 'desktop' ? 'Desktop' : layoutMode === 'mobile' ? 'Mobile' : 'Auto';

  return (
    <button
      type="button"
      onClick={cycleLayoutMode}
      title={`Mode tampilan: ${label} (klik untuk ubah Auto / Desktop / Mobile)`}
      className={
        variant === 'dark'
          ? 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary-soft text-on-primary border border-on-primary/20 font-label text-label-sm hover:bg-on-primary/15 transition-colors'
          : 'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-border bg-surface-card text-on-surface font-label text-label-sm hover:bg-surface-muted transition-colors'
      }
    >
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}
