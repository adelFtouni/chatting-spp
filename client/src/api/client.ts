import {
  CSRF_COOKIE,
  CSRF_HEADER,
  type ApiErrorBody,
  type ErrorCode,
  type FieldError,
} from '@chat/shared';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode | 'NETWORK_ERROR',
    message: string,
    readonly details: FieldError[] = [],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Something went wrong. Please try again.';
}

function readCookie(name: string): string | undefined {
  return document.cookie
    .split('; ')
    .find((cookie) => cookie.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

async function send(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(`/api${path}`, init);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK_ERROR', 'Could not reach the server. Check your connection.');
  }
}

async function csrfToken(): Promise<string> {
  // Every API response sets the cookie when it is missing.
  if (!readCookie(CSRF_COOKIE)) await send('/health', {});
  return readCookie(CSRF_COOKIE) ?? '';
}

async function toApiError(res: Response): Promise<ApiError> {
  try {
    const { error } = (await res.json()) as ApiErrorBody;
    return new ApiError(res.status, error.code, error.message, error.details);
  } catch {
    // Not our JSON, for example an error page from a proxy while the server restarts.
    const message = 'The server is not responding. Please try again.';
    return new ApiError(res.status, 'SERVICE_UNAVAILABLE', message);
  }
}

let onSessionLost: () => void = () => undefined;
export function setSessionLostHandler(handler: () => void): void {
  onSessionLost = handler;
}

let refreshing: Promise<boolean> | undefined;

/**
 * Renews the session. Returns false if it has ended. A refresh token works only once, so requests
 * in this tab share one refresh, and a lock makes other tabs wait their turn.
 */
export function refreshSession(): Promise<boolean> {
  const run = async () => {
    const headers = { [CSRF_HEADER]: await csrfToken() };
    const res = await send('/auth/refresh', { method: 'POST', headers });
    if (res.ok) return true;
    if (res.status === 401) return false;
    throw await toApiError(res);
  };
  refreshing ??= ('locks' in navigator ? navigator.locks.request('refresh-session', run) : run())
    .then((renewed) => {
      if (!renewed) onSessionLost();
      return renewed;
    })
    .finally(() => {
      refreshing = undefined;
    });
  return refreshing;
}

interface Options {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Sent as JSON, unless it is already form data. */
  body?: object;
  signal?: AbortSignal;
}

/** Calls the API. When the access token has expired, refreshes it and tries once more. */
export async function api<T = void>(path: string, options: Options = {}): Promise<T> {
  const { method = 'GET', body, signal } = options;

  const attempt = async () => {
    const headers: Record<string, string> = {};
    if (method !== 'GET') headers[CSRF_HEADER] = await csrfToken();
    if (body && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
    return send(path, {
      method,
      headers,
      body: body instanceof FormData ? body : body && JSON.stringify(body),
      signal,
    });
  };

  let res = await attempt();
  if (res.status === 401) {
    const error = await toApiError(res);
    // A wrong password is also a 401, but refreshing would not help.
    if (error.code !== 'UNAUTHORIZED' || !(await refreshSession())) throw error;
    res = await attempt();
  }
  if (!res.ok) throw await toApiError(res);
  return (res.status === 204 ? undefined : await res.json()) as T;
}
