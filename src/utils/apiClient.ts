let authToken: string | null = null;
let cookieSessionActive = false;
let unauthorizedHandler: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token && token.trim().length > 0 ? token.trim() : null;
  if (authToken) {
    cookieSessionActive = true;
  }
}

export function getAuthToken(): string | null {
  return authToken;
}

export function setCookieSessionActive(active: boolean): void {
  cookieSessionActive = active;
}

export function hasActiveSession(): boolean {
  return Boolean(authToken) || cookieSessionActive;
}

export function clearAuthSession(): void {
  authToken = null;
  cookieSessionActive = false;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export function getAuthHeaders(extraHeaders?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    ...(extraHeaders || {}),
  };
  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }
  return headers;
}

export function isTransientNetworkError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof TypeError) return true;
  if (err instanceof Error) {
    if (err.name === 'AbortError' || err.name === 'TimeoutError') return true;
    return /failed to fetch|networkerror|load failed|network request failed|timed out|aborted/i.test(err.message);
  }
  return false;
}

export async function fetchWithRetry(
  input: RequestInfo | URL,
  init: RequestInit = {},
  maxRetries = 3,
  timeoutMs = 15000
): Promise<Response> {
  const method = (init.method || 'GET').toUpperCase();
  const canRetry = method === 'GET' || method === 'HEAD';
  const attempts = canRetry ? maxRetries + 1 : 1;
  const retryDelaysMs = [400, 900, 1600];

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
      return await fetch(input, { ...init, signal: controller.signal });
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
      const delay = retryDelaysMs[attempt] ?? 1500;
      await new Promise((resolve) => setTimeout(resolve, delay));
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }
  throw lastError;
}

export async function authFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const incomingHeaders: Record<string, string> = {};
  if (init.headers) {
    if (init.headers instanceof Headers) {
      init.headers.forEach((value, key) => {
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

  const hadSession = hasActiveSession();
  const res = await fetchWithRetry(input, {
    ...init,
    credentials: init.credentials ?? 'include',
    headers: getAuthHeaders(incomingHeaders),
  });

  const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  const isAuthBypassPath =
    urlStr.includes('/api/auth/login') ||
    urlStr.includes('/api/auth/register') ||
    urlStr.includes('/api/auth/password-reset') ||
    urlStr.includes('/api/auth/change-password');

  if (res.status === 401 && hadSession && !isAuthBypassPath) {
    authToken = null;
    cookieSessionActive = false;
    unauthorizedHandler?.();
  }

  return res;
}

export async function parseApiError(res: Response, fallback: string): Promise<string> {
  try {
    const data = await res.json();
    if (data && typeof data.error === 'string' && data.error.trim().length > 0) {
      return data.error;
    }
  } catch {
    // Ignore parse error
  }
  return fallback;
}
