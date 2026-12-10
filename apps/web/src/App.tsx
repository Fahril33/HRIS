'use client';

import { useState } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ConnectionProvider } from '@/core/connection/ConnectionProvider';
import { AuthProvider } from '@/core/auth/AuthContext';
import { RegionFilterProvider } from '@/core/region/RegionFilterContext';
import { LayoutPreferenceProvider } from '@/core/ui/LayoutPreferenceContext';
import { ToastProvider } from '@/components/ui';
import { AppRoutes } from './routes';

export function App() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: false,
            retry: false,
          },
          mutations: {
            retry: false,
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ConnectionProvider>
          <AuthProvider>
            <RegionFilterProvider>
              <LayoutPreferenceProvider>
                <ToastProvider>
                  <AppRoutes />
                </ToastProvider>
              </LayoutPreferenceProvider>
            </RegionFilterProvider>
          </AuthProvider>
        </ConnectionProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
