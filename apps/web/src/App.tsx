'use client';

import { useEffect, useState } from 'react';
import { BrowserRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ConnectionProvider } from '@/core/connection/ConnectionProvider';
import { AuthProvider } from '@/core/auth/AuthContext';
import { RegionFilterProvider } from '@/core/region/RegionFilterContext';
import { LayoutPreferenceProvider } from '@/core/ui/LayoutPreferenceContext';
import { registerServiceWorker } from '@/core/pwa/registerServiceWorker';
import { subscribeCrossTabQuerySync } from '@/core/query/realtimeSync';
import { useSyncVersionsPolling } from '@/core/query/useSyncVersionsPolling';
import { RouteErrorBoundary, ToastProvider } from '@/components/ui';
import { DownloadNotice } from '@/features/documents/DownloadNotice';
import { AppRoutes } from './routes';

function SyncVersionsPoller() {
  useSyncVersionsPolling();
  return null;
}

function RootRouteBoundary() {
  const location = useLocation();
  return (
    <RouteErrorBoundary scope="app" resetKey={location.pathname}>
      <AppRoutes />
    </RouteErrorBoundary>
  );
}

export function App() {
  useEffect(() => {
    registerServiceWorker();
  }, []);

  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60_000,
            gcTime: 15 * 60_000,
            networkMode: 'offlineFirst',
            refetchOnWindowFocus: false,
            refetchOnReconnect: true,
            retry: false,
          },
          mutations: {
            retry: false,
          },
        },
      }),
  );

  // Sync query invalidations across sibling tabs of the same browser origin.
  useEffect(() => {
    return subscribeCrossTabQuerySync(queryClient);
  }, [queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ConnectionProvider>
          <AuthProvider>
            <SyncVersionsPoller />
            <RegionFilterProvider>
              <LayoutPreferenceProvider>
                <ToastProvider>
                  <RootRouteBoundary />
                  <DownloadNotice />
                </ToastProvider>
              </LayoutPreferenceProvider>
            </RegionFilterProvider>
          </AuthProvider>
        </ConnectionProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
