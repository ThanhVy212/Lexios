"use client";

/**
 * Device-local storage for the offline MVP.
 *
 * Two IndexedDB stores live side by side:
 *  - `cache`     — the last successful response for a scope/key pair (words,
 *                  decks, progress, session…). Everything is namespaced by an
 *                  account id so one profile can never read another's data.
 *  - `mutations` — progress answers taken while offline, kept in order until
 *                  the API accepts them.
 *
 * Every helper is failure-tolerant: private windows and browsers without
 * IndexedDB simply get `null`/no-op answers, and the app keeps using the
 * network exactly as before.
 */

const DB_NAME = "lexio-offline";
const DB_VERSION = 1;
const CACHE_STORE = "cache";
const MUTATION_STORE = "mutations";

export const OFFLINE_GUEST = "guest";

export interface QueuedMutation {
  /** Auto-increment key assigned by IndexedDB. */
  id?: number;
  userId: string;
  mutationId: string;
  url: string;
  body: Record<string, unknown>;
  createdAt: number;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch {
      resolve(null);
      return;
    }

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(CACHE_STORE)) {
        db.createObjectStore(CACHE_STORE, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(MUTATION_STORE)) {
        const store = db.createObjectStore(MUTATION_STORE, {
          keyPath: "id",
          autoIncrement: true,
        });
        store.createIndex("userId", "userId", { unique: false });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      // A newer tab upgrading the schema must not leave this one writing to a
      // closed connection.
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });

  return dbPromise;
}

function scopedKey(userId: string, key: string) {
  return `${userId || OFFLINE_GUEST}::${key}`;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T | null> {
  return new Promise((resolve) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => resolve();
    transaction.onabort = () => resolve();
  });
}

/** Reads the last cached value, or `null` when nothing (or no IndexedDB) exists. */
export async function readCache<T>(userId: string, key: string): Promise<T | null> {
  const db = await openDb();
  if (!db) return null;
  try {
    const transaction = db.transaction(CACHE_STORE, "readonly");
    const request = transaction
      .objectStore(CACHE_STORE)
      .get(scopedKey(userId, key)) as IDBRequest<{ key: string; value: T } | undefined>;
    const record = await requestResult(request);
    return record ? record.value : null;
  } catch {
    return null;
  }
}

/** Stores a JSON-safe snapshot. Resolves even when the write cannot happen. */
export async function writeCache(userId: string, key: string, value: unknown): Promise<void> {
  const db = await openDb();
  if (!db) return;
  try {
    const transaction = db.transaction(CACHE_STORE, "readwrite");
    transaction.objectStore(CACHE_STORE).put({
      key: scopedKey(userId, key),
      value,
      updatedAt: Date.now(),
    });
    await transactionDone(transaction);
  } catch {
    // Storage is a bonus; a full quota must not break the request.
  }
}

/** Drops every cached response whose key starts with `prefix` for one account. */
export async function deleteCachePrefix(userId: string, prefix: string): Promise<void> {
  const db = await openDb();
  if (!db) return;
  const scope = `${userId || OFFLINE_GUEST}::${prefix}`;
  try {
    const transaction = db.transaction(CACHE_STORE, "readwrite");
    const store = transaction.objectStore(CACHE_STORE);
    const request = store.getAllKeys();
    request.onsuccess = () => {
      for (const key of request.result ?? []) {
        if (typeof key === "string" && key.startsWith(scope)) store.delete(key);
      }
    };
    await transactionDone(transaction);
  } catch {
    // A stale entry is only a fallback; the next response replaces it.
  }
}

/** Deletes a precise set of cached keys for one account. */
export async function deleteCacheKeys(userId: string, keys: string[]): Promise<void> {
  if (!keys.length) return;
  const db = await openDb();
  if (!db) return;
  const scope = userId || OFFLINE_GUEST;
  try {
    const transaction = db.transaction(CACHE_STORE, "readwrite");
    const store = transaction.objectStore(CACHE_STORE);
    for (const key of keys) store.delete(`${scope}::${key}`);
    await transactionDone(transaction);
  } catch {
    // Nothing to delete when storage is unavailable.
  }
}

