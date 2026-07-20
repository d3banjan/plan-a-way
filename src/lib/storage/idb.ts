type StoreName = 'cases' | 'traces';

const DATABASE_NAME = 'plan-a-way';
const DATABASE_VERSION = 1;

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains('cases')) {
        database.createObjectStore('cases', { keyPath: 'id' });
      }
      if (!database.objectStoreNames.contains('traces')) {
        database.createObjectStore('traces', { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transaction<T>(
  store: StoreName,
  mode: IDBTransactionMode,
  run: (objectStore: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T | undefined> {
  return openDatabase().then(
    (database) =>
      new Promise<T | undefined>((resolve, reject) => {
        let output: T | undefined;
        let settled = false;

        const settle = (finish: () => void): void => {
          if (settled) return;
          settled = true;
          try {
            database.close();
          } finally {
            finish();
          }
        };

        try {
          const activeTransaction = database.transaction(store, mode);
          activeTransaction.oncomplete = () => {
            settle(() => resolve(output));
          };
          activeTransaction.onerror = () => {
            settle(() => reject(
              activeTransaction.error
              ?? new DOMException('IndexedDB transaction failed', 'UnknownError'),
            ));
          };
          activeTransaction.onabort = () => {
            settle(() => reject(
              activeTransaction.error
              ?? new DOMException('IndexedDB transaction aborted', 'AbortError'),
            ));
          };

          const objectStore = activeTransaction.objectStore(store);
          const request = run(objectStore);

          if (request) {
            request.onsuccess = () => {
              output = request.result;
            };
          }
        } catch (error) {
          settle(() => reject(error));
        }
      }),
  );
}

export async function idbPut(
  store: StoreName,
  value: { id: string } & Record<string, unknown>,
): Promise<void> {
  await transaction(store, 'readwrite', (objectStore) => objectStore.put(value));
}

export async function idbPutMany(
  store: StoreName,
  values: Array<{ id: string } & Record<string, unknown>>,
): Promise<void> {
  await transaction(store, 'readwrite', (objectStore) => {
    for (const value of values) objectStore.put(value);
  });
}

export async function idbGetAll<T>(store: StoreName): Promise<T[]> {
  return (await transaction<T[]>(store, 'readonly', (objectStore) => objectStore.getAll() as IDBRequest<T[]>)) ?? [];
}

export async function idbDelete(store: StoreName, id: string): Promise<void> {
  await transaction(store, 'readwrite', (objectStore) => objectStore.delete(id));
}

export async function idbClear(store: StoreName): Promise<void> {
  await transaction(store, 'readwrite', (objectStore) => objectStore.clear());
}
