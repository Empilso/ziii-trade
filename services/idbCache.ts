// Cache persistente multi-store usando IndexedDB
// Stores: candles (5min TTL), dna (24h TTL), signals (permanente), macro (10min TTL), leadlag (15min TTL)

const DB_NAME = 'ziii_cache';
const DB_VERSION = 3;

const STORES = {
    candles:  { name: 'candles',  ttl: 5  * 60 * 1000 },
    dna:      { name: 'dna',      ttl: 24 * 60 * 60 * 1000 },
    signals:  { name: 'signals',  ttl: Infinity },
    macro:    { name: 'macro',    ttl: 10 * 60 * 1000 },
    leadlag:  { name: 'leadlag',  ttl: 15 * 60 * 1000 },
} as const;

type StoreName = keyof typeof STORES;

let db: IDBDatabase | null = null;

const openDB = (): Promise<IDBDatabase> => {
    if (db) return Promise.resolve(db);
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
            const database = (e.target as IDBOpenDBRequest).result;
            for (const store of Object.values(STORES)) {
                if (!database.objectStoreNames.contains(store.name)) {
                    database.createObjectStore(store.name, { keyPath: 'key' });
                }
            }
        };
        req.onsuccess = () => { db = req.result; resolve(db); };
        req.onerror = () => reject(req.error);
    });
};

const get = async <T>(store: StoreName, key: string): Promise<T | null> => {
    try {
        const database = await openDB();
        const ttl = STORES[store].ttl;
        return new Promise((resolve) => {
            const tx = database.transaction(store, 'readonly');
            const req = tx.objectStore(store).get(key);
            req.onsuccess = () => {
                const record = req.result;
                if (!record) return resolve(null);
                if (ttl !== Infinity && Date.now() - record.timestamp > ttl) return resolve(null);
                resolve(record.data as T);
            };
            req.onerror = () => resolve(null);
        });
    } catch { return null; }
};

const set = async <T>(store: StoreName, key: string, data: T): Promise<void> => {
    try {
        const database = await openDB();
        return new Promise((resolve) => {
            const tx = database.transaction(store, 'readwrite');
            tx.objectStore(store).put({ key, data, timestamp: Date.now() });
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
        });
    } catch { /* silencioso */ }
};

const remove = async (store: StoreName, key: string): Promise<void> => {
    try {
        const database = await openDB();
        return new Promise((resolve) => {
            const tx = database.transaction(store, 'readwrite');
            tx.objectStore(store).delete(key);
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
        });
    } catch { /* silencioso */ }
};

const getAll = async <T>(store: StoreName): Promise<T[]> => {
    try {
        const database = await openDB();
        return new Promise((resolve) => {
            const tx = database.transaction(store, 'readonly');
            const req = tx.objectStore(store).getAll();
            req.onsuccess = () => resolve((req.result || []).map((r: any) => r.data as T));
            req.onerror = () => resolve([]);
        });
    } catch { return []; }
};

// Backwards-compatible exports (for existing binanceService.ts code)
export const idbGet = <T>(key: string) => get<T>('candles', key);
export const idbSet = <T>(key: string, data: T) => set('candles', key, data);

// Typed store accessors
export const idb = {
    candles:  { get: <T>(k: string) => get<T>('candles', k),  set: <T>(k: string, v: T) => set('candles', k, v) },
    dna:      { get: <T>(k: string) => get<T>('dna', k),      set: <T>(k: string, v: T) => set('dna', k, v), getAll: <T>() => getAll<T>('dna') },
    signals:  { get: <T>(k: string) => get<T>('signals', k),  set: <T>(k: string, v: T) => set('signals', k, v), getAll: <T>() => getAll<T>('signals'), remove: (k: string) => remove('signals', k) },
    macro:    { get: <T>(k: string) => get<T>('macro', k),    set: <T>(k: string, v: T) => set('macro', k, v) },
    leadlag:  { get: <T>(k: string) => get<T>('leadlag', k),  set: <T>(k: string, v: T) => set('leadlag', k, v) },
};
