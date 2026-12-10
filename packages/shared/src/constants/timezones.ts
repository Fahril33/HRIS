/** Supported IANA timezones for Indonesian regions (WIB / WITA / WIT). */
export const REGION_TIMEZONES = ['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura'] as const;
export type RegionTimezone = (typeof REGION_TIMEZONES)[number];

export const REGION_TIMEZONE_LABELS: Record<RegionTimezone, string> = {
  'Asia/Jakarta': 'WIB (UTC+7)',
  'Asia/Makassar': 'WITA (UTC+8)',
  'Asia/Jayapura': 'WIT (UTC+9)',
};

export const REGION_TIMEZONE_ABBR: Record<RegionTimezone, string> = {
  'Asia/Jakarta': 'WIB',
  'Asia/Makassar': 'WITA',
  'Asia/Jayapura': 'WIT',
};

export const DEFAULT_TIMEZONE: RegionTimezone = 'Asia/Jakarta';
export const DEFAULT_LOCALE = 'id-ID';
