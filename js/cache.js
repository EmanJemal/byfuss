// Small IndexedDB cache (holds far more than localStorage)
function run(mode, action) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("byd-cache", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("data");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const database = open.result;
      const tx = database.transaction("data", mode);
      const request = action(tx.objectStore("data"));
      tx.oncomplete = () => { database.close(); resolve(request.result); };
      tx.onerror = tx.onabort = () => { database.close(); reject(tx.error); };
    };
  });
}

export const saveCache = (key, value) =>
  run("readwrite", (s) => s.put(value, key)).catch(console.warn);
export const readCache = (key) =>
  run("readonly", (s) => s.get(key)).catch(() => undefined);
export const clearCache = () =>
  run("readwrite", (s) => s.clear()).catch(console.warn);