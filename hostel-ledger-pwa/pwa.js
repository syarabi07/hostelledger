/* Install prompt and silent background service worker updates. Needs https:// or localhost (not file://). */
(function () {
  if (!/^https?:$/.test(location.protocol)) return;
  const KEY = 'hostelLedgerInstallDismissed', DAY = 864e5;
  const RELOAD_GUARD_KEY = 'hostelLedgerSwReloadedAt';
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const dismissedRecently = () => {
    try {
      const raw = window.HLStorage ? window.HLStorage.getItem(KEY) : localStorage.getItem(KEY);
      return Date.now() - Number(raw || 0) < 14 * DAY;
    } catch (e) { return false; }
  };
  const dismiss = () => {
    try {
      const ts = String(Date.now());
      if (window.HLStorage) window.HLStorage.setItem(KEY, ts);
      else localStorage.setItem(KEY, ts);
    } catch (e) { /* ignore */ }
  };

  function closePrompt() {
    const old = document.querySelector('.pwa-card');
    if (!old) return;
    old.classList.add('leaving');
    setTimeout(() => old.remove(), 200);
  }
  function showPrompt(o) {
    document.querySelectorAll('.pwa-card').forEach((n) => n.remove());
    const el = document.createElement('div');
    el.className = 'pwa-card';
    if (o.kind) el.dataset.kind = o.kind;
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', o.title);
    el.innerHTML = '<span class="brand-mark" aria-hidden="true"><span></span><span></span><span></span></span><strong></strong><p></p><div class="pwa-actions"></div>';
    el.querySelector('strong').textContent = o.title;
    el.querySelector('p').textContent = o.text;
    const box = el.querySelector('.pwa-actions');
    [o.secondary, o.primary].forEach((b, i) => {
      if (!b) return;
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'btn btn-sm ' + (i ? 'btn-primary' : 'btn-quiet'); btn.textContent = b.label;
      btn.addEventListener('click', () => { closePrompt(); if (b.fn) b.fn(); });
      box.appendChild(btn);
    });
    document.body.appendChild(el);
  }

  /* Install prompt (Chrome, Edge, Android) */
  let deferred = null;
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); deferred = e;
    if (standalone() || dismissedRecently()) return;
    setTimeout(() => deferred && showPrompt({
      kind: 'install',
      title: 'Install Hostel Ledger',
      text: 'Open it in its own window from your home screen or desktop, and use it offline.',
      secondary: { label: 'Not now', fn: dismiss },
      primary: { label: 'Install', fn: async () => { const d = deferred; deferred = null; d.prompt(); try { await d.userChoice; } catch (err) { /* ignore */ } } }
    }), 3500);
  });
  addEventListener('appinstalled', () => { deferred = null; closePrompt(); });

  function runIdle(fn) {
    if ('requestIdleCallback' in window) requestIdleCallback(() => setTimeout(fn, 60), { timeout: 2500 });
    else setTimeout(fn, 900);
  }

  function hasOpenModal() {
    return !!document.querySelector('dialog[open]');
  }

  async function registerBackgroundUpdateCheck(reg) {
    if (!reg) return;
    if ('sync' in reg && reg.sync && typeof reg.sync.register === 'function') {
      try {
        await reg.sync.register('hl-app-update');
      } catch (err) {
        /* ignore when background sync is blocked or unavailable */
      }
    }
    if ('periodicSync' in reg && reg.periodicSync && typeof reg.periodicSync.register === 'function') {
      try {
        if (navigator.permissions && typeof navigator.permissions.query === 'function') {
          const status = await navigator.permissions.query({ name: 'periodic-background-sync' });
          if (status.state !== 'granted') return;
        }
        await reg.periodicSync.register('hl-app-update', { minInterval: 12 * 60 * 60 * 1000 });
      } catch (err) {
        /* ignore when periodic background sync is unsupported */
      }
    }
  }

  /* Service worker + silent background updates + iOS install hint */
  function start() {
    runIdle(() => {
      /* iPhone / iPad have no install event: show how to add it */
      if (/iphone|ipad|ipod/i.test(navigator.userAgent) && !standalone() && !dismissedRecently()) {
        setTimeout(() => showPrompt({
          kind: 'install',
          title: 'Install Hostel Ledger',
          text: 'Tap the Share button, then choose Add to Home Screen.',
          primary: { label: 'Got it', fn: dismiss }
        }), 2500);
      }
    });

    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
      let reloading = false;
      let pendingReload = false;
      let hadController = Boolean(navigator.serviceWorker.controller);

      const recentlyReloaded = () => {
        try {
          const ts = Number(sessionStorage.getItem(RELOAD_GUARD_KEY) || 0);
          return ts > 0 && Date.now() - ts < 10000;
        } catch (err) {
          return false;
        }
      };

      const reloadOnce = () => {
        if (reloading || recentlyReloaded()) return;
        if (hasOpenModal()) {
          pendingReload = true;
          return;
        }
        reloading = true;
        pendingReload = false;
        try { sessionStorage.setItem(RELOAD_GUARD_KEY, String(Date.now())); } catch (err) { /* ignore */ }
        location.reload();
      };

      document.querySelectorAll('dialog').forEach((dlg) => {
        dlg.addEventListener('close', () => {
          if (pendingReload && !hasOpenModal()) {
            setTimeout(reloadOnce, 120);
          }
        });
      });

      navigator.serviceWorker.addEventListener('controllerchange', () => {
        /* The first controller takes over the page without a needless reload. */
        if (!hadController) { hadController = true; return; }
        reloadOnce();
      });

      const activateSilently = (worker) => {
        if (!worker || !navigator.serviceWorker.controller) return;
        if (worker.state === 'installed') {
          try { worker.postMessage('SKIP_WAITING'); } catch (err) { /* ignore */ }
        }
      };

      const watchInstalling = (w) => {
        if (!w) return;
        if (w.state === 'installed') { activateSilently(w); return; }
        w.addEventListener('statechange', () => {
          if (w.state === 'installed') activateSilently(w);
        });
      };

      if (reg.waiting) activateSilently(reg.waiting);
      if (reg.installing) watchInstalling(reg.installing);
      reg.addEventListener('updatefound', () => watchInstalling(reg.installing));

      let lastCheck = Date.now();
      const checkUpdate = () => {
        if (document.visibilityState === 'hidden') return;
        const now = Date.now();
        if (now - lastCheck < 60000) return;
        lastCheck = now;
        reg.update().catch(() => {});
      };

      if (reg.active) reg.update().catch(() => {});
      registerBackgroundUpdateCheck(reg);
      document.addEventListener('visibilitychange', checkUpdate);
      addEventListener('online', () => reg.update().catch(() => {}));
      addEventListener('offline', () => registerBackgroundUpdateCheck(reg));
      addEventListener('pagehide', () => registerBackgroundUpdateCheck(reg));
    }).catch((e) => console.warn('Service worker not registered', e));
  }
  if (document.readyState === 'complete') start();
  else addEventListener('load', start);
})();
