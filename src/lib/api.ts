/**
 * Shared API utilities for DAL functions that call the real NestJS backend.
 * Phase 1 read-side swap — Doc 09 §6.
 */

import { API_BASE_URL, getApiBaseUrl } from './apiBase';
import {
  toSafeErrorMessage,
  GENERAL_SAFE_ERROR,
  NETWORK_ERROR_MESSAGE,
  TIMEOUT_ERROR_MESSAGE,
  SERVICE_UNAVAILABLE_MESSAGE,
  extractReferenceId,
} from './safeError';
export {
  API_BASE_URL,
  getApiBaseUrl,
  toSafeErrorMessage,
  GENERAL_SAFE_ERROR,
  NETWORK_ERROR_MESSAGE,
  TIMEOUT_ERROR_MESSAGE,
  SERVICE_UNAVAILABLE_MESSAGE,
};

const ADMIN_SESSION_KEY = 'prime_view_admin_session';
const MEMBER_SESSION_KEY = 'prime_view_member_session';

/**
 * Get the active admin JWT access token from sessionStorage or localStorage.
 */
export function getAdminToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const item = sessionStorage.getItem(ADMIN_SESSION_KEY) || localStorage.getItem(ADMIN_SESSION_KEY);
    if (item) {
      const parsed = JSON.parse(item);
      if (parsed?.token) return parsed.token;
    }
  } catch { /* ignore */ }
  return null;
}

/**
 * Get the active member JWT access token from sessionStorage.
 */
export function getMemberToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const item = sessionStorage.getItem(MEMBER_SESSION_KEY);
    if (item) {
      const parsed = JSON.parse(item);
      if (parsed?.token) return parsed.token;
    }
  } catch { /* ignore */ }
  return null;
}

/**
 * Build a standard Authorization header object from a token.
 */
export function authHeader(token?: string): Record<string, string> {
  if (!token) return {};
  return { Authorization: `Bearer ${token}` };
}

export interface ApiResponse<T> {
  ok: boolean;
  data?: T;
  error?: string;
  message?: string;
  status?: number;
  details?: any;
  fieldErrors?: Record<string, string>;
  referenceId?: string;
}

function resolveHttpErrorMessage(res: Response, body: any): { message: string; fieldErrors?: Record<string, string>; referenceId?: string } {
  const status = res.status;
  const fieldErrors: Record<string, string> | undefined = body?.fieldErrors || undefined;
  const referenceId: string | undefined = body?.referenceId || res.headers?.get('x-correlation-id') || extractReferenceId(body?.message) || undefined;

  // 1. 401 Unauthorized / Authentication & Session handling
  if (status === 401) {
    const rawMsg = typeof body?.message === 'string'
      ? body.message
      : Array.isArray(body?.message)
        ? body.message.join(', ')
        : '';
    const rawErr = typeof body?.error === 'string' ? body.error : '';
    const lowerMsg = rawMsg.toLowerCase().trim();

    if (
      rawErr === 'INVALID_CREDENTIALS' ||
      lowerMsg === 'invalid credentials.' ||
      lowerMsg === 'invalid credentials' ||
      lowerMsg.includes('incorrect username or password') ||
      lowerMsg.includes('invalid credential')
    ) {
      return {
        message: 'Incorrect username or password. Please check your credentials and try again.',
        fieldErrors,
        referenceId,
      };
    }

    if (rawErr === 'ACCOUNT_LOCKED' || lowerMsg.includes('account locked')) {
      return {
        message: 'Account locked due to too many failed attempts.',
        fieldErrors,
        referenceId,
      };
    }

    return {
      message: 'Your session has expired. Please sign in again.',
      fieldErrors,
      referenceId,
    };
  }

  // 2. Permission Denied
  if (status === 403) {
    const rawForbidden = body?.message || body?.error;
    const cleanMsg = typeof rawForbidden === 'string' && rawForbidden.trim()
      ? toSafeErrorMessage(rawForbidden)
      : 'You do not have permission to perform this action.';
    return {
      message: cleanMsg,
      fieldErrors,
      referenceId,
    };
  }

  // 3. Rate Limiting
  if (status === 429) {
    return {
      message: 'Too many requests. Please wait a moment before trying again.',
      fieldErrors,
      referenceId,
    };
  }

  // 4. Temporary Heavy Load
  if (status === 503) {
    return {
      message: SERVICE_UNAVAILABLE_MESSAGE,
      fieldErrors,
      referenceId,
    };
  }

  // 5. Unexpected Server Errors (5xx)
  if (status >= 500) {
    const message = referenceId
      ? `We couldn't complete your request right now. Please contact support with reference ID: ${referenceId}.`
      : "We couldn't complete your request right now. Please try again shortly.";
    return {
      message,
      fieldErrors,
      referenceId,
    };
  }

  // 6. Client / Validation / Conflict errors (400, 404, 409)
  const rawMsg = body?.message || body?.error || '';
  const safeMsg = toSafeErrorMessage(rawMsg);
  return {
    message: safeMsg,
    fieldErrors,
    referenceId,
  };
}

/**
 * Generic API GET helper (unwraps `{ data }` envelopes automatically).
 */
export async function apiGet<T>(path: string, token?: string, signal?: AbortSignal): Promise<ApiResponse<T>> {
  const rawRes = await apiGetRaw<any>(path, token, signal);
  if (!rawRes.ok) return rawRes;
  const body = rawRes.data;
  return { ok: true, data: (body?.data !== undefined ? body.data : body) as T, status: rawRes.status };
}

const TRANSIENT_GET_RETRY_DELAYS_MS = [250, 600];

function isTransientGetStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504;
}

