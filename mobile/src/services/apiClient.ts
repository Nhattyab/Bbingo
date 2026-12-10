import { buildApiUrl } from './config';

let authToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setApiAuthToken(token: string | null): void {
  authToken = token && token.trim().length > 0 ? token.trim() : null;
}

export function getApiAuthToken(): string | null {
  return authToken;
}

export function setApiUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export function isTransientNetworkError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof TypeError) return true;
  if (err instanceof Error) {
    if (err.name === 'AbortError' || err.name === 'TimeoutError') return true;
    return /failed to fetch|networkerror|load failed|network request failed|timed out|aborted/i.test(
      err.message
    );
  }
  return false;
}

export async function fetchWithRetry(
  pathOrUrl: string,
  init: RequestInit = {},
  maxRetries = 2,
  timeoutMs = 15000
): Promise<Response> {
  const targetUrl = buildApiUrl(pathOrUrl);
  const method = (init.method || 'GET').toUpperCase();
  const canRetry = method === 'GET' || method === 'HEAD';
  const attempts = canRetry ? maxRetries + 1 : 1;
  const retryDelaysMs = [400, 1000];

  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const controller = new AbortController();
    let timedOut = false;
    const externalSignal = init.signal;
    const onExternalAbort = () => controller.abort();

    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    const timeoutId =
      timeoutMs > 0 && !externalSignal?.aborted
        ? setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, timeoutMs)
        : null;

    try {
      return await fetch(targetUrl, { ...init, signal: controller.signal });
    } catch (err) {
      if (timedOut) {
        const timeoutErr = new Error(`Request timed out after ${timeoutMs}ms`);
        timeoutErr.name = 'TimeoutError';
        lastError = timeoutErr;
      } else {
        lastError = err;
      }
      if (externalSignal?.aborted && !timedOut) {
        throw lastError;
      }
      if (!canRetry || !isTransientNetworkError(lastError) || attempt === attempts - 1) {
        throw lastError;
      }
      await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt] ?? 1000));
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }
  throw lastError;
}

export async function authFetch(
  pathOrUrl: string,
  init: RequestInit = {},
  timeoutMs = 15000
): Promise<Response> {
  const incomingHeaders: Record<string, string> = {};
  if (init.headers) {
    if (init.headers instanceof Headers) {
      init.headers.forEach((value: string, key: string) => {
        incomingHeaders[key] = value;
      });
    } else if (Array.isArray(init.headers)) {
      for (const [key, value] of init.headers) {
        incomingHeaders[key] = value;
      }
    } else {
      Object.assign(incomingHeaders, init.headers);
    }
  }

  if (authToken && !incomingHeaders['Authorization']) {
    incomingHeaders['Authorization'] = `Bearer ${authToken}`;
  }
  if (!incomingHeaders['Accept']) {
    incomingHeaders['Accept'] = 'application/json';
  }

  const hadToken = Boolean(authToken);
  const res = await fetchWithRetry(
    pathOrUrl,
    {
      ...init,
      headers: incomingHeaders,
    },
    2,
    timeoutMs
  );

  const isAuthBypassPath =
    pathOrUrl.includes('/api/auth/login') ||
    pathOrUrl.includes('/api/auth/register') ||
    pathOrUrl.includes('/api/auth/password-reset') ||
    pathOrUrl.includes('/api/auth/change-password');

  if (res.status === 401 && hadToken && !isAuthBypassPath) {
    authToken = null;
    unauthorizedHandler?.();
  }

  return res;
}

export async function parseApiJson<T = Record<string, unknown>>(
  res: Response
): Promise<T | null> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export async function parseApiError(res: Response, fallback: string): Promise<string> {
  const data = await parseApiJson<{ error?: string; message?: string; reason?: string }>(res);
  if (data) {
    if (typeof data.error === 'string' && data.error.trim()) return data.error;
    if (typeof data.reason === 'string' && data.reason.trim()) return data.reason;
    if (typeof data.message === 'string' && data.message.trim()) return data.message;
  }
  return fallback;
}
