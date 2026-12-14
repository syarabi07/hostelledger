/* Hostel Ledger - IndexedDB primary key-value storage with synchronous memory cache,
   automatic localStorage migration, QuotaExceeded-safe fallback, and BroadcastChannel tab sync. */
(function () {
  'use strict';

  const DB_NAME = 'hostel-ledger-db';
  const DB_VERSION = 1;
  const STORE_NAME = 'kv';
  const CHANNEL_NAME = 'hostel-ledger-sync';
  const KNOWN_KEYS = [
    'hostelLedgerState_v1',
    'hostelLedgerHistory_v1',
    'hostelLedgerCloud_v1',
    'hostelLedgerCloud_base_v2',
    'hostelLedgerCloud_premerge_v1',
    'hostelLedgerPushPrefs_v1',
    'hostelLedgerTheme',
    'hostelLedgerInstallDismissed'
  ];

  const TAB_ID = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const mem = new Map();
  const listeners = new Set();
  const pendingWrites = new Set();

  let db = null;
  let idbAvailable = false;
  let readyResolved = false;
  let readyPromise = null;
  let migratedCount = 0;
  let lastWriteError = null;
  let channel = null;

  function safeLocalGet(key) {
    try {
      return localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }

  function safeLocalSet(key, value) {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch (e) {
      /* If localStorage exceeds ~5MB quota, drop the stale oversized copy so IndexedDB stays authoritative. */
      try {
        if (e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014)) {
          localStorage.removeItem(key);
        }
      } catch (_) { /* ignore */ }
      return false;
    }
  }

  function safeLocalRemove(key) {
    try {
      localStorage.removeItem(key);
      return true;
    } catch (e) {
      return false;
    }
  }

  /* Seed synchronous cache immediately from localStorage so early readers never see empty gaps. */
  KNOWN_KEYS.forEach((key) => {
    const raw = safeLocalGet(key);
    if (typeof raw === 'string') mem.set(key, raw);
  });

  function setupChannel() {
    if (channel || typeof BroadcastChannel === 'undefined') return;
    try {
      channel = new BroadcastChannel(CHANNEL_NAME);
      channel.onmessage = (ev) => {
        const msg = ev && ev.data;
        if (!msg || msg.sender === TAB_ID || typeof msg.key !== 'string') return;
        if (msg.value === null || msg.value === undefined) {
          mem.delete(msg.key);
          safeLocalRemove(msg.key);
        } else {
          mem.set(msg.key, String(msg.value));
          safeLocalSet(msg.key, String(msg.value));
        }
        listeners.forEach((fn) => {
          try { fn(msg.key, msg.value === null || msg.value === undefined ? null : String(msg.value)); } catch (_) { /* ignore */ }
        });
      };
    } catch (e) {
      channel = null;
    }
  }
  setupChannel();

  function broadcast(key, value) {
    if (!channel) return;
    try {
      channel.postMessage({ type: 'kv', key, value, sender: TAB_ID });
    } catch (e) { /* ignore */ }
  }

  function openDatabase() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB is unavailable'));
        return;
      }
      let req;
      try {
        req = indexedDB.open(DB_NAME, DB_VERSION);
      } catch (e) {
        reject(e);
        return;
      }
      req.onupgradeneeded = () => {
        const database = req.result;
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          database.createObjectStore(STORE_NAME, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
      req.onblocked = () => reject(new Error('IndexedDB open blocked'));
    });
  }

  function readAllFromDb(database) {
    return new Promise((resolve, reject) => {
      try {
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          resolve([]);
          return;
        }
        const tx = database.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => reject(req.error || new Error('Failed to read IndexedDB'));
      } catch (e) {
        reject(e);
      }
    });
  }

  function writeBatchToDb(database, entries) {
    if (!entries.length) return Promise.resolve();
    return new Promise((resolve, reject) => {
      try {
        const tx = database.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const now = Date.now();
        entries.forEach(([key, value]) => {
          store.put({ key, value, updatedAt: now });
        });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('Failed to write batch to IndexedDB'));
        tx.onabort = () => reject(tx.error || new Error('IndexedDB batch aborted'));
      } catch (e) {
        reject(e);
      }
    });
  }

  function trackWrite(promise) {
    pendingWrites.add(promise);
    const cleanup = () => pendingWrites.delete(promise);
    promise.then(cleanup, cleanup);
    return promise;
  }

  function writeRecordToDb(key, value) {
    if (!db || !idbAvailable) return Promise.resolve(false);
    return trackWrite(new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put({ key, value, updatedAt: Date.now() });
        tx.oncomplete = () => {
          lastWriteError = null;
          resolve(true);
        };
        tx.onerror = () => {
          lastWriteError = tx.error || new Error('IndexedDB write failed');
          resolve(false);
        };
        tx.onabort = () => {
          lastWriteError = tx.error || new Error('IndexedDB write aborted');
          resolve(false);
        };
      } catch (e) {
        lastWriteError = e;
        resolve(false);
      }
    }));
  }

  function deleteRecordFromDb(key) {
    if (!db || !idbAvailable) return Promise.resolve(false);
    return trackWrite(new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch (e) {
        resolve(false);
      }
    }));
  }

  function init() {
    if (readyPromise) return readyPromise;
    const bootTask = (async () => {
      try {
        const opened = await openDatabase();
        db = opened;
        db.onversionchange = () => {
          try { db.close(); } catch (_) { /* ignore */ }
          db = null;
          idbAvailable = false;
        };
        idbAvailable = db.objectStoreNames.contains(STORE_NAME);

        const rows = await readAllFromDb(db);
        const idbKeys = new Set();
        rows.forEach((row) => {
          if (!row || typeof row.key !== 'string' || typeof row.value !== 'string') return;
          idbKeys.add(row.key);
          mem.set(row.key, row.value);
          safeLocalSet(row.key, row.value);
        });

        /* Migrate any legacy localStorage keys that are not yet in IndexedDB. */
        const toMigrate = [];
        KNOWN_KEYS.forEach((key) => {
          if (idbKeys.has(key)) return;
          const legacyVal = safeLocalGet(key);
          if (typeof legacyVal === 'string') {
            mem.set(key, legacyVal);
            toMigrate.push([key, legacyVal]);
          }
        });
        if (toMigrate.length && idbAvailable) {
          await writeBatchToDb(db, toMigrate);
          migratedCount = toMigrate.length;
        }
      } catch (err) {
        idbAvailable = false;
        db = null;
        if (typeof console !== 'undefined' && console.warn) {
          console.warn('IndexedDB unavailable, using localStorage fallback:', err);
        }
      } finally {
        readyResolved = true;
      }
      return getEngineInfo();
    })();

    /* Never hang app startup if IndexedDB stalls in a locked profile or private browser tab. */
    const timeoutTask = new Promise((resolve) => {
      setTimeout(() => {
        if (!readyResolved) {
          readyResolved = true;
          resolve(getEngineInfo());
        }
      }, 1500);
    });

    readyPromise = Promise.race([bootTask, timeoutTask]);
    return readyPromise;
  }

  function getItem(key) {
    if (mem.has(key)) return mem.get(key);
    const localVal = safeLocalGet(key);
    if (typeof localVal === 'string') {
      mem.set(key, localVal);
      return localVal;
    }
    return null;
  }

  function setItem(key, value, opts) {
    const str = String(value);
    mem.set(key, str);
    const localOk = safeLocalSet(key, str);
    let idbScheduled = false;
    if (idbAvailable && db) {
      idbScheduled = true;
      writeRecordToDb(key, str);
    }
    if (!opts || !opts.silent) broadcast(key, str);
    return idbScheduled || localOk;
  }

  function removeItem(key, opts) {
    mem.delete(key);
    safeLocalRemove(key);
    if (idbAvailable && db) deleteRecordFromDb(key);
    if (!opts || !opts.silent) broadcast(key, null);
  }

  function clearKeys(keys) {
    (Array.isArray(keys) ? keys : KNOWN_KEYS).forEach((k) => removeItem(k));
  }

  function getJson(key, fallback) {
    try {
      const raw = getItem(key);
      if (!raw) return typeof fallback === 'function' ? fallback() : fallback;
      const parsed = JSON.parse(raw);
      return parsed;
    } catch (e) {
      return typeof fallback === 'function' ? fallback() : fallback;
    }
  }

  function setJson(key, value, opts) {
    return setItem(key, JSON.stringify(value), opts);
  }

  function flush() {
    if (!pendingWrites.size) return Promise.resolve();
    return Promise.allSettled(Array.from(pendingWrites));
  }

  function getEngineInfo() {
    return {
      backend: idbAvailable ? 'IndexedDB' : 'Browser storage',
      idbAvailable,
      ready: readyResolved,
      migratedCount,
      hasWriteError: !!lastWriteError
    };
  }

  function onExternalChange(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  /* Start IndexedDB open & migration immediately when script loads. */
  init();

  window.HLStorage = {
    ready: init,
    getItem,
    setItem,
    removeItem,
    clearKeys,
    getJson,
    setJson,
    flush,
    getEngineInfo,
    onExternalChange
  };
})();
