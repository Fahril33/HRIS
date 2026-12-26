import {
  lazy,
  useContext,
  type ComponentProps,
  type ComponentType,
  type LazyExoticComponent,
} from 'react';
import { RetryNonceContext } from '@/components/ui/RouteErrorBoundary';

type LazyModule<T extends ComponentType<any>> = { default: T };

/**
 * Retryable wrapper around React's native `lazy()`.
 * - Keeps a stable module-level `React.lazy` instance across React 18 Suspense retries
 *   so suspended renders never loop.
 * - Replaces the rejected `React.lazy` instance ONLY when `RouteErrorBoundary` increments
 *   `RetryNonceContext` (on user Retry, `window.online` recovery, or route navigation).
 * - Once resolved, caches the component directly so future mounts render without re-suspending.
 */
export function retryableLazy<T extends ComponentType<any>>(
  importer: () => Promise<LazyModule<T>>,
): ComponentType<ComponentProps<T>> {
  let resolved: T | null = null;
  let cachedLazy: LazyExoticComponent<T> | null = null;
  let cachedNonce = -1;

  function RetryableLazyComponent(props: ComponentProps<T>) {
    const retryNonce = useContext(RetryNonceContext);

    if (resolved) {
      const ResolvedComp = resolved;
      return <ResolvedComp {...props} />;
    }

    if (!cachedLazy || cachedNonce !== retryNonce) {
      cachedNonce = retryNonce;
      cachedLazy = lazy(async () => {
        const mod = await importer();
        resolved = mod.default;
        return mod;
      });
    }

    const LazyInner = cachedLazy as unknown as ComponentType<ComponentProps<T>>;
    return <LazyInner {...props} />;
  }

  return RetryableLazyComponent;
}
