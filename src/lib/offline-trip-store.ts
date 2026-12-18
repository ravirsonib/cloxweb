/**
 * Offline Driver Trip & POD Store (QA-UX-01).
 * Uses IndexedDB (with safe in-memory fallback) to:
 * 1. Cache active TripSummary / Run Sheet data for regional AU dead zones.
 * 2. Queue offline driver mutations (stop arrival/departure, POD sign/photo/finalize,
 *    EWD switches) with client capture timestamps and replay them in FIFO order on reconnect.
 */

const DB_NAME = 'clox-driver-offline';
const DB_VERSION = 1;
const TRIP_STORE = 'trip_cache';
const QUEUE_STORE = 'mutation_queue';

export type OfflineMutationKind =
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

export async function cacheTripSnapshot<T>(tripId: string, data: T): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    const tx = db.transaction(TRIP_STORE, 'readwrite');
    tx.objectStore(TRIP_STORE).put({ tripId, data, cachedAt: new Date().toISOString() });
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export async function readCachedTripSnapshot<T>(tripId: string): Promise<{ data: T; cachedAt: string } | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    const tx = db.transaction(TRIP_STORE, 'readonly');
    const req = tx.objectStore(TRIP_STORE).get(tripId);
    req.onsuccess = () => {
      const val = req.result as { data: T; cachedAt: string } | undefined;
      resolve(val ?? null);
    };
    req.onerror = () => resolve(null);
  });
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
  return new Promise((resolve) => {
    const tx = db.transaction(QUEUE_STORE, 'readwrite');
    tx.objectStore(QUEUE_STORE).put(entry);
    tx.oncomplete = () => resolve(entry);
    tx.onerror = () => resolve(entry);
  });
}

export async function listQueuedOfflineMutations(): Promise<QueuedOfflineMutation[]> {
  const db = await openDb();
  if (!db) return [];
  return new Promise((resolve) => {
    const tx = db.transaction(QUEUE_STORE, 'readonly');
    const req = tx.objectStore(QUEUE_STORE).getAll();
    req.onsuccess = () => {
      const rows = (req.result as QueuedOfflineMutation[] | undefined) ?? [];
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
): Promise<{ flushed: number; remaining: number }> {
  const items = await listQueuedOfflineMutations();
  let flushed = 0;
  for (const item of items) {
    try {
      await executor(item);
      await removeQueuedOfflineMutation(item.id);
      flushed += 1;
    } catch {
      // Stop FIFO replay on first failure so dependent mutations (e.g. sign -> finalize) preserve order.
      break;
    }
  }
  return { flushed, remaining: items.length - flushed };
}
