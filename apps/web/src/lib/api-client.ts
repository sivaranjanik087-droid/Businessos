import type { ApiErrorBody } from '@businessos/types';

const BASE_URL: string =
  (import.meta.env.VITE_API_URL as string | undefined) ?? '/api/v1';

/** Typed error carrying the API's uniform error body, or a network failure. */
export class ApiClientError extends Error {
  readonly statusCode?: number;
  readonly code?: string;
  readonly details?: string | string[];

  constructor(
    message: string,
    options: { statusCode?: number; code?: string; details?: string | string[] } = {},
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.statusCode = options.statusCode;
    this.code = options.code;
    this.details = options.details;
  }
}

async function parseErrorBody(response: Response): Promise<never> {
  let body: ApiErrorBody | null = null;
  try {
    body = (await response.json()) as ApiErrorBody;
  } catch {
    // Non-JSON error payload (proxy down, HTML error page, ...)
  }

  if (body) {
    const message = Array.isArray(body.message)
      ? body.message.join(', ')
      : (body.message ?? 'Request failed');
    throw new ApiClientError(message, {
      statusCode: body.statusCode,
      code: body.code,
      details: body.message,
    });
  }

  throw new ApiClientError(
    `Request failed with status ${response.status}`,
    { statusCode: response.status },
  );
}

function authHeaders(): Record<string, string> {
  const token = localStorage.getItem('bos_access_token');
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** Typed fetch wrapper around the uniform `{ data }` envelope. */
export async function apiGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      headers: { Accept: 'application/json', ...authHeaders() },
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiClientError('Cannot reach the server. Is the API running?');
  }

  if (!response.ok) await parseErrorBody(response);
  const payload = (await response.json()) as { data: T };
  return payload.data;
}

export async function apiPost<T>(path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...authHeaders(),
      },
      body: body != null ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiClientError('Cannot reach the server. Is the API running?');
  }
  if (!response.ok) await parseErrorBody(response);
  const payload = (await response.json()) as { data: T };
  return payload.data;
}

export async function apiPatch<T>(path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...authHeaders(),
      },
      body: body != null ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiClientError('Cannot reach the server. Is the API running?');
  }
  if (!response.ok) await parseErrorBody(response);
  const payload = (await response.json()) as { data: T };
  return payload.data;
}

export async function apiDelete<T>(path: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method: 'DELETE',
      headers: { Accept: 'application/json', ...authHeaders() },
    });
  } catch {
    throw new ApiClientError('Cannot reach the server. Is the API running?');
  }
  if (!response.ok) await parseErrorBody(response);
  const payload = (await response.json()) as { data: T };
  return payload.data;
}
