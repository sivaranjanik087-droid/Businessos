/**
 * BusinessOS AI — shared API contract types.
 * Single source of truth consumed by both apps/api and apps/web.
 */

// ---------------------------------------------------------------------------
// Response envelopes
// ---------------------------------------------------------------------------

/** Standard single-resource envelope returned by all successful endpoints. */
export interface ApiResponse<T> {
  data: T;
}

/** Pagination metadata attached to list endpoints. */
export interface ApiPageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** Standard list envelope. */
export interface ApiListResponse<T> {
  data: T[];
  meta: ApiPageMeta;
}

/** Uniform error body produced by the API's global exception filter. */
export interface ApiErrorBody {
  statusCode: number;
  message: string | string[];
  /** Stable machine-readable error code, e.g. AUTH_INVALID_CREDENTIALS. */
  code?: string;
  path?: string;
  timestamp: string;
}

// ---------------------------------------------------------------------------
// Health
// ---------------------------------------------------------------------------

export interface DatabaseHealth {
  connected: boolean;
  latencyMs?: number;
  error?: string;
}

export type ApiEnvironment = 'development' | 'test' | 'production';

export interface HealthResponse {
  status: 'ok' | 'degraded';
  service: 'businessos-api';
  version: string;
  environment: ApiEnvironment;
  uptimeSeconds: number;
  timestamp: string;
  database: DatabaseHealth;
}
