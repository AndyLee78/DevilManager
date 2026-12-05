/**
 * 세이브 저장소(2단계 T20). 기술 설계서 8절, 10.1절.
 * 웹은 IndexedDB를 쓴다. 쓸 수 없으면(사생활 보호 모드 등) 메모리 저장소로 떨어지고,
 * 화면이 「세이브가 안 된다」는 경고를 띄운 채 게임은 계속된다.
 */

export interface SaveMeta {
  slot: string;
  /** 저장한 때(밀리초 epoch). 게임 계산에는 쓰지 않고 목록 표시에만 쓴다. */
  savedAt: number;
  bytes: number;
}

export interface SaveStorage {
  list(): Promise<SaveMeta[]>;
  read(slot: string): Promise<string | null>;
  write(slot: string, data: string): Promise<void>;
  remove(slot: string): Promise<void>;
}

interface Record_ {
  slot: string;
  savedAt: number;
  data: string;
}

const DB_NAME = "devil-manager";
const DB_VERSION = 1;
const STORE = "saves";

function metaOf(r: Record_): SaveMeta {
  return { slot: r.slot, savedAt: r.savedAt, bytes: r.data.length };
}

function bySlot(a: SaveMeta, b: SaveMeta): number {
  return a.slot < b.slot ? -1 : a.slot > b.slot ? 1 : 0;
}

/** 메모리 저장소. IndexedDB를 쓸 수 없을 때와 테스트에 쓴다. 탭을 닫으면 사라진다. */
export function createMemoryStorage(now: () => number = Date.now): SaveStorage {
  const rows = new Map<string, Record_>();
  return {
    list: () => Promise.resolve([...rows.values()].map(metaOf).sort(bySlot)),
    read: (slot) => Promise.resolve(rows.get(slot)?.data ?? null),
    write: (slot, data) => {
      rows.set(slot, { slot, savedAt: now(), data });
      return Promise.resolve();
    },
    remove: (slot) => {
      rows.delete(slot);
      return Promise.resolve();
    },
  };
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => {
      resolve(req.result);
    };
    req.onerror = () => {
      reject(req.error ?? new Error("indexedDB request failed"));
    };
  });
}

function openDb(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = factory.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE, { keyPath: "slot" });
      }
    };
    req.onsuccess = () => {
      resolve(req.result);
    };
    req.onerror = () => {
      reject(req.error ?? new Error("indexedDB open failed"));
    };
    req.onblocked = () => {
      reject(new Error("indexedDB open blocked"));
    };
  });
}

async function withStore<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const tx = db.transaction(STORE, mode);
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => {
      resolve();
    };
    tx.onerror = () => {
      reject(tx.error ?? new Error("indexedDB transaction failed"));
    };
    tx.onabort = () => {
      reject(tx.error ?? new Error("indexedDB transaction aborted"));
    };
  });
  const result = await request(run(tx.objectStore(STORE)));
  await done;
  return result;
}

/** IndexedDB 저장소. 열기에 실패하면 예외를 던진다(openSaveStorage가 받아 메모리로 떨어진다). */
export async function createIndexedDbStorage(
  factory: IDBFactory,
  now: () => number = Date.now,
): Promise<SaveStorage> {
  const db = await openDb(factory);
  return {
    list: async () => {
      const rows = await withStore(db, "readonly", (s) => s.getAll() as IDBRequest<Record_[]>);
      return rows.map(metaOf).sort(bySlot);
    },
    read: async (slot) => {
      const row = await withStore(
        db,
        "readonly",
        (s) => s.get(slot) as IDBRequest<Record_ | undefined>,
      );
      return row?.data ?? null;
    },
    write: async (slot, data) => {
      await withStore(db, "readwrite", (s) => s.put({ slot, savedAt: now(), data }));
    },
    remove: async (slot) => {
      await withStore(db, "readwrite", (s) => s.delete(slot));
    },
  };
}

export interface OpenedStorage {
  storage: SaveStorage;
  /** false면 메모리 저장소다. 화면이 경고를 띄운다. */
  persistent: boolean;
}

/**
 * 쓸 수 있는 저장소를 연다. IndexedDB가 없거나 열리지 않거나 쓰기 시험에 실패하면 메모리 저장소다.
 * 어떤 경우에도 예외를 던지지 않는다.
 */
export async function openSaveStorage(
  factory: IDBFactory | undefined = globalThis.indexedDB,
): Promise<OpenedStorage> {
  if (factory === undefined) {
    return { storage: createMemoryStorage(), persistent: false };
  }
  try {
    const storage = await createIndexedDbStorage(factory);
    // 사생활 보호 모드에서는 열리지만 쓰기에 실패하는 브라우저가 있다.
    await storage.write("__probe", "1");
    await storage.remove("__probe");
    return { storage, persistent: true };
  } catch {
    return { storage: createMemoryStorage(), persistent: false };
  }
}
