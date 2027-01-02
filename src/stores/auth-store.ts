import { create } from 'zustand';
import type { AppRole } from '@/shared/types';

export type PrincipalKind = 'admin' | 'user';

const LEGACY_AUTH_STORAGE_KEY = 'clox-admin-auth';
const AUTH_CHANNEL_NAME = 'clox-auth-channel';

type AuthSessionFields = {
  /** Strictly memory-only JWT (QA-SEC-04 — never persisted to localStorage). */
  accessToken: string | null;
  /** Empty for cookie-backed web sessions (refreshToken lives in HttpOnly cookie). */
  refreshToken: string | null;
  sessionId: string | null;
  email: string | null;
  principalId: string | null;
  displayName: string | null;
  role: AppRole | null;
  kind: PrincipalKind | null;
};

type AuthBroadcastMessage =
  | { type: 'SESSION_UPDATED'; session: AuthSessionFields }
  | { type: 'SIGNED_OUT' };

function postAuthBroadcast(msg: AuthBroadcastMessage) {
  if (typeof BroadcastChannel === 'undefined') return;
  try {
    const ch = new BroadcastChannel(AUTH_CHANNEL_NAME);
    ch.postMessage(msg);
    ch.close();
  } catch {
    // ignore unsupported environments
  }
}

/** Purge any legacy localStorage JWT entry left behind from pre-cookie builds (QA-SEC-04). */
export function purgeLegacyLocalStorageTokens() {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(LEGACY_AUTH_STORAGE_KEY);
  } catch {
    // ignore storage access errors
  }
}

type AuthState = AuthSessionFields & {
  /** False until initial HttpOnly-cookie session rehydration completes. */
  hasHydrated: boolean;
  setHasHydrated: (value: boolean) => void;
  setSession: (
    session: {
      accessToken: string;
      refreshToken?: string | null;
      sessionId?: string | null;
      email: string;
      principalId: string;
      displayName?: string | null;
      role: AppRole;
      kind: PrincipalKind;
    },
    options?: { broadcast?: boolean },
  ) => void;
  clearSession: (options?: { broadcast?: boolean }) => void;
};

export const useAuthStore = create<AuthState>()((set) => ({
  accessToken: null,
  refreshToken: null,
  sessionId: null,
  email: null,
  principalId: null,
  displayName: null,
  role: null,
  kind: null,
  hasHydrated: false,
  setHasHydrated: (value) => set({ hasHydrated: value }),
  setSession: (
    {
      accessToken,
      refreshToken = null,
      sessionId = null,
      email,
      principalId,
      displayName = null,
      role,
      kind,
    },
    options,
  ) => {
    purgeLegacyLocalStorageTokens();
    const next: AuthSessionFields = {
      accessToken,
      refreshToken: refreshToken || null,
      sessionId,
      email,
      principalId,
      displayName,
      role,
      kind,
    };
    set({ ...next, hasHydrated: true });
    if (options?.broadcast !== false) {
      postAuthBroadcast({ type: 'SESSION_UPDATED', session: next });
    }
  },
  clearSession: (options) => {
    purgeLegacyLocalStorageTokens();
    set({
      accessToken: null,
      refreshToken: null,
      sessionId: null,
      email: null,
      principalId: null,
      displayName: null,
      role: null,
      kind: null,
    });
    if (options?.broadcast !== false) {
      postAuthBroadcast({ type: 'SIGNED_OUT' });
    }
  },
}));

/**
 * Legacy compatibility shim — always returns null because JWTs are never stored
 * in localStorage (QA-SEC-04). Refresh tokens live exclusively in HttpOnly cookies.
 */
export function readPersistedAuthSession(): AuthSessionFields | null {
  return null;
}

/**
 * Keep in-memory session aligned across same-origin tabs via BroadcastChannel
 * (zero localStorage token persistence — QA-SEC-04).
 */
export function bindAuthStoreCrossTabSync(options?: { onRemoteSignOut?: () => void }) {
  purgeLegacyLocalStorageTokens();
  if (typeof BroadcastChannel === 'undefined') return () => undefined;

  let ch: BroadcastChannel | null = null;
  try {
    ch = new BroadcastChannel(AUTH_CHANNEL_NAME);
    ch.onmessage = (event: MessageEvent<AuthBroadcastMessage>) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'SIGNED_OUT') {
        if (useAuthStore.getState().accessToken) {
          options?.onRemoteSignOut?.();
        }
        useAuthStore.getState().clearSession({ broadcast: false });
        return;
      }
      if (msg.type === 'SESSION_UPDATED' && msg.session?.accessToken && msg.session.role && msg.session.kind) {
        const cur = useAuthStore.getState();
        if (
          cur.accessToken === msg.session.accessToken &&
          cur.sessionId === msg.session.sessionId
        ) {
          return;
        }
        useAuthStore.getState().setSession(
          {
            accessToken: msg.session.accessToken,
            refreshToken: null,
            sessionId: msg.session.sessionId,
            email: msg.session.email ?? '',
            principalId: msg.session.principalId ?? '',
            displayName: msg.session.displayName,
            role: msg.session.role,
            kind: msg.session.kind,
          },
          { broadcast: false },
        );
      }
    };
  } catch {
    return () => undefined;
  }

  return () => {
    try {
      ch?.close();
    } catch {
      // ignore
    }
  };
}
