// Client-side offline storage (IndexedDB): caches the signed-in user, the
// last synced Book and Changes per account, and the FIFO queue of offline
// mutations waiting to sync.
import { ApiError, type BookChange, type Me } from './api';
import type { Book, Changes } from './gen/rentals';

export type TempKind = 'property' | 'unit' | 'month' | 'payment' | 'overdue' | 'money';

export interface QueuedChange {
  id?: number;
  /** Sent as Idempotency-Key so retries never apply the same change twice. */
  key: string;
  accountId: number | null;
  change: BookChange;
  label: string;
  temp?: { kind: TempKind; id: number };
  createdAt: number;
  status: 'pending' | 'failed';
  error?: string;
}

export interface CachedBook {
  book: Book;
  savedAt: number;
}

const DB_NAME = 'rentals-offline';
const DB_VERSION = 1;
const KV = 'kv';
const QUEUE = 'queue';

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(KV)) db.createObjectStore(KV);
          if (!db.objectStoreNames.contains(QUEUE)) db.createObjectStore(QUEUE, { keyPath: 'id', autoIncrement: true });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return dbPromise;
}

function tx<T>(store: string, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  return openDB().then((db) => {
    if (!db) return undefined;
    return new Promise((resolve) => {
      try {
        const t = db.transaction(store, mode);
        const req = run(t.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(undefined);
      } catch {
        resolve(undefined);
      }
    });
  });
}

const acct = (accountId: number | null) => (accountId === null ? 'self' : String(accountId));

export function newKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** True when a failure looks like no signal rather than a server refusal. */
export function isNetworkError(err: unknown): boolean {
  return !(err instanceof ApiError);
}

export function saveSession(me: Me) {
  return tx(KV, 'readwrite', (s) => s.put(me, 'session'));
}

export async function loadSession(): Promise<Me | null> {
  return (await tx<Me>(KV, 'readonly', (s) => s.get('session'))) ?? null;
}

export function saveBook(accountId: number | null, book: Book) {
  const entry: CachedBook = { book, savedAt: Date.now() };
  return tx(KV, 'readwrite', (s) => s.put(entry, `book:${acct(accountId)}`));
}

export async function loadBook(accountId: number | null): Promise<CachedBook | null> {
  const cached = (await tx<CachedBook>(KV, 'readonly', (s) => s.get(`book:${acct(accountId)}`))) ?? null;
  // One saved before the app kept income and expenses has none.
  return cached && { ...cached, book: { ...cached.book, money: cached.book.money ?? [] } };
}

export function saveChanges(accountId: number | null, changes: Changes) {
  return tx(KV, 'readwrite', (s) => s.put(changes, `changes:${acct(accountId)}`));
}

export async function loadChanges(accountId: number | null): Promise<Changes | null> {
  return (await tx<Changes>(KV, 'readonly', (s) => s.get(`changes:${acct(accountId)}`))) ?? null;
}

export async function enqueueChange(item: Omit<QueuedChange, 'id'>): Promise<QueuedChange> {
  const id = await tx<IDBValidKey>(QUEUE, 'readwrite', (s) => s.add(item));
  return { ...item, id: typeof id === 'number' ? id : undefined };
}

export async function listQueue(accountId: number | null): Promise<QueuedChange[]> {
  const all = (await tx<QueuedChange[]>(QUEUE, 'readonly', (s) => s.getAll())) ?? [];
  return all.filter((x) => x.accountId === accountId).sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
}

export async function listAllQueue(): Promise<QueuedChange[]> {
  return ((await tx<QueuedChange[]>(QUEUE, 'readonly', (s) => s.getAll())) ?? []).sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
}

export function updateQueueItem(item: QueuedChange) {
  return tx(QUEUE, 'readwrite', (s) => s.put(item));
}

export function removeQueueItem(id: number) {
  return tx(QUEUE, 'readwrite', (s) => s.delete(id));
}

/** Rewrites a negative temporary ID to the real server ID in remaining queued changes. */
export async function rewriteQueueId(accountId: number | null, kind: TempKind, fromId: number, toId: number) {
  const items = await listQueue(accountId);
  for (const item of items) {
    const next = replaceIdInChange(item.change, kind, fromId, toId);
    if (next !== item.change) {
      await updateQueueItem({ ...item, change: next });
    }
  }
}

export function replaceIdInChange(change: BookChange, kind: TempKind, fromId: number, toId: number): BookChange {
  const [method, path, input] = change;
  const segments: Record<TempKind, string> = {
    property: 'properties',
    unit: 'units',
    month: 'months',
    payment: 'payments',
    overdue: 'overdue',
    money: 'money',
  };
  const seg = segments[kind];
  const re = new RegExp(`^/${seg}/${fromId}(/|$)`);
  const newPath = path.replace(re, `/${seg}/${toId}$1`);

  let newInput = input;
  if (input && typeof input === 'object') {
    const raw = JSON.stringify(input);
    const rewritten = rewriteObjectIds(input as Record<string, unknown>, kind, fromId, toId);
    if (JSON.stringify(rewritten) !== raw) newInput = rewritten;
  }
  if (newPath === path && newInput === input) return change;
  return newInput === undefined ? [method, newPath] : [method, newPath, newInput];
}

function rewriteObjectIds(obj: Record<string, unknown>, kind: TempKind, fromId: number, toId: number): Record<string, unknown> {
  const fieldByKind: Record<TempKind, string[]> = {
    property: ['property_id'],
    unit: ['unit_id'],
    month: ['month_id'],
    payment: ['payment_id'],
    overdue: ['overdue_id'],
    money: [],
  };
  const fields = fieldByKind[kind];
  const out: Record<string, unknown> = { ...obj };
  for (const f of fields) {
    if (out[f] === fromId) out[f] = toId;
  }
  if (Array.isArray(out.parts)) {
    out.parts = out.parts.map((p) => (p && typeof p === 'object' ? rewriteObjectIds(p as Record<string, unknown>, kind, fromId, toId) : p));
  }
  return out;
}

/** Wipes cached session, books, changes, and queue (e.g. on sign-out). */
export async function clearOfflineData(keepQueue = false) {
  await tx(KV, 'readwrite', (s) => s.clear());
  if (!keepQueue) await tx(QUEUE, 'readwrite', (s) => s.clear());
}
