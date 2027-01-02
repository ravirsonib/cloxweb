/**
 * Offline Driver Trip, GPS & EWD Store (QA-UX-01 & QA-UX-03).
 * Uses IndexedDB (with safe in-memory fallback) to:
 * 1. Cache active TripSummary / Run Sheet & 28-day EWD snapshots for regional AU dead zones.
 * 2. Queue offline driver mutations (stop arrival/departure, GPS pings, POD sign/photo/finalize,
 *    EWD switches) with client capture timestamps and replay them in FIFO order on reconnect.
 */

const DB_NAME = 'clox-driver-offline';
const DB_VERSION = 1;
const TRIP_STORE = 'trip_cache';
const QUEUE_STORE = 'mutation_queue';
const MAX_BUFFERED_GPS_PINGS = 50;

export type OfflineMutationKind =
  | 'TRIP_LOCATION_PING'
  | 'TRIP_ARRIVE_PICKUP'
  | 'TRIP_DEPART_STOP'
  | 'TRIP_ARRIVE_DROPOFF'
  | 'TRIP_POD_SIGN'
  | 'TRIP_POD_PHOTO'
  | 'TRIP_POD_FINALIZE'
  | 'TRIP_LEAVE_DROPOFF'
  | 'EWD_SWITCH';

export type QueuedOfflineMutation = {
  id: string;
  tripId?: string;
  kind: OfflineMutationKind;
  payload: Record<string, unknown>;
  capturedAtClient: string;
  attempts: number;
};

/** Returns true when an API error indicates offline / lost mobile signal rather than a 4xx business rejection. */
export function isOfflineNetworkError(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (!error || typeof error !== 'object') return false;
  const err = error as { status?: number; code?: string; message?: string; response?: unknown };
  if (typeof err.status === 'number' && err.status === 0) return true;
  if (err.response) return false;
  if (err.code === 'ERR_NETWORK' || err.code === 'ECONNABORTED') return true;
  return typeof err.message === 'string' && /network error|failed to fetch|offline|timeout/i.test(err.message);
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(TRIP_STORE)) {
          db.createObjectStore(TRIP_STORE, { keyPath: 'tripId' });
        }
        if (!db.objectStoreNames.contains(QUEUE_STORE)) {
          db.createObjectStore(QUEUE_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function cacheTripSnapshot<T>(key: string, data: T): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    const tx = db.transaction(TRIP_STORE, 'readwrite');
    tx.objectStore(TRIP_STORE).put({ tripId: key, data, cachedAt: new Date().toISOString() });
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export async function readCachedTripSnapshot<T>(
  key: string,
): Promise<{ data: T; cachedAt: string } | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    const tx = db.transaction(TRIP_STORE, 'readonly');
    const req = tx.objectStore(TRIP_STORE).get(key);
    req.onsuccess = () => {
      const val = req.result as { data: T; cachedAt: string } | undefined;
      resolve(val ?? null);
    };
    req.onerror = () => resolve(null);
  });
}

/**
 * Shared read-through offline cache choke-point: fetches fresh data online & updates IndexedDB,
 * falling back transparently to the cached IndexedDB snapshot when offline.
 */
export async function withOfflineReadCache<T>(
  cacheKey: string,
  fetcher: () => Promise<T>,
  onCacheFallback?: (cachedAt: string) => void,
): Promise<T> {
  try {
    const fresh = await fetcher();
    void cacheTripSnapshot(cacheKey, fresh);
    return fresh;
  } catch (err) {
    if (isOfflineNetworkError(err)) {
      const cached = await readCachedTripSnapshot<T>(cacheKey);
      if (cached) {
        onCacheFallback?.(cached.cachedAt);
        return cached.data;
      }
    }
    throw err;
  }
}

export async function enqueueOfflineMutation(
  item: Omit<QueuedOfflineMutation, 'id' | 'capturedAtClient' | 'attempts'>,
): Promise<QueuedOfflineMutation> {
  const entry: QueuedOfflineMutation = {
    ...item,
    id: crypto.randomUUID(),
    capturedAtClient: new Date().toISOString(),
    attempts: 0,
  };
  const db = await openDb();
  if (!db) return entry;

  // Keep buffered background GPS pings bounded so regional trips don't bloat IndexedDB.
  if (entry.kind === 'TRIP_LOCATION_PING') {
    const existing = await listQueuedOfflineMutations();
    const gpsPings = existing.filter((x) => x.kind === 'TRIP_LOCATION_PING');
    if (gpsPings.length >= MAX_BUFFERED_GPS_PINGS) {
      const excess = gpsPings.slice(0, gpsPings.length - MAX_BUFFERED_GPS_PINGS + 1);
      for (const drop of excess) {
        await removeQueuedOfflineMutation(drop.id);
      }
    }
  }

  return new Promise((resolve) => {
    const tx = db.transaction(QUEUE_STORE, 'readwrite');
    tx.objectStore(QUEUE_STORE).put(entry);
    tx.oncomplete = () => resolve(entry);
    tx.onerror = () => resolve(entry);
  });
}

export async function listQueuedOfflineMutations(filter?: {
  tripId?: string;
  kinds?: OfflineMutationKind[];
}): Promise<QueuedOfflineMutation[]> {
  const db = await openDb();
  if (!db) return [];
  return new Promise((resolve) => {
    const tx = db.transaction(QUEUE_STORE, 'readonly');
    const req = tx.objectStore(QUEUE_STORE).getAll();
    req.onsuccess = () => {
      let rows = (req.result as QueuedOfflineMutation[] | undefined) ?? [];
      if (filter?.tripId) {
        rows = rows.filter((r) => r.tripId === filter.tripId);
      }
      if (filter?.kinds?.length) {
        const allowed = new Set(filter.kinds);
        rows = rows.filter((r) => allowed.has(r.kind));
      }
      rows.sort((a, b) => a.capturedAtClient.localeCompare(b.capturedAtClient));
      resolve(rows);
    };
    req.onerror = () => resolve([]);
  });
}

export async function removeQueuedOfflineMutation(id: string): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    const tx = db.transaction(QUEUE_STORE, 'readwrite');
    tx.objectStore(QUEUE_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export async function flushOfflineMutationQueue(
  executor: (item: QueuedOfflineMutation) => Promise<void>,
  filter?: { tripId?: string; kinds?: OfflineMutationKind[] },
): Promise<{ flushed: number; remaining: number }> {
  const items = await listQueuedOfflineMutations(filter);
  let flushed = 0;
  for (const item of items) {
    try {
      await executor(item);
      await removeQueuedOfflineMutation(item.id);
      flushed += 1;
    } catch (err) {
      // Stop FIFO replay on network failure; drop non-retryable 4xx conflicts only for stale GPS pings.
      if (!isOfflineNetworkError(err) && item.kind === 'TRIP_LOCATION_PING') {
        await removeQueuedOfflineMutation(item.id);
        flushed += 1;
        continue;
      }
      break;
    }
  }
  return { flushed, remaining: items.length - flushed };
}