async function waitWithAbort(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return false;
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Raw API GET helper that preserves top-level envelope metadata (e.g. `{ data, total, totalPages }`).
 * Includes bounded retry for transient network / gateway failures on idempotent GETs while
 * immediately respecting caller AbortSignal cancellations.
 */
export async function apiGetRaw<T>(path: string, token?: string, signal?: AbortSignal): Promise<ApiResponse<T>> {
  if (signal?.aborted) {
    return { ok: false, error: 'REQUEST_ABORTED', message: 'REQUEST_ABORTED', status: 0 };
  }

  for (let attempt = 0; attempt <= TRANSIENT_GET_RETRY_DELAYS_MS.length; attempt++) {
    try {
      const res = await fetch(`${API_BASE_URL}${path}`, {
        headers: { 'Content-Type': 'application/json', ...authHeader(token) },
        signal,
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        if (isTransientGetStatus(res.status) && attempt < TRANSIENT_GET_RETRY_DELAYS_MS.length) {
          const canContinue = await waitWithAbort(TRANSIENT_GET_RETRY_DELAYS_MS[attempt], signal);
          if (!canContinue) {
            return { ok: false, error: 'REQUEST_ABORTED', message: 'REQUEST_ABORTED', status: 0 };
          }
          continue;
        }
        const errInfo = resolveHttpErrorMessage(res, body);
        return {
          ok: false,
          error: errInfo.message,
          message: errInfo.message,
          status: res.status,
          details: body,
          fieldErrors: errInfo.fieldErrors,
          referenceId: errInfo.referenceId,
        };
      }
      return { ok: true, data: body as T, status: res.status };
    } catch (err: any) {
      if (err?.name === 'AbortError' || signal?.aborted) {
        if (signal?.aborted) {
          return { ok: false, error: 'REQUEST_ABORTED', message: 'REQUEST_ABORTED', status: 0 };
        }
        return { ok: false, error: TIMEOUT_ERROR_MESSAGE, message: TIMEOUT_ERROR_MESSAGE, status: 0 };
      }
      if (attempt < TRANSIENT_GET_RETRY_DELAYS_MS.length) {
        const canContinue = await waitWithAbort(TRANSIENT_GET_RETRY_DELAYS_MS[attempt], signal);
        if (!canContinue) {
          return { ok: false, error: 'REQUEST_ABORTED', message: 'REQUEST_ABORTED', status: 0 };
        }
        continue;
      }
      return { ok: false, error: NETWORK_ERROR_MESSAGE, message: NETWORK_ERROR_MESSAGE, status: 0 };
    }
  }

  return { ok: false, error: NETWORK_ERROR_MESSAGE, message: NETWORK_ERROR_MESSAGE, status: 0 };
}

/**
 * Generic API POST helper.
 */
export async function apiPost<T>(
  path: string,
  bodyData: any,
  token?: string,
  headers?: Record<string, string>
): Promise<ApiResponse<T>> {
  try {
    const res = await fetch(`${API_BASE_URL}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeader(token),
        ...(headers || {}),
      },
      body: JSON.stringify(bodyData),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      const errInfo = resolveHttpErrorMessage(res, body);
      return {
        ok: false,
        error: errInfo.message,
        message: errInfo.message,
        status: res.status,
        details: body,
        fieldErrors: errInfo.fieldErrors,
        referenceId: errInfo.referenceId,
      };
    }
    return { ok: true, data: (body?.data !== undefined ? body.data : body) as T, status: res.status };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return { ok: false, error: TIMEOUT_ERROR_MESSAGE, message: TIMEOUT_ERROR_MESSAGE, status: 0 };
    }
    return { ok: false, error: NETWORK_ERROR_MESSAGE, message: NETWORK_ERROR_MESSAGE, status: 0 };
  }
}

/**
 * Generic API PATCH helper.
 */
export async function apiPatch<T>(path: string, bodyData: any, token?: string): Promise<ApiResponse<T>> {
  try {
    const res = await fetch(`${API_BASE_URL}${path}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...authHeader(token) },
      body: JSON.stringify(bodyData),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      const errInfo = resolveHttpErrorMessage(res, body);
      return {
        ok: false,
        error: errInfo.message,
        message: errInfo.message,
        status: res.status,
        details: body,
        fieldErrors: errInfo.fieldErrors,
        referenceId: errInfo.referenceId,
      };
    }
    return { ok: true, data: (body?.data !== undefined ? body.data : body) as T, status: res.status };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return { ok: false, error: TIMEOUT_ERROR_MESSAGE, message: TIMEOUT_ERROR_MESSAGE, status: 0 };
    }
    return { ok: false, error: NETWORK_ERROR_MESSAGE, message: NETWORK_ERROR_MESSAGE, status: 0 };
  }
}

/**
 * Generic API DELETE helper.
 */
export async function apiDelete<T = any>(path: string, token?: string): Promise<ApiResponse<T>> {
  try {
    const res = await fetch(`${API_BASE_URL}${path}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', ...authHeader(token) },
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      const errInfo = resolveHttpErrorMessage(res, body);
      return {
        ok: false,
        error: errInfo.message,
        message: errInfo.message,
        status: res.status,
        details: body,
        fieldErrors: errInfo.fieldErrors,
        referenceId: errInfo.referenceId,
      };
    }
    return { ok: true, data: (body?.data !== undefined ? body.data : body) as T, status: res.status };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return { ok: false, error: TIMEOUT_ERROR_MESSAGE, message: TIMEOUT_ERROR_MESSAGE, status: 0 };
    }
    return { ok: false, error: NETWORK_ERROR_MESSAGE, message: NETWORK_ERROR_MESSAGE, status: 0 };
  }
}

export * from './requestLanes';
