import { FermentationTimer, PendingLeafScan } from "../types";

const DB_NAME = "chilli_nursery_offline_db";
const DB_VERSION = 1;

const STORES = {
  CACHE: "api_cache",
  QUEUE: "sync_queue",
  SCANS: "pending_scans",
  TIMERS: "fermentation_timers",
} as const;

export interface QueuedMutation {
  id: string;
  kind: "task_update" | "new_task" | "new_trap" | "new_harvest";
  payload: Record<string, unknown>;
  createdAt: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.CACHE)) {
        db.createObjectStore(STORES.CACHE, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(STORES.QUEUE)) {
        db.createObjectStore(STORES.QUEUE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORES.SCANS)) {
        db.createObjectStore(STORES.SCANS, { keyPath: "client_id" });
      }
      if (!db.objectStoreNames.contains(STORES.TIMERS)) {
        db.createObjectStore(STORES.TIMERS, { keyPath: "slug" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function cacheSet<T>(key: string, data: T): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.CACHE, "readwrite");
    tx.objectStore(STORES.CACHE).put({ key, data, updatedAt: Date.now() });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.CACHE, "readonly");
    const req = tx.objectStore(STORES.CACHE).get(key);
    req.onsuccess = () => resolve(req.result ? (req.result.data as T) : null);
    req.onerror = () => reject(req.error);
  });
}

export async function enqueueMutation(item: Omit<QueuedMutation, "id" | "createdAt">): Promise<void> {
  const db = await openDb();
  const entry: QueuedMutation = {
    ...item,
    id: `${item.kind}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: Date.now(),
  };
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.QUEUE, "readwrite");
    tx.objectStore(STORES.QUEUE).put(entry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getQueuedMutations(): Promise<QueuedMutation[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.QUEUE, "readonly");
    const req = tx.objectStore(STORES.QUEUE).getAll();
    req.onsuccess = () => resolve((req.result as QueuedMutation[]) || []);
    req.onerror = () => reject(req.error);
  });
}

export async function clearQueuedMutations(ids: string[]): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.QUEUE, "readwrite");
    const store = tx.objectStore(STORES.QUEUE);
    ids.forEach((id) => store.delete(id));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function savePendingLeafScan(scan: PendingLeafScan): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.SCANS, "readwrite");
    tx.objectStore(STORES.SCANS).put(scan);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getPendingLeafScans(): Promise<PendingLeafScan[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.SCANS, "readonly");
    const req = tx.objectStore(STORES.SCANS).getAll();
    req.onsuccess = () => resolve((req.result as PendingLeafScan[]) || []);
    req.onerror = () => reject(req.error);
  });
}

export async function removePendingLeafScan(clientId: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.SCANS, "readwrite");
    tx.objectStore(STORES.SCANS).delete(clientId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveFermentationTimer(timer: FermentationTimer): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.TIMERS, "readwrite");
    tx.objectStore(STORES.TIMERS).put(timer);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getFermentationTimers(): Promise<FermentationTimer[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.TIMERS, "readonly");
    const req = tx.objectStore(STORES.TIMERS).getAll();
    req.onsuccess = () => resolve((req.result as FermentationTimer[]) || []);
    tx.onerror = () => reject(req.error);
  });
}

export async function deleteFermentationTimer(slug: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.TIMERS, "readwrite");
    tx.objectStore(STORES.TIMERS).delete(slug);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
