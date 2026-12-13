/* Install + update prompts and the service worker. Needs https:// or localhost (not file://). */
(function () {
  if (!/^https?:$/.test(location.protocol)) return;
  const KEY = 'hostelLedgerInstallDismissed', DAY = 864e5;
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
    if (o.kind !== 'update' && document.querySelector('.pwa-card[data-kind="update"]')) return;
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

  let bootErrorSeen = false;
  addEventListener('error', (ev) => {
    if (ev && ev.filename && !ev.filename.startsWith(location.origin)) return;
    if (ev && ev.error && /ReferenceError|SyntaxError|TypeError/.test(ev.error.name || '')) {
      bootErrorSeen = true;
    }
  });

  function runIdle(fn) {
    if ('requestIdleCallback' in window) requestIdleCallback(() => setTimeout(fn, 60), { timeout: 2500 });
    else setTimeout(fn, 900);
  }

  /* Service worker + update prompt + iOS hint */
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
      let offeredWorker = null;
      let hadController = Boolean(navigator.serviceWorker.controller);
      const reloadOnce = () => {
        if (reloading) return;
        reloading = true;
        location.reload();
      };
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        /* The first controller takes over the page without a needless reload. */
        if (!hadController) { hadController = true; return; }
        reloadOnce();
      });
      const applyUpdate = (worker) => {
        if (!worker) return;
        if (worker.state === 'activated') {
          reloadOnce();
          return;
        }
        worker.addEventListener('statechange', () => {
          if (worker.state === 'activated') reloadOnce();
        });
        try { worker.postMessage('SKIP_WAITING'); } catch (err) { /* ignore */ }
        setTimeout(reloadOnce, 4000);
      };
      const offer = (w) => {
        const worker = w || reg.waiting;
        if (!worker || !navigator.serviceWorker.controller || offeredWorker === worker) return;
        offeredWorker = worker;
        if (bootErrorSeen) {
          applyUpdate(worker);
          return;
        }
        showPrompt({
          kind: 'update',
          title: 'Update available',
          text: 'A new version of Hostel Ledger is ready. Your data stays as it is.',
          secondary: { label: 'Later' },
          primary: { label: 'Update now', fn: () => applyUpdate(reg.waiting || worker) }
        });
      };
      const watchInstalling = (w) => {
        if (!w) return;
        if (w.state === 'installed') { offer(w); return; }
        w.addEventListener('statechange', () => { if (w.state === 'installed') offer(w); });
      };
      if (reg.waiting) offer(reg.waiting);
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
      document.addEventListener('visibilitychange', checkUpdate);
      addEventListener('online', () => reg.update().catch(() => {}));
    }).catch((e) => console.warn('Service worker not registered', e));
  }
  if (document.readyState === 'complete') start();
  else addEventListener('load', start);
})();
