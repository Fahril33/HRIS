import type { ApiError, PaginationMeta } from '../schemas/common';
import type { V2ApiError, V2PaginationMeta } from '../schemas/v2';

export interface ApiSuccess<T> {
  success: true;
  data: T;
  meta?: PaginationMeta;
}

export type ApiResponse<T> = ApiSuccess<T> | ApiError;

/** OpenAPI v2 envelope (hris-attendance-api/docs/openapi.yaml). */
export interface V2ApiSuccess<T> {
  success: true;
  message?: string;
  data: T;
  meta?: V2PaginationMeta;
}

export type V2ApiResponse<T> = V2ApiSuccess<T> | V2ApiError;

export interface HealthResponse {
  status: 'ok';
  service: string;
  version: string;
  time: string;
  uptime_s: number;
}

export const API_ERROR_CODES = [
  'BAD_REQUEST',
  'VALIDATION_ERROR',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'RATE_LIMITED',
  'INTERNAL_ERROR',
  'SERVICE_UNAVAILABLE',
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export const isApiError = (v: unknown): v is ApiError =>
  typeof v === 'object' && v !== null && (v as { success?: unknown }).success === false;

export function buildPaginationMeta(page: number, pageSize: number, total: number): PaginationMeta {
  return { page, page_size: pageSize, total, total_pages: Math.max(1, Math.ceil(total / pageSize)) };
}
