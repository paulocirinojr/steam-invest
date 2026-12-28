/* IndexedDB: armazenamento local, sem conta e sem servidor. */
const DB = (() => {
  const DB_NAME = "cs2-skins-tracker";
  const VERSION = 1;
  let dbPromise;
  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("items")) {
          const s = db.createObjectStore("items", { keyPath: "id" });
          s.createIndex("marketHashName", "marketHashName", { unique: false });
        }
        if (!db.objectStoreNames.contains("prices")) {
          const s = db.createObjectStore("prices", { keyPath: "id", autoIncrement: true });
          s.createIndex("itemId", "itemId", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }
  async function request(store, mode, action) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const req = action(tx.objectStore(store));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return {
    allItems: () => request("items", "readonly", s => s.getAll()),
    getItem: id => request("items", "readonly", s => s.get(id)),
    saveItem: item => request("items", "readwrite", s => s.put(item)),
    deleteItem: id => request("items", "readwrite", s => s.delete(id)),
    allPrices: () => request("prices", "readonly", s => s.getAll()),
    addPrice: price => request("prices", "readwrite", s => s.add(price))
  };
})();