/** Adds an answer to the sync queue. The same `mutationId` is replayed later. */
export async function queueMutation(
  userId: string,
  mutation: Omit<QueuedMutation, "id" | "userId" | "createdAt">
): Promise<void> {
  const db = await openDb();
  if (!db) return;
  try {
    const transaction = db.transaction(MUTATION_STORE, "readwrite");
    transaction.objectStore(MUTATION_STORE).add({
      ...mutation,
      userId: userId || OFFLINE_GUEST,
      createdAt: Date.now(),
    });
    await transactionDone(transaction);
  } catch {
    // Without storage the answer stays in React state for this tab only.
  }
}

/** Queued answers for one account, oldest first. */
export async function listMutations(userId: string): Promise<QueuedMutation[]> {
  const db = await openDb();
  if (!db) return [];
  try {
    const transaction = db.transaction(MUTATION_STORE, "readonly");
    const index = transaction.objectStore(MUTATION_STORE).index("userId");
    const request = index.getAll(userId || OFFLINE_GUEST) as IDBRequest<QueuedMutation[]>;
    const rows = (await requestResult(request)) ?? [];
    return rows.sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
  } catch {
    return [];
  }
}

export async function deleteMutation(id: number): Promise<void> {
  const db = await openDb();
  if (!db) return;
  try {
    const transaction = db.transaction(MUTATION_STORE, "readwrite");
    transaction.objectStore(MUTATION_STORE).delete(id);
    await transactionDone(transaction);
  } catch {
    // Keep the row; the next flush retries it.
  }
}

export async function pendingMutationCount(userId: string): Promise<number> {
  const db = await openDb();
  if (!db) return 0;
  try {
    const transaction = db.transaction(MUTATION_STORE, "readonly");
    const index = transaction.objectStore(MUTATION_STORE).index("userId");
    return (await requestResult(index.count(userId || OFFLINE_GUEST))) ?? 0;
  } catch {
    return 0;
  }
}

/** Drops every queued answer for one account, e.g. after a progress reset. */
export async function clearMutations(userId: string): Promise<void> {
  const db = await openDb();
  if (!db) return;
  const scope = userId || OFFLINE_GUEST;
  await new Promise<void>((resolve) => {
    try {
      const transaction = db.transaction(MUTATION_STORE, "readwrite");
      const store = transaction.objectStore(MUTATION_STORE);
      const request = store.index("userId").getAllKeys(scope);
      request.onsuccess = () => {
        for (const key of request.result ?? []) store.delete(key);
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => resolve();
      transaction.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

/** Wipes every cached response and queued answer for one account. */
export async function clearOfflineUser(userId: string): Promise<void> {
  const db = await openDb();
  if (!db) return;
  const scope = userId || OFFLINE_GUEST;
  const prefix = `${scope}::`;

  // Delete requests are issued inside `onsuccess`, while the transaction is
  // still active; awaiting between them would let it auto-commit.
  await new Promise<void>((resolve) => {
    try {
      const transaction = db.transaction(CACHE_STORE, "readwrite");
      const store = transaction.objectStore(CACHE_STORE);
      const request = store.getAllKeys();
      request.onsuccess = () => {
        for (const key of request.result ?? []) {
          if (typeof key === "string" && key.startsWith(prefix)) store.delete(key);
        }
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => resolve();
      transaction.onabort = () => resolve();
    } catch {
      resolve();
    }
  });

  await new Promise<void>((resolve) => {
    try {
      const transaction = db.transaction(MUTATION_STORE, "readwrite");
      const store = transaction.objectStore(MUTATION_STORE);
      const request = store.index("userId").getAllKeys(scope);
      request.onsuccess = () => {
        for (const key of request.result ?? []) store.delete(key);
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => resolve();
      transaction.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}
