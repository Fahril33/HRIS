import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  type ReactNode,
} from 'react';
import { ADMIN_NAV_ITEMS } from '@/layouts/adminNavConfig';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { DEFAULT_TIMEZONE, type Region, type RegionTimezone } from '@hris/shared';
import { useAuth } from '../auth/AuthContext';
import { apiClient, configureApiClient } from '../connection/apiClient';

export interface RegionFilterContextValue {
  /** Selected region UUID, or null when viewing all regions (super_admin only). */
  regionId: string | null;
  setRegionId: (nextRegionId: string | null) => void;
  regions: Region[];
  isLoadingRegions: boolean;
  activeRegion: Region | null;
  activeTimezone: RegionTimezone;
  isRegionLocked: boolean;
}

const RegionFilterContext = createContext<RegionFilterContextValue | null>(null);

export function RegionFilterProvider({ children }: { children: ReactNode }) {
  const { user, isAuthenticated, isAdmin, isBranchAdmin } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const { data: regions = [], isLoading: isLoadingRegions } = useQuery({
    queryKey: ['regions', 'global-filter'],
    queryFn: () => apiClient.get<Region[]>('/satkers'),
    enabled: isAuthenticated && isAdmin,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const urlRegionId = searchParams.get('region_id');
  const { pathname } = useLocation();
  const syncBranchFilter = ADMIN_NAV_ITEMS.some(
    (item) => item.to === pathname && (!item.roles || item.roles.includes('branch_admin')),
  );
  const lockedRegionId = isBranchAdmin ? (user?.region_id ?? null) : null;
  const regionId = lockedRegionId ?? (urlRegionId && urlRegionId.trim() !== '' ? urlRegionId : null);

  const setRegionId = useCallback(
    (nextRegionId: string | null) => {
      if (isBranchAdmin) return;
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
    [isBranchAdmin, setSearchParams],
  );

  // Ensure branch_admin URL stays synced with their assigned region_id when on admin pages
  useEffect(() => {
    if (syncBranchFilter && isBranchAdmin && lockedRegionId && urlRegionId !== lockedRegionId) {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set('region_id', lockedRegionId);
          return next;
        },
        { replace: true },
      );
    }
  }, [syncBranchFilter, isBranchAdmin, lockedRegionId, urlRegionId, setSearchParams]);

  const activeRegion = useMemo(
    () => (regionId ? regions.find((r) => r.id === regionId) ?? null : null),
    [regionId, regions],
  );

  const activeTimezone: RegionTimezone = activeRegion?.timezone ?? DEFAULT_TIMEZONE;

  useEffect(() => {
    configureApiClient({
      getTimezone: () => activeTimezone,
    });
  }, [activeTimezone]);

  const value = useMemo<RegionFilterContextValue>(
    () => ({
      regionId,
      setRegionId,
      regions,
      isLoadingRegions,
      activeRegion,
      activeTimezone,
      isRegionLocked: Boolean(isBranchAdmin && user?.region_id),
    }),
    [regionId, setRegionId, regions, isLoadingRegions, activeRegion, activeTimezone, isBranchAdmin, user?.region_id],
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
