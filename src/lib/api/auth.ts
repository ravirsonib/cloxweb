import type { AuthTokens, OtpRequestInput, OtpVerifyInput } from '@/shared/types';
import { createHttpClient, toApiError } from '@/lib/http/client';
import { http } from '@/lib/http';
import type { IdentityMe } from '@/lib/api/identity.types';
import { disableWebPush } from '@/lib/web-push';

export type { IdentityMe } from '@/lib/api/identity.types';

export { applyAuthTokensToStore } from '@/lib/auth-session';

const publicHttp = createHttpClient();
publicHttp.interceptors.response.use(
  (response) => response,
  (error) => Promise.reject(toApiError(error)),
);

export function requestOtp(payload: OtpRequestInput, options?: { signal?: AbortSignal }) {
  return publicHttp
    .post<{ ok: boolean; message: string; debugCode?: string }>(
      '/auth/otp/request',
      payload,
      {
        signal: options?.signal,
        timeout: 60_000,
      },
    )
    .then((res) => res.data);
}

export function verifyOtp(payload: OtpVerifyInput, options?: { signal?: AbortSignal }) {
  return publicHttp
    .post<AuthTokens>('/auth/otp/verify', payload, {
      signal: options?.signal,
    })
    .then((res) => res.data);
}

export function refreshSession(refreshToken: string, options?: { signal?: AbortSignal }) {
  return publicHttp
    .post<AuthTokens>('/auth/refresh', { refreshToken }, { signal: options?.signal })
    .then((res) => res.data);
}

export async function logout(payload?: { refreshToken?: string; allDevices?: boolean }) {
  // Best-effort unregister browser push token before revoking session.
  await disableWebPush().catch(() => {});
  // Default: this device only. allDevices:true would revoke every session and
  // looks like a random logout on phone/tablet when desktop signs out.
  return http
    .post<{ ok: boolean }>('/auth/logout', payload ?? { allDevices: false })
    .then((r) => r.data);
}

export function listSessions() {
  return http
    .get<{
      data: Array<{
        id: string;
        deviceLabel: string | null;
        userAgent: string | null;
        createdAt: string;
        lastUsedAt: string;
        expiresAt: string;
        isCurrent: boolean;
      }>;
    }>('/auth/sessions')
    .then((r) => r.data);
}

export function revokeSession(id: string) {
  return http.delete<{ ok: boolean }>(`/auth/sessions/${id}`).then((r) => r.data);
}

export function getIdentityMe() {
  return http.get<IdentityMe>('/identity/me').then((r) => r.data);
}

export function updateIdentityLocale(locale: 'en' | 'hi' | 'pa') {
  return http
    .patch<{ locale: 'en' | 'hi' | 'pa' }>('/identity/me/locale', { locale })
    .then((r) => r.data);
}

export function requestStepUpOtp() {
  return http
    .post<{ ok: boolean; message: string; debugCode?: string }>('/auth/otp/step-up/request', {})
    .then((r) => r.data);
}

export function verifyStepUpOtp(code: string) {
  return http
    .post<{ stepUpToken: string; expiresIn: string }>('/auth/otp/step-up/verify', { code })
    .then((r) => r.data);
}
