/**
 * Browser-only job draft persistence (24h TTL) — prevents losing work on page refresh.
 * - Guest compose (`/post-job`): stored under `clox.guestJobDraft.v1`, claimed after register + OTP.
 * - Signed-in sender create (`/jobs/new`): scoped by sender principal/email so multiple
 *   accounts on the same browser never see each other's in-progress form.
 * See docs/product/sender-draft-first-onboarding-implementation-plan.md §6.3.
 */
const GUEST_STORAGE_KEY = 'clox.guestJobDraft.v1';
const SENDER_STORAGE_PREFIX = 'clox.senderJobDraft.v1:';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export const GUEST_CLAIM_QUERY = 'claimGuestDraft';

type StoredJobDraft = {
  savedAt: number;
  email: string | null;
  step: string | null;
  values: Record<string, unknown> | null;
};

export type GuestJobDraft = {
  email: string | null;
  step: string | null;
  values: Record<string, unknown> | null;
};

function readKey(storageKey: string): StoredJobDraft | null {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredJobDraft> | null;
    if (!parsed || typeof parsed.savedAt !== 'number') return null;
    if (Date.now() - parsed.savedAt > MAX_AGE_MS) {
      window.localStorage.removeItem(storageKey);
      return null;
    }
    return {
      savedAt: parsed.savedAt,
      email: typeof parsed.email === 'string' ? parsed.email : null,
      step: typeof parsed.step === 'string' ? parsed.step : null,
      values:
        parsed.values && typeof parsed.values === 'object'
          ? (parsed.values as Record<string, unknown>)
          : null,
    };
  } catch {
    return null;
  }
}

function writeKey(storageKey: string, patch: Partial<GuestJobDraft>): void {
  const current = readKey(storageKey);
  const next: StoredJobDraft = {
    savedAt: Date.now(),
    email: patch.email !== undefined ? patch.email : (current?.email ?? null),
    step: patch.step !== undefined ? patch.step : (current?.step ?? null),
    values: patch.values !== undefined ? patch.values : (current?.values ?? null),
  };
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    // storage full / blocked — compose still works, draft just is not kept
  }
}

function removeKey(storageKey: string): void {
  try {
    window.localStorage.removeItem(storageKey);
  } catch {
    // ignore
  }
}

function senderKey(scopeKey: string): string {
  return `${SENDER_STORAGE_PREFIX}${scopeKey.trim().toLowerCase()}`;
}

export function loadGuestJobDraft(): GuestJobDraft | null {
  const stored = readKey(GUEST_STORAGE_KEY);
  return stored ? { email: stored.email, step: stored.step, values: stored.values } : null;
}

export function saveGuestJobDraft(patch: Partial<GuestJobDraft>): void {
  writeKey(GUEST_STORAGE_KEY, patch);
}

export function clearGuestJobDraft(): void {
  removeKey(GUEST_STORAGE_KEY);
}

export function loadSenderJobDraft(scopeKey: string): GuestJobDraft | null {
  if (!scopeKey.trim()) return null;
  const stored = readKey(senderKey(scopeKey));
  return stored ? { email: stored.email, step: stored.step, values: stored.values } : null;
}

export function saveSenderJobDraft(scopeKey: string, patch: Partial<GuestJobDraft>): void {
  if (!scopeKey.trim()) return;
  writeKey(senderKey(scopeKey), patch);
}

export function clearSenderJobDraft(scopeKey: string): void {
  if (!scopeKey.trim()) return;
  removeKey(senderKey(scopeKey));
}
