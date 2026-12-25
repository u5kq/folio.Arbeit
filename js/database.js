const DB_NAME = "folio-arbeit";
const DB_VERSION = 1;
const STORE_NAME = "app-data";

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("このブラウザではローカルデータベースを利用できません。"));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "key" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function getValue(key) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(key);
    request.onsuccess = () => { resolve(request.result?.value ?? null); db.close(); };
    request.onerror = () => { reject(request.error); db.close(); };
  });
}

export async function setValue(key, value) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put({ key, value, updatedAt: new Date().toISOString() });
    tx.oncomplete = () => { resolve(true); db.close(); };
    tx.onerror = () => { reject(tx.error); db.close(); };
  });
}

export async function exportAll() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).getAll();
    request.onsuccess = () => { resolve(request.result); db.close(); };
    request.onerror = () => { reject(request.error); db.close(); };
  });
}

export async function importAll(records) {
  if (!Array.isArray(records)) throw new Error("バックアップ形式が正しくありません。");
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    store.clear();
    for (const record of records) {
      if (!record || typeof record.key !== "string" || !("value" in record)) {
        tx.abort();
        db.close();
        reject(new Error("バックアップ内に不正なデータがあります。"));
        return;
      }
      store.put(record);
    }
    tx.oncomplete = () => { resolve(true); db.close(); };
    tx.onerror = () => { reject(tx.error); db.close(); };
    tx.onabort = () => { db.close(); };
  });
}