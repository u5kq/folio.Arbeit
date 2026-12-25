const DB_NAME = "folio-arbeit";
const DB_VERSION = 1;
const STORE_NAME = "app-data";

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) return reject(new Error("このブラウザではローカルデータベースを利用できません。"));
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: "key" });
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(request.error || new Error("データベースを開けませんでした。"));
    request.onblocked = () => reject(new Error("別の画面がデータベースを使用中です。画面を閉じて再試行してください。"));
  });
}

export async function getValue(key) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const request = tx.objectStore(STORE_NAME).get(key);
    request.onsuccess = () => resolve(request.result?.value ?? null);
    request.onerror = () => reject(request.error || new Error("データを読み込めませんでした。"));
    tx.oncomplete = () => db.close();
    tx.onerror = () => { db.close(); reject(tx.error || new Error("読み込みに失敗しました。")); };
    tx.onabort = () => db.close();
  });
}

export async function setValue(key, value) {
  if (typeof key !== "string" || !key) throw new Error("保存キーが正しくありません。");
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put({ key, value, updatedAt: new Date().toISOString() });
    tx.oncomplete = () => { db.close(); resolve(true); };
    tx.onerror = () => { db.close(); reject(tx.error || new Error("保存に失敗しました。")); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error("保存が中断されました。")); };
  });
}

export async function exportAll() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const request = tx.objectStore(STORE_NAME).getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("バックアップを作成できませんでした。"));
    tx.oncomplete = () => db.close();
    tx.onerror = () => { db.close(); reject(tx.error || new Error("データの読み込みに失敗しました。")); };
    tx.onabort = () => db.close();
  });
}

export function validateRecords(records) {
  if (!Array.isArray(records)) throw new Error("バックアップのデータ一覧が正しくありません。");
  const keys = new Set();
  for (const record of records) {
    if (!record || typeof record !== "object" || Array.isArray(record) ||
        typeof record.key !== "string" || !record.key.trim() ||
        !Object.prototype.hasOwnProperty.call(record, "value")) {
      throw new Error("バックアップ内に不正なデータがあります。");
    }
    if (keys.has(record.key)) throw new Error("バックアップ内に重複したデータがあります。");
    keys.add(record.key);
    if (record.updatedAt !== undefined && typeof record.updatedAt !== "string") {
      throw new Error("バックアップの日時情報が正しくありません。");
    }
  }
  return true;
}

export async function importAll(records) {
  validateRecords(records);
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    store.clear();
    for (const record of records) store.put(record);
    tx.oncomplete = () => { db.close(); resolve(true); };
    tx.onerror = () => { db.close(); reject(tx.error || new Error("データの復元に失敗しました。")); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error("復元処理が中断されました。元のデータは変更されていません。")); };
  });
}

export async function clearAll() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).clear();
    tx.oncomplete = () => { db.close(); resolve(true); };
    tx.onerror = () => { db.close(); reject(tx.error || new Error("データを初期化できませんでした。")); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error("初期化処理が中断されました。")); };
  });
}
