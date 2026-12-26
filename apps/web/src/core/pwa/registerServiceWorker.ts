/**
 * Registers the PWA Service Worker in production builds only so Next.js dev HMR
 * is never interfered with. Caches immutable static bundles & app shell assets
 * for instant menu transitions and non-blank offline fallback.
 */
const UPDATE_CHECK_INTERVAL_MS = 15 * 60 * 1000;
let registeredOnce = false;

export function registerServiceWorker(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  const allowDevSw = process.env.NEXT_PUBLIC_ENABLE_SW_DEV === 'true';
  if (process.env.NODE_ENV !== 'production' && !allowDevSw) return;
  if (registeredOnce) return;
  registeredOnce = true;

  let lastUpdateCheck = Date.now();

  const register = () => {
    void navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((registration) => {
        const maybeCheckUpdate = () => {
          if (document.visibilityState !== 'visible') return;
          if (!navigator.onLine) return;
          if (Date.now() - lastUpdateCheck < UPDATE_CHECK_INTERVAL_MS) return;
          lastUpdateCheck = Date.now();
          void registration.update().catch(() => undefined);
        };
        document.addEventListener('visibilitychange', maybeCheckUpdate);
      })
      .catch(() => {
        // Service worker registration is a progressive enhancement; ignore failures silently.
      });
  };

  if (document.readyState === 'complete') {
    register();
  } else {
    window.addEventListener('load', register, { once: true });
  }
}
