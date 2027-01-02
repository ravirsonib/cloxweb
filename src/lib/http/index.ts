import type { AuthTokens } from '@/shared/types';
import { applyAuthTokensToStore, isIntentionalLogoutRedirect } from '@/lib/auth-session';
import { requestStepUpChallengeToken } from '@/lib/step-up-bridge';
import { purgeLegacyLocalStorageTokens, useAuthStore } from '@/stores/auth-store';
import { LOCALE_STORAGE_KEY } from '@/locales';
import {
  createHttpClient,
  isAxiosError,
  toApiError,
  type AxiosInstance,
} from '@/lib/http/client';
import type { InternalAxiosRequestConfig } from 'axios';

type RetryConfig = InternalAxiosRequestConfig & { _retry?: boolean; _stepUpRetried?: boolean };

let refreshPromise: Promise<string | null> | null = null;
let bootstrapPromise: Promise<void> | null = null;

function isRefreshNetworkFailure(error: unknown): boolean {
  if (!isAxiosError(error)) return false;
  if (error.response) return false;
  return (
    error.code === 'ECONNABORTED' ||
    error.code === 'ERR_NETWORK' ||
    /timeout|Network Error/i.test(error.message)
  );
}

/**
 * Exchange the HttpOnly `clox_refresh` cookie (sent automatically via withCredentials)
 * for a fresh in-memory access token (QA-SEC-04).
 */
async function refreshAccessToken(options?: { timeoutMs?: number }): Promise<string | null> {
  const { clearSession } = useAuthStore.getState();

  try {
    const bare = createHttpClient({ timeoutMs: options?.timeoutMs ?? 15_000 });
    const { data } = await bare.post<AuthTokens>('/auth/refresh', {});
    applyAuthTokensToStore(data);
    return data.accessToken;
  } catch (error) {
    // Transient network / timeout must not force logout (common on regional mobile).
    if (isRefreshNetworkFailure(error)) {
      return null;
    }

    if (useAuthStore.getState().hasHydrated) {
      clearSession({ broadcast: false });
    }
    return null;
  }
}

function queueRefresh(options?: { timeoutMs?: number }): Promise<string | null> {
  if (!refreshPromise) {
    const run = async (): Promise<string | null> => {
      // Coordinate rotating HttpOnly refresh cookie across open tabs via Web Locks API (QA-UX-04).
      if (typeof navigator !== 'undefined' && navigator.locks?.request) {
        return navigator.locks.request('clox-auth-refresh', async () => {
          const tokenBefore = useAuthStore.getState().accessToken;
          // If a sibling tab broadcast a fresh access token while we waited for the lock, reuse it.
          if (tokenBefore && options?.timeoutMs === undefined) {
            return refreshAccessToken(options);
          }
          return refreshAccessToken(options);
        });
      }
      return refreshAccessToken(options);
    };
    refreshPromise = run().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

/**
 * Silent boot-time session rehydration using the HttpOnly `clox_refresh` cookie.
 * Runs once on app startup so full page reloads restore memory-only tokens without localStorage.
 */
export function bootstrapAuthSession(): Promise<void> {
  if (useAuthStore.getState().hasHydrated) return Promise.resolve();
  if (!bootstrapPromise) {
    bootstrapPromise = (async () => {
      purgeLegacyLocalStorageTokens();
      if (useAuthStore.getState().accessToken) {
        useAuthStore.getState().setHasHydrated(true);
        return;
      }
      if (isIntentionalLogoutRedirect()) {
        useAuthStore.getState().setHasHydrated(true);
        return;
      }
      try {
        await queueRefresh({ timeoutMs: 4_000 });
      } finally {
        useAuthStore.getState().setHasHydrated(true);
      }
    })().finally(() => {
      bootstrapPromise = null;
    });
  }
  return bootstrapPromise;
}

export const http: AxiosInstance = createHttpClient();

http.interceptors.request.use((config) => {
  const { accessToken } = useAuthStore.getState();
  const locale =
    (typeof localStorage !== 'undefined' && localStorage.getItem(LOCALE_STORAGE_KEY)) ||
    import.meta.env.VITE_DEFAULT_LOCALE ||
    'en';

  config.headers.set('Accept-Language', locale);
  config.headers.set('X-Client-App', 'clox-admin');
  const reqId = crypto.randomUUID();
  config.headers.set('X-Request-Id', reqId);
  if (
    config.method?.toUpperCase() === 'POST' &&
    !config.headers.get('Idempotency-Key')
  ) {
    config.headers.set('Idempotency-Key', reqId);
  }

  if (accessToken) {
    config.headers.set('Authorization', `Bearer ${accessToken}`);
  }

  // Let browser set multipart boundary when FormData is used
  if (typeof FormData !== 'undefined' && config.data instanceof FormData) {
    config.headers.delete('Content-Type');
  }

  return config;
});

function problemCode(data: unknown): string | undefined {
  if (data && typeof data === 'object' && 'code' in data) {
    const code = (data as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

function problemReason(data: unknown): string | undefined {
  if (data && typeof data === 'object' && 'reason' in data) {
    const reason = (data as { reason?: unknown }).reason;
    return typeof reason === 'string' && reason.trim() ? reason.trim() : undefined;
  }
  return undefined;
}

function forceLogoutSuspended(apiError: ReturnType<typeof toApiError>) {
  const code = problemCode(apiError.data);
  if (
    apiError.status !== 403 ||
    (code !== 'ACCOUNT_SUSPENDED' && code !== 'ACCOUNT_DISABLED')
  ) {
    return false;
  }

  const { clearSession } = useAuthStore.getState();
  clearSession();

  if (typeof window === 'undefined') return true;
  const path = window.location.pathname;
  if (path === '/login' || path.startsWith('/login/')) return true;

  const params = new URLSearchParams();
  params.set('accountStatus', code === 'ACCOUNT_DISABLED' ? 'disabled' : 'suspended');
  const reason = problemReason(apiError.data) || apiError.detail;
  if (reason) params.set('reason', reason.slice(0, 500));
  window.location.assign(`/login?${params.toString()}`);
  return true;
}

http.interceptors.response.use(
  (response) => response,
  async (error) => {
    const apiError = toApiError(error);
    const original = error.config as RetryConfig | undefined;

    if (forceLogoutSuspended(apiError)) {
      return Promise.reject(apiError);
    }

    if (
      apiError.status === 403 &&
      problemCode(apiError.data) === 'STEP_UP_REQUIRED' &&
      original &&
      !original._stepUpRetried &&
      !String(original.url ?? '').includes('/auth/otp/step-up')
    ) {
      original._stepUpRetried = true;
      const stepUpToken = await requestStepUpChallengeToken();
      if (stepUpToken) {
        original.headers.set('X-Step-Up-Token', stepUpToken);
        return http.request(original);
      }
    }

    if (
      apiError.status === 401 &&
      original &&
      !original._retry &&
      !String(original.url ?? '').includes('/auth/otp') &&
      !String(original.url ?? '').includes('/auth/refresh') &&
      !String(original.url ?? '').includes('/auth/logout')
    ) {
      original._retry = true;
      const tokenBefore = useAuthStore.getState().accessToken;
      const nextToken = await queueRefresh();
      const resolvedToken =
        nextToken ||
        (useAuthStore.getState().accessToken !== tokenBefore
          ? useAuthStore.getState().accessToken
          : null);
      if (resolvedToken) {
        original.headers.set('Authorization', `Bearer ${resolvedToken}`);
        return http.request(original);
      }
    }

    return Promise.reject(apiError);
  },
);
