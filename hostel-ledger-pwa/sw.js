/* Hostel Ledger service worker.
   VERSION is stamped automatically from a content hash of cached assets. */
const VERSION = 'v-9317b69f08';
const CACHE = 'hostel-ledger-' + VERSION;
const SHELL = ['./', 'index.html', 'styles.css', 'theme.js', 'storage.js', 'cloud-bg.js', 'cloud.js', 'push.js', 'history-utils.js', 'balance-utils.js', 'app.js', 'xlsx-io.js', 'pdf-export.js', 'pwa.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png'];
const NAV_TIMEOUT = 3500; /* on a slow or flaky connection, open the saved copy instead of waiting */
importScripts('cloud-bg.js');

const isHtmlResponse = (res) => (res.headers.get('content-type') || '').toLowerCase().includes('text/html');
const expectsHtml = (urlPath) => urlPath === '/' || urlPath.endsWith('/') || urlPath.endsWith('.html');
const isValidAssetResponse = (urlPath, res) => res.ok && (expectsHtml(urlPath) || !isHtmlResponse(res));

async function checkForAppUpdate() {
  try {
    if (self.registration && typeof self.registration.update === 'function') {
      await self.registration.update();
    }
  } catch (err) {
    /* ignore update errors in background */
  }
}

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(SHELL.map(async (u) => {
      const req = new Request(u, { cache: 'reload' });
      const res = await fetch(req);
      const urlPath = new URL(req.url).pathname;
      if (!isValidAssetResponse(urlPath, res)) {
        throw new Error('Unexpected response type for ' + u);
      }
      await cache.put(req, res);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('hostel-ledger-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (e) => { if (e.data === 'SKIP_WAITING') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/_aistudio') || url.pathname.startsWith('/__aistudio') || url.searchParams.has('__aistudio_auth_token')) return;

  /* Page loads: network first so updates show up; saved copy if offline or slow. */
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cachedFallback = (await cache.match('index.html')) || (await cache.match('./'));
      const netFetch = fetch(new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' }));
      try {
        const res = cachedFallback
          ? await Promise.race([
              netFetch,
              new Promise((_, reject) => setTimeout(() => reject(new Error('slow')), NAV_TIMEOUT))
            ])
          : await netFetch;
        if (res.ok && isHtmlResponse(res)) {
          cache.put('index.html', res.clone());
          cache.put('./', res.clone());
        }
        return res;
      } catch (err) {
        return cachedFallback || Response.error();
      }
    })());
    return;
  }

  /* Everything else: serve from active version cache if valid, refresh from network bypassing HTTP cache. */
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req);
    const validCached = cached && isValidAssetResponse(url.pathname, cached) ? cached : null;
    if (cached && !validCached) {
      cache.delete(req);
    }
    const fresh = fetch(new Request(req, { cache: 'no-cache' })).then((res) => {
      if (isValidAssetResponse(url.pathname, res)) {
        const copy = res.clone();
        cache.put(req, copy);
      }
      return res;
    }).catch(() => validCached);
    return validCached || fresh;
  })());
});

function openNotifDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { resolve(null); return; }
    const req = indexedDB.open('hostel-ledger-notifs', 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('items')) {
        db.createObjectStore('items', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function savePushHistoryItem(item) {
  try {
    const db = await openNotifDb();
    if (!db) return;
    await new Promise((resolve) => {
      const tx = db.transaction('items', 'readwrite');
      tx.objectStore('items').put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch (err) {
    /* ignore indexeddb errors in background sw */
  }
}

self.addEventListener('push', (e) => {
  let payload = {
    title: 'Hostel Ledger',
    body: 'You have a new hostel ledger notification.',
    tag: 'hl-general',
    url: './?page=history'
  };
  if (e.data) {
    try {
      const parsed = e.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = Object.assign(payload, parsed);
      }
    } catch (err) {
      const txt = e.data.text();
      if (txt) payload.body = txt;
    }
  }
  const ts = Number(payload.timestamp) || Date.now();
  const historyItem = {
    id: `push:${payload.tag || 'general'}:${ts}:${Math.random().toString(36).slice(2, 6)}`,
    ts,
    actor: String(payload.actor || 'Notification'),
    category: String(payload.category || (String(payload.tag || '').startsWith('hl-meal') ? 'reminder' : 'sync')),
    title: String(payload.title || 'Hostel Ledger'),
    details: Array.isArray(payload.details) && payload.details.length
      ? payload.details.map(String)
      : (payload.body ? [String(payload.body)] : []),
    date: payload.date ? String(payload.date) : null,
    source: 'push'
  };
  const actor = String(payload.actor || '').trim();
  const isSyncPush = String(payload.tag || '').startsWith('hl-sync') || historyItem.category === 'entry' || historyItem.category === 'member' || historyItem.category === 'sync';
  let notifTitle = String(payload.title || 'Hostel Ledger');
  let notifBody = String(payload.body || '');
  if (isSyncPush && actor) {
    if (!notifTitle.toLowerCase().includes(actor.toLowerCase())) {
      notifTitle = `Updated by ${actor} · ${notifTitle}`;
    }
    if (notifBody && !notifBody.toLowerCase().includes(actor.toLowerCase()) && !/^(done by|updated by)\b/i.test(notifBody)) {
      notifBody = `Done by ${actor}: ${notifBody}`;
    }
  }
  e.waitUntil((async () => {
    await Promise.all([
      savePushHistoryItem(historyItem),
      checkForAppUpdate()
    ]);
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    clients.forEach((client) => {
      try { client.postMessage({ type: 'HL_PUSH_RECEIVED', item: historyItem }); } catch (err) { /* ignore */ }
    });
    await self.registration.showNotification(notifTitle, {
      body: notifBody,
      icon: 'icons/icon-192.png',
      badge: 'icons/icon-192.png',
      tag: String(payload.tag || 'hl-general'),
      renotify: true,
      data: { url: String(payload.url || './?page=history') }
    });
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const rel = (e.notification.data && e.notification.data.url) || './';
  const targetUrl = new URL(rel, self.registration.scope).href;

  e.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of list) {
      if (client.url.startsWith(self.registration.scope) && 'focus' in client) {
        await client.focus();
        client.postMessage({ type: 'HL_NOTIFICATION_CLICK', url: targetUrl });
        return;
      }
    }
    if (self.clients.openWindow) {
      await self.clients.openWindow(targetUrl);
    }
  })());
});

self.addEventListener('sync', (e) => {
  if (e.tag === 'hl-cloud-sync') {
    e.waitUntil(Promise.all([
      self.HLBackgroundSync
        ? self.HLBackgroundSync.sync({ lastChance: !!e.lastChance })
        : Promise.resolve(),
      checkForAppUpdate()
    ]));
  } else if (e.tag === 'hl-app-update') {
    e.waitUntil(checkForAppUpdate());
  }
});

self.addEventListener('periodicsync', (e) => {
  if (e.tag === 'hl-app-update' || e.tag === 'hl-cloud-sync') {
    e.waitUntil(Promise.all([
      checkForAppUpdate(),
      self.HLBackgroundSync ? self.HLBackgroundSync.sync() : Promise.resolve()
    ]));
  }
});
