import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  type ReactNode,
} from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { DEFAULT_TIMEZONE, REGION_TIMEZONES, type Region, type RegionTimezone } from '@hris/shared';
import { useAuth } from '../auth/AuthContext';
import { apiClient, configureApiClient } from '../connection/apiClient';

export interface RegionFilterContextValue {
  /** Selected region UUID, or null when viewing all regions (super_admin only). */
  regionId: string | null;
  setRegionId: (nextRegionId: string | null) => void;
  regions: Region[];
  isLoadingRegions: boolean;
  isRegionsError: boolean;
  refetchRegions: () => void;
  activeRegion: Region | null;
  activeTimezone: RegionTimezone;
  isRegionLocked: boolean;
}

const RegionFilterContext = createContext<RegionFilterContextValue | null>(null);

export function RegionFilterProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated, isAdmin } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const {
    data: regions = [],
    isLoading: isLoadingRegions,
    isError: isRegionsError,
    refetch: refetchRegionsQuery,
  } = useQuery({
    queryKey: ['regions', 'global-filter'],
    queryFn: () => apiClient.get<Region[]>('/satkers', { query: { limit: 100 } }),
    enabled: isAuthenticated && isAdmin,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const refetchRegions = useCallback(() => {
    void refetchRegionsQuery();
  }, [refetchRegionsQuery]);

  const urlRegionId = searchParams.get('region_id');
  // Wave 5A: Both SUPER_ADMIN and centralized HRD can filter across all Satkers.
  const regionId = urlRegionId && urlRegionId.trim() !== '' ? urlRegionId : null;

  const setRegionId = useCallback(
    (nextRegionId: string | null) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (nextRegionId) {
            next.set('region_id', nextRegionId);
          } else {
            next.delete('region_id');
          }
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const activeRegion = useMemo(
    () => (regionId ? regions.find((r) => r.id === regionId) ?? null : null),
    [regionId, regions],
  );

  const browserRegionTimezone = useMemo<RegionTimezone | null>(() => {
    if (typeof Intl === 'undefined') return null;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return (REGION_TIMEZONES as readonly string[]).includes(tz) ? (tz as RegionTimezone) : null;
  }, []);

  const commonSatkerTimezone = useMemo<RegionTimezone | null>(() => {
    const distinct = new Set(regions.map((r) => r.timezone).filter(Boolean));
    return distinct.size === 1 ? (Array.from(distinct)[0] as RegionTimezone) : null;
  }, [regions]);

  // Priority when viewing "Semua Wilayah":
  // 1. Selected Satker timezone
  // 2. Admin's local browser timezone (if WIB/WITA/WIT)
  // 3. Common timezone shared by all Satkers (e.g. all WITA)
  // 4. DEFAULT_TIMEZONE fallback
  const activeTimezone: RegionTimezone =
    activeRegion?.timezone ?? browserRegionTimezone ?? commonSatkerTimezone ?? DEFAULT_TIMEZONE;

  // Keep X-Request-Timezone header consistent with activeTimezone / browser timezone.
  useEffect(() => {
    const browserTz =
      typeof Intl !== 'undefined'
        ? Intl.DateTimeFormat().resolvedOptions().timeZone || DEFAULT_TIMEZONE
        : DEFAULT_TIMEZONE;
    configureApiClient({
      getTimezone: () => (isAdmin && activeRegion?.timezone ? activeRegion.timezone : browserTz),
    });
  }, [isAdmin, activeRegion?.timezone]);

  const value = useMemo<RegionFilterContextValue>(
    () => ({
      regionId,
      setRegionId,
      regions,
      isLoadingRegions,
      isRegionsError,
      refetchRegions,
      activeRegion,
      activeTimezone,
      isRegionLocked: false,
    }),
    [
      regionId,
      setRegionId,
      regions,
      isLoadingRegions,
      isRegionsError,
      refetchRegions,
      activeRegion,
      activeTimezone,
    ],
  );

  return <RegionFilterContext.Provider value={value}>{children}</RegionFilterContext.Provider>;
}

export function useRegionFilter(): RegionFilterContextValue {
  const ctx = useContext(RegionFilterContext);
  if (!ctx) {
    throw new Error('useRegionFilter harus dipanggil di dalam RegionFilterProvider');
  }
  return ctx;
}
