'use strict';
(() => {
  /* =========================================================
     Hostel Ledger - application script
     Model (same as the Excel tracker):
       meal rate        = total expense / total meals
       member meal cost = member meals x meal rate
       member net paid  = member deposits - cash taken by that member
       member balance   = member net paid - member meal cost
       cash in hand     = all deposits (incl. Extra) - kitchen expense - cash taken out
     ========================================================= */
  const STORAGE_KEY = 'hostelLedgerState_v1';
  const HISTORY_KEY = 'hostelLedgerHistory_v1';
  const BALANCE_PREV_KEY = 'hostelLedgerBalancePrev_v1';
  const MAX_HISTORY_ITEMS = 400;
  const PLACEHOLDER_ID = 'member_user';
  const PLACEHOLDER_NAME = 'Demo User';
  const $ = (sel, scope = document) => scope.querySelector(sel);
  const root = $('#page-root');
  const periodPicker = $('#period-picker');
  const entryDialog = $('#entry-dialog');
  const entryForm = $('#entry-form');
  const balanceHistoryDialog = $('#balance-history-dialog');
  const memberDialog = $('#member-dialog');
  const confirmDialog = $('#confirm-dialog');

  const ICONS = {
    overview: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
    log: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
    members: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M16 4.8a3.4 3.4 0 0 1 0 6.4M18 14.8c1.9.7 3.2 2.4 3.5 5.2"/>',
    history: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    settings: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
    upload: '<path d="M12 16V5M7 9l5-5 5 5M5 20h14"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>',
    share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.59 13.51l6.83 3.98M15.41 6.51l-6.82 3.98"/>',
    print: '<path d="M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v5a1 1 0 0 1-1 1h-2"/><rect x="7" y="14" width="10" height="6"/>',
    chevL: '<path d="M15 5l-7 7 7 7"/>',
    chevR: '<path d="M9 5l7 7-7 7"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    alert: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17.5v.5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.5"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    trash: '<path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12"/><path d="M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3"/>',
    sync: '<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    unlink: '<path d="m18.84 12.25 1.72-1.71a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="m5.17 11.75-1.71 1.71a5 5 0 0 0 7.07 7.07l1.71-1.71"/><path d="M8 2v3M2 8h3M16 19v3M19 16h3"/>',
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
    bellOff: '<path d="M13.73 21a2 2 0 0 1-3.46 0"/><path d="M18.63 13A17.89 17.89 0 0 1 18 8"/><path d="M6.26 6.26A5.86 5.86 0 0 0 6 8c0 7-3 9-3 9h14"/><path d="M18 8a6 6 0 0 0-9.33-5"/><path d="m2 2 20 20"/>'
  };
  const icon = (name) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;

  function pulseChangedNode(el) {
    if (!el || prefersReducedMotion()) return;
    el.classList.remove('is-data-updated');
    void el.offsetWidth;
    el.classList.add('is-data-updated');
  }
  function setTextChanged(el, nextText, animate = true) {
    if (!el) return false;
    const text = String(nextText);
    if (el.textContent === text) return false;
    el.textContent = text;
    if (animate) pulseChangedNode(el);
    return true;
  }
  function setHtmlChanged(el, nextHtml, sigKey, sigValue, animate = true) {
    if (!el) return false;
    if (el.dataset[sigKey] === sigValue) return false;
    el.dataset[sigKey] = sigValue;
    el.innerHTML = nextHtml;
    if (animate) pulseChangedNode(el);
    return true;
  }

  /* ---------------- State ---------------- */
  let activePage = 'overview';
  let logFilter = 'all';
  let memberFilter = 'all';
  let historyFilter = 'all';
  let historyPersonFilter = 'all';
  let balanceHistoryTab = 'changes';
  let activeChartDate = null;
  let editingMemberId = null;
  let entryDate = null;
  let storageOK = true;
  let storageLoadError = false;
  let rawSavedData = null;
  let toastTimer = null;
  let pageEnterTimer = null;
  let pageLeaveTimer = null;
  let pageNavSeq = 0;
  let logFilterSeq = 0;
  let logLeaveTimer = 0;
  let memberFilterSeq = 0;
  let memberLeaveTimer = 0;
  let historyFilterSeq = 0;
  let historyLeaveTimer = 0;
  let chartObserver = null;
  let chartRevealRaf = 0;
  let undoFn = null;
  const prefersReducedMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const MOTION_CURVE = 'cubic-bezier(.16, 1, .3, 1)';
  const modalResizeAnimations = new WeakMap();
  const bodyFadeAnimations = new WeakMap();

  function cancelSmoothResize(el) {
    if (!el) return;
    const anim = modalResizeAnimations.get(el);
    if (anim) {
      anim.cancel();
      modalResizeAnimations.delete(el);
    }
  }

  function withSmoothResize(el, mutateFn, { duration = 260, overflowClip = true } = {}) {
    if (!el || typeof el.animate !== 'function' || prefersReducedMotion()) {
      mutateFn();
      return false;
    }
    cancelSmoothResize(el);
    const beforeH = el.getBoundingClientRect().height;
    mutateFn();
    const afterH = el.getBoundingClientRect().height;
    if (beforeH <= 0 || afterH <= 0 || Math.abs(afterH - beforeH) < 2) return false;
    const fromFrame = overflowClip ? { height: `${beforeH}px`, overflow: 'hidden' } : { height: `${beforeH}px` };
    const toFrame = overflowClip ? { height: `${afterH}px`, overflow: 'hidden' } : { height: `${afterH}px` };
    const anim = el.animate([fromFrame, toFrame], { duration, easing: MOTION_CURVE });
    modalResizeAnimations.set(el, anim);
    const cleanup = () => {
      if (modalResizeAnimations.get(el) === anim) modalResizeAnimations.delete(el);
    };
    anim.addEventListener('finish', cleanup, { once: true });
    anim.addEventListener('cancel', cleanup, { once: true });
    return true;
  }

  function animateSwapContent(container, { duration = 220, y = 6 } = {}) {
    if (!container || typeof container.animate !== 'function' || prefersReducedMotion()) return;
    const prev = bodyFadeAnimations.get(container);
    if (prev) {
      prev.cancel();
      bodyFadeAnimations.delete(container);
    }
    const target = container.firstElementChild || container;
    const anim = target.animate(
      [
        { opacity: 0, transform: `translateY(${y}px)` },
        { opacity: 1, transform: 'translateY(0)' }
      ],
      { duration, easing: MOTION_CURVE }
    );
    bodyFadeAnimations.set(container, anim);
    const cleanup = () => {
      if (bodyFadeAnimations.get(container) === anim) bodyFadeAnimations.delete(container);
    };
    anim.addEventListener('finish', cleanup, { once: true });
    anim.addEventListener('cancel', cleanup, { once: true });
  }

  function pulseEnteringRow(tr) {
    if (!tr || prefersReducedMotion()) return;
    tr.classList.remove('is-row-entering');
    void tr.offsetWidth;
    tr.classList.add('is-row-entering');
    setTimeout(() => tr.classList.remove('is-row-entering'), 320);
  }

  const makeId = () => `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const round3 = (v) => Math.round((Number(v) + Number.EPSILON) * 1000) / 1000;
  const round2 = (v) => {
    const n = Math.round((Number(v) + Number.EPSILON) * 100) / 100;
    return Math.abs(n) < 0.005 ? 0 : n;
  };
  const BN_DIGITS = '০১২৩৪৫৬৭৮৯';

  function toNumber(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
    const cleaned = String(value ?? '').replace(/[০-৯]/g, (d) => BN_DIGITS.indexOf(d)).replace(/[৳,\s]/g, '').trim();
    if (!cleaned) return 0;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : 0;
  }
  const nonNegative = (value) => { const n = toNumber(value); return n > 0 ? round3(n) : 0; };
  function normalizeWithdrawals(item, members) {
    const source = Array.isArray(item && item.withdrawals)
      ? item.withdrawals
      : nonNegative(item && item.cashTaken) > 0
        ? [{ amount: item.cashTaken, takenBy: item.takenBy }]
        : [];
    return source.map((w) => {
      const amount = nonNegative(w && (w.amount ?? w.value));
      const candidate = String((w && (w.takenBy ?? w.memberId)) || '');
      const takenBy = amount && members.some((m) => m.id === candidate) ? candidate : '';
      return { id: String((w && w.id) || makeId()), amount, takenBy };
    }).filter((w) => w.amount > 0);
  }
  const sumWithdrawals = (withdrawals) => round3((withdrawals || []).reduce((sum, w) => sum + nonNegative(w.amount), 0));
  function cleanTyped(text) {
    if (/^\s*[-\u2212\u2013]/.test(String(text))) return '';
    let s = String(text).replace(/[০-৯]/g, (d) => BN_DIGITS.indexOf(d)).replace(/[^0-9.]/g, '');
    const dot = s.indexOf('.');
    if (dot >= 0) s = s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, '').slice(0, 3);
    return s.slice(0, 12);
  }

  function dateFromKey(key) { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); }
  function dateKey(date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; }
  function addDays(key, n) { const d = dateFromKey(key); return dateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)); }
  function addMonths(key, n) {
    const d = dateFromKey(key);
    const target = new Date(d.getFullYear(), d.getMonth() + n, 1);
    const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(Math.min(d.getDate(), last));
    return dateKey(target);
  }
  const DATE_FMT_CACHE = new Map();
  function fmtDate(key, opts = { day: 'numeric', month: 'short' }) {
    const cacheKey = JSON.stringify(opts);
    let fmt = DATE_FMT_CACHE.get(cacheKey);
    if (!fmt) {
      fmt = new Intl.DateTimeFormat('en-GB', opts);
      DATE_FMT_CACHE.set(cacheKey, fmt);
    }
    return fmt.format(dateFromKey(key));
  }
  const todayKey = () => dateKey(new Date());
  const thisMonthKey = () => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-01`; };

  function initialState() {
    const now = new Date();
    return {
      version: 1,
      currentPeriod: dateKey(new Date(now.getFullYear(), now.getMonth(), 1)),
      lastBackup: null,
      members: [{ id: PLACEHOLDER_ID, name: PLACEHOLDER_NAME }],
      periods: {}
    };
  }

  function normalizeState(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.members)) throw new Error('This file is not a Hostel Ledger backup.');
    const seen = new Set();
    const members = raw.members
      .filter((m) => m && typeof m.name === 'string' && m.name.trim())
      .map((m) => {
        const id = String(m.id || makeId());
        const rawName = m.name.trim().slice(0, 32);
        const name = id === PLACEHOLDER_ID && rawName === 'User' ? PLACEHOLDER_NAME : rawName;
        return { id, name };
      })
      .filter((m) => (seen.has(m.id) ? false : seen.add(m.id)));
    if (!members.length) throw new Error('The backup has no members.');
    const periods = {};
    for (const [rawKey, data] of Object.entries(raw.periods || raw.months || {})) {
      const key = /^\d{4}-\d{2}-\d{2}$/.test(rawKey) ? rawKey : /^\d{4}-\d{2}$/.test(rawKey) ? `${rawKey}-01` : null;
      if (!key) continue;
      const entries = {};
      for (const [date, item] of Object.entries((data && data.entries) || {})) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !item || typeof item !== 'object') continue;
        const withdrawals = normalizeWithdrawals(item, members);
        const e = { meals: {}, deposits: {}, extra: nonNegative(item.extra), expense: nonNegative(item.expense), withdrawals };
        for (const m of members) {
          const meal = nonNegative(item.meals && item.meals[m.id]);
          const dep = nonNegative(item.deposits && item.deposits[m.id]);
          if (meal) e.meals[m.id] = meal;
          if (dep) e.deposits[m.id] = dep;
        }
        if (Object.keys(e.meals).length || Object.keys(e.deposits).length || e.extra || e.expense || e.withdrawals.length) entries[date] = e;
      }
      periods[key] = { entries };
    }
    let current = /^\d{4}-\d{2}-\d{2}$/.test(raw.currentPeriod || '') ? raw.currentPeriod : /^\d{4}-\d{2}$/.test(raw.currentMonth || '') ? `${raw.currentMonth}-01` : initialState().currentPeriod;
    return {
      version: 1, currentPeriod: current,
      lastBackup: typeof raw.lastBackup === 'string' ? raw.lastBackup : null,
      members, periods
    };
  }

  function storageRead(key) {
    if (window.HLStorage) return window.HLStorage.getItem(key);
    return localStorage.getItem(key);
  }

  function storageWrite(key, val) {
    if (window.HLStorage) return window.HLStorage.setItem(key, val);
    localStorage.setItem(key, val);
    return true;
  }

  function loadState() {
    let saved = null;
    try {
      saved = storageRead(STORAGE_KEY);
      storageOK = true;
      storageLoadError = false;
      rawSavedData = null;
      return saved ? normalizeState(JSON.parse(saved)) : initialState();
    } catch (err) {
      console.warn('Could not load saved data', err);
      storageOK = false;
      if (typeof saved === 'string' && saved.length) {
        storageLoadError = true;
        rawSavedData = saved;
      }
      return initialState();
    }
  }

  let state = initialState();
  ensurePeriod(state.currentPeriod);

  function loadHistory() {
    try {
      const raw = storageRead(HISTORY_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }
  let historyLog = [];
  let balancePrevMap = {};
  let lastCommittedBalance = null;

  function loadBalancePrev() {
    try {
      const raw = storageRead(BALANCE_PREV_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      if (window.HLBalanceUtils && typeof window.HLBalanceUtils.normalizeSnapshotMap === 'function') {
        return window.HLBalanceUtils.normalizeSnapshotMap(parsed);
      }
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
      return {};
    }
  }

  function saveBalancePrev() {
    try {
      storageWrite(BALANCE_PREV_KEY, JSON.stringify(balancePrevMap));
    } catch (e) {
      /* ignore quota error */
    }
  }

  function clearBalancePrev() {
    balancePrevMap = {};
    saveBalancePrev();
  }

  function recordPeriodBalanceChange(periodKey, prevBal, nextBal, meta = {}) {
    if (!window.HLBalanceUtils || typeof window.HLBalanceUtils.recordBalanceSnapshot !== 'function') return null;
    const res = window.HLBalanceUtils.recordBalanceSnapshot(balancePrevMap, periodKey, prevBal, nextBal, meta);
    if (!res.changed) return null;
    balancePrevMap = res.map;
    saveBalancePrev();
    return balancePrevMap[periodKey] || null;
  }

  function saveHistory() {
    try {
      storageWrite(HISTORY_KEY, JSON.stringify(historyLog));
    } catch (e) {
      /* ignore quota error */
    }
  }

  function withNotifStore(mode, fn) {
    if (typeof indexedDB === 'undefined') return;
    try {
      const req = indexedDB.open('hostel-ledger-notifs', 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('items')) db.createObjectStore('items', { keyPath: 'id' });
      };
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('items')) { db.close(); return; }
        const tx = db.transaction('items', mode);
        fn(tx.objectStore('items'), tx);
        tx.oncomplete = () => db.close();
        tx.onerror = () => db.close();
      };
    } catch (e) { /* ignore */ }
  }

  function clearHistory() {
    historyLog = [];
    saveHistory();
    withNotifStore('readwrite', (store) => store.clear());
  }

  function localActorName() {
    const cfg = window.HLCloud && window.HLCloud.getConfig ? window.HLCloud.getConfig() : null;
    const name = cfg && cfg.deviceName ? String(cfg.deviceName).trim() : '';
    return name || 'You';
  }

  function normalizeHistoryItem(item) {
    if (!item || typeof item !== 'object') return null;
    const ts = Number(item.ts) || Date.now();
    const details = Array.isArray(item.details) ? item.details.map((x) => String(x || '').trim()).filter(Boolean) : [];
    const title = String(item.title || '').trim();
    if (!title && !details.length) return null;
    return {
      id: String(item.id || `h_${ts}_${Math.random().toString(36).slice(2, 7)}`),
      ts,
      actor: String(item.actor || localActorName()).trim().slice(0, 48) || 'You',
      category: String(item.category || 'entry'),
      title: title || 'Updated ledger',
      details,
      date: item.date && /^\d{4}-\d{2}-\d{2}$/.test(String(item.date)) ? String(item.date) : null,
      source: String(item.source || 'local')
    };
  }

  function recordHistoryBatch(items) {
    if (!Array.isArray(items) || !items.length) return false;
    let addedAny = false;
    const existingIds = new Set(historyLog.map((x) => x.id));
    for (const raw of items) {
      const item = normalizeHistoryItem(raw);
      if (!item || existingIds.has(item.id)) continue;
      const dupWindow = historyLog.some((x) =>
        Math.abs(x.ts - item.ts) < 15000 &&
        x.actor === item.actor &&
        x.title === item.title &&
        JSON.stringify(x.details) === JSON.stringify(item.details)
      );
      if (dupWindow) continue;
      historyLog.unshift(item);
      existingIds.add(item.id);
      addedAny = true;
    }
    if (!addedAny) return false;
    historyLog.sort((a, b) => b.ts - a.ts);
    if (historyLog.length > MAX_HISTORY_ITEMS) historyLog.length = MAX_HISTORY_ITEMS;
    saveHistory();
    if (activePage === 'history') renderCurrentPage();
    return true;
  }

  function recordHistoryItem(item) {
    return recordHistoryBatch([item]);
  }

  function snapshotEntry(e) {
    return JSON.parse(JSON.stringify({
      meals: (e && e.meals) || {},
      deposits: (e && e.deposits) || {},
      extra: nonNegative(e && e.extra),
      expense: nonNegative(e && e.expense),
      withdrawals: Array.isArray(e && e.withdrawals) ? e.withdrawals.map((w) => ({ id: w.id, amount: nonNegative(w.amount), takenBy: w.takenBy || '' })) : []
    }));
  }

  function describeLocalDayDiff(date, oldE, newE) {
    if (window.HLCloud && typeof window.HLCloud.describeDayDiff === 'function') {
      return window.HLCloud.describeDayDiff(date, oldE, newE, state.members, null, { includeFallback: false }).details;
    }
    return JSON.stringify(oldE || {}) === JSON.stringify(newE || {}) ? [] : [`Updated ${dayLabel(date)}`];
  }

  let pushStatus = null;
  let pushBusy = false;
  async function refreshPushStatus(rerenderIfSettings = false) {
    if (!window.HLPush) return null;
    try {
      pushStatus = await window.HLPush.getStatus();
    } catch (err) {
      pushStatus = { supported: false, iosNeedsInstall: false, permission: 'default', subscribed: false, timezone: 'UTC', prefs: { notifyMealReminder: false, notifySyncUpdates: true } };
    }
    if (rerenderIfSettings && activePage === 'settings') renderCurrentPage();
    return pushStatus;
  }

  let cloudStatus = { text: '', cls: '' };
  const cloudAdapter = {
    getState: () => state,
    applyRemote: (newState) => {
      const prevBal = calc().balanceInHand;
      state = normalizeState(newState);
      ensurePeriod(state.currentPeriod);
      const nextBal = calc().balanceInHand;
      recordPeriodBalanceChange(state.currentPeriod, prevBal, nextBal, {
        label: 'Before cloud sync',
        title: 'Cloud sync update',
        actor: 'Cloud sync',
        note: 'Synced updates from another device'
      });
      saveState(true);
      renderCurrentPage();
      if (balanceHistoryDialog && balanceHistoryDialog.open) renderBalanceHistoryDialog();
    },
    isBusy: () => entryDialog.open || memberDialog.open || confirmDialog.open,
    canSync: () => !storageLoadError,   /* never sync while the saved data is unreadable */
    onStatus: (text, cls) => {
      cloudStatus = { text: text || '', cls: cls || '' };
      updateSaveChip();
      refreshOverviewAlerts(true);
    },
    onSyncedToast: (msg) => showToast(msg, { duration: 6000 }),
    onHistory: (items) => recordHistoryBatch(items),
    resolveFirstConnect: async ({ days }) => {
      if (confirmDialog.open || entryDialog.open || memberDialog.open) return null;
      const sample = days.slice(0, 4).map((d) => `${fmtDate(d.date)}: ` + d.items.map((i) => `${i.label} you ${i.mine}, cloud ${i.theirs}`).join(', ')).join(' · ');
      const more = days.length > 4 ? ` …and ${days.length - 4} more day${days.length - 4 === 1 ? '' : 's'}` : '';
      const r = await askConfirm({ title: `${days.length} day${days.length === 1 ? ' differs' : 's differ'} from the cloud`, message: `This phone already has figures that differ from the shared copy. Everything that doesn’t clash is combined. ${sample}${more}. For the clashing figures, which do you want?`, confirmLabel: 'Use cloud figures', altLabel: 'Keep this phone’s' });
      return r === 'alt' ? 'mine' : r ? 'theirs' : null;
    },
    resolveConflict: async ({ date, by, items }) => {
      if (confirmDialog.open || entryDialog.open) return null;
      const lines = items.map((i) => `${i.label}: you ${i.mine}, ${by} ${i.theirs}`).join(' · ');
      return askConfirm({ title: `Different figures for ${fmtDate(date)}`, message: `${lines}. “Keep mine” overwrites theirs. Cancel keeps theirs.`, confirmLabel: 'Keep mine' });
    }
  };

  function saveState(skipCloud = false) {
    if (storageLoadError) {
      storageOK = false;
      updateSaveChip();
      refreshOverviewAlerts(true);
      return false;
    }
    try {
      storageOK = storageWrite(STORAGE_KEY, JSON.stringify(state));
      if (storageOK && !skipCloud && window.HLCloud) window.HLCloud.notifyChanged();
    } catch (err) {
      storageOK = false;
      console.error(err);
    }
    updateSaveChip();
    refreshOverviewAlerts(true);
    return storageOK;
  }

  function storageEngineLabel() {
    const info = window.HLStorage && window.HLStorage.getEngineInfo ? window.HLStorage.getEngineInfo() : null;
    return info && info.idbAvailable ? 'IndexedDB · Offline ready' : 'Browser storage';
  }
  function blockIfRecoveryNeeded() {
    if (!storageLoadError) return false;
    showToast('Saved data could not be read. Download the original data and restore a valid backup before editing.', { error: true });
    return true;
  }
  function cloudStatusValClass(cls) {
    if (cls === 'error') return 'val-bad';
    if (cls === 'offline' || cls === 'syncing') return 'val-warn';
    return 'val-ok';
  }
  function updateSaveChip() {
    const cloudOn = !!(window.HLCloud && window.HLCloud.isConnected());
    document.querySelectorAll('.js-cloud-status-text').forEach((e) => {
      e.textContent = cloudOn && cloudStatus.text ? cloudStatus.text : 'Connected';
    });
    document.querySelectorAll('.js-cloud-status').forEach((e) => {
      e.classList.remove('val-ok', 'val-warn', 'val-bad');
      e.classList.add(cloudStatusValClass(cloudStatus.cls));
    });
  }

  function ensurePeriod(key) {
    if (!state.periods[key]) state.periods[key] = { entries: {} };
    if (!state.periods[key].entries) state.periods[key].entries = {};
    return state.periods[key];
  }
  /* A period is one full calendar month: from the start date up to the day before the same date next month
     (e.g. 1 Feb – 28 Feb, 15 Jan – 14 Feb), so its length is 28, 29, 30 or 31 automatically. */
  const periodLen = (key = state.currentPeriod) => Math.round((dateFromKey(addMonths(key, 1)) - dateFromKey(key)) / 864e5);
  const periodDays = (key = state.currentPeriod) => {
    const len = periodLen(key);
    const [y, m, d] = key.split('-').map(Number);
    return Array.from({ length: len }, (_, i) => dateKey(new Date(y, m - 1, d + i)));
  };
  const periodEnd = (key = state.currentPeriod) => addDays(key, periodLen(key) - 1);
  function periodLabel(key = state.currentPeriod) {
    return `${fmtDate(key)} – ${fmtDate(periodEnd(key), { day: 'numeric', month: 'short', year: 'numeric' })}`;
  }

  function getEntry(date, key = state.currentPeriod) {
    const e = ensurePeriod(key).entries[date] || {};
    const withdrawals = normalizeWithdrawals(e, state.members);
    return {
      meals: e.meals || {}, deposits: e.deposits || {}, extra: nonNegative(e.extra),
      expense: nonNegative(e.expense), withdrawals, cashTaken: sumWithdrawals(withdrawals)
    };
  }

  function entryHasActivity(entry) {
    return Object.keys(entry.meals || {}).length || Object.keys(entry.deposits || {}).length ||
      nonNegative(entry.extra) > 0 || nonNegative(entry.expense) > 0 ||
      (Array.isArray(entry.withdrawals) && entry.withdrawals.some((w) => nonNegative(w.amount) > 0));
  }

  function setEntryValue(date, kind, memberId, value) {
    if (storageLoadError) return;
    const period = ensurePeriod(state.currentPeriod);
    if (!period.entries[date]) period.entries[date] = { meals: {}, deposits: {}, extra: 0, expense: 0, withdrawals: [] };
    const entry = period.entries[date];
    const n = nonNegative(value);
    if (kind === 'meal' || kind === 'deposit') {
      const bag = kind === 'meal' ? 'meals' : 'deposits';
      if (!entry[bag]) entry[bag] = {};
      if (n) entry[bag][memberId] = n; else delete entry[bag][memberId];
    } else if (kind === 'extra' || kind === 'expense') {
      entry[kind] = n;
    }
    if (!entryHasActivity(entry)) delete period.entries[date];
  }

  function setEntryWithdrawals(date, withdrawals) {
    if (storageLoadError) return;
    const period = ensurePeriod(state.currentPeriod);
    if (!period.entries[date]) period.entries[date] = { meals: {}, deposits: {}, extra: 0, expense: 0, withdrawals: [] };
    const entry = period.entries[date];
    entry.withdrawals = normalizeWithdrawals({ withdrawals }, state.members);
    if (!entryHasActivity(entry)) delete period.entries[date];
  }

  function calc(key = state.currentPeriod) {
    const days = periodDays(key);
    const periodEntries = ensurePeriod(key).entries;
    const memberTotals = Object.fromEntries(state.members.map((m) => [m.id, { meals: 0, deposits: 0, cashTaken: 0, netPaid: 0, cost: 0, balance: 0 }]));
    const daily = [];
    let totalMeals = 0, totalDeposits = 0, totalExtra = 0, totalExpense = 0, totalCashTaken = 0, running = 0;
    for (const date of days) {
      const raw = periodEntries[date];
      if (!raw) {
        daily.push({ date, meals: 0, deposits: 0, extra: 0, expense: 0, cashTaken: 0, withdrawals: [], balance: running, hasActivity: false });
        continue;
      }
      const e = getEntry(date, key);
      let meals = 0, memberDep = 0;
      for (const m of state.members) {
        const meal = nonNegative(e.meals[m.id]);
        const dep = nonNegative(e.deposits[m.id]);
        meals += meal; memberDep += dep;
        memberTotals[m.id].meals += meal;
        memberTotals[m.id].deposits += dep;
      }
      meals = round3(meals);
      const deposits = round3(memberDep + e.extra);
      totalMeals += meals; totalDeposits += deposits; totalExtra += e.extra; totalExpense += e.expense; totalCashTaken += e.cashTaken;
      for (const withdrawal of e.withdrawals) {
        if (withdrawal.takenBy && memberTotals[withdrawal.takenBy]) memberTotals[withdrawal.takenBy].cashTaken += withdrawal.amount;
      }
      running = round3(running + deposits - e.expense - e.cashTaken);
      daily.push({ date, meals, deposits, extra: e.extra, expense: e.expense, cashTaken: e.cashTaken, withdrawals: e.withdrawals, balance: running, hasActivity: meals > 0 || deposits > 0 || e.expense > 0 || e.cashTaken > 0 });
    }
    totalMeals = round3(totalMeals); totalDeposits = round3(totalDeposits);
    totalExtra = round3(totalExtra); totalExpense = round3(totalExpense); totalCashTaken = round3(totalCashTaken);
    let totalMemberCashTaken = 0;
    for (const m of state.members) {
      memberTotals[m.id].meals = round3(memberTotals[m.id].meals);
      memberTotals[m.id].deposits = round3(memberTotals[m.id].deposits);
      memberTotals[m.id].cashTaken = round3(memberTotals[m.id].cashTaken);
      totalMemberCashTaken += memberTotals[m.id].cashTaken;
    }
    const sharedCashTaken = round3(Math.max(0, totalCashTaken - totalMemberCashTaken));
    const mealRate = totalMeals > 0 ? totalExpense / totalMeals : 0;
    let owingCount = 0, creditCount = 0, owingTotal = 0, creditTotal = 0, totalCost = 0;
    for (const m of state.members) {
      const t = memberTotals[m.id];
      t.netPaid = round3(t.deposits - t.cashTaken);
      t.cost = t.meals * mealRate;
      t.balance = t.netPaid - t.cost;
      totalCost += t.cost;
      t.balance = round3(t.balance);
      const b = round2(t.balance);
      if (b < 0) { owingCount++; owingTotal += -b; } else if (b > 0) { creditCount++; creditTotal += b; }
    }
    return {
      days, daily, memberTotals, totalMeals, totalDeposits, totalExtra, totalExpense, totalCashTaken, sharedCashTaken, totalCost: round3(totalCost), mealRate,
      balanceInHand: round3(totalDeposits - totalExpense - totalCashTaken),
      activeDays: daily.filter((d) => d.hasActivity).length,
      owingCount, creditCount, owingTotal: round2(owingTotal), creditTotal: round2(creditTotal),
      settledCount: state.members.length - owingCount - creditCount
    };
  }

  const countEntries = () => Object.values(state.periods).reduce((n, p) => n + Object.keys(p.entries || {}).length, 0);

  /* ---------------- Formatting ---------------- */
  const MONEY_FMT_PLAIN = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const MONEY_FMT_FIXED = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const NUM_FMT = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 });
  function money(value, fixed = false) {
    const n = round2(value);
    const s = (fixed ? MONEY_FMT_FIXED : MONEY_FMT_PLAIN).format(Math.abs(n));
    return `${n < 0 ? '−' : ''}৳${s}`;
  }
  function signedMoney(value, fixed = false) {
    const n = round2(value);
    if (n > 0) return `+${money(n, fixed)}`;
    return money(n, fixed);
  }
  function previousBalanceDisplay(s, periodKey = state.currentPeriod) {
    if (window.HLBalanceUtils && typeof window.HLBalanceUtils.resolvePreviousBalanceInfo === 'function') {
      return window.HLBalanceUtils.resolvePreviousBalanceInfo(s, periodKey, balancePrevMap, { formatDate: (d) => fmtDate(d) });
    }
    return { hasPrevious: false, previous: 0, current: round2(s.balanceInHand), delta: 0, contextLabel: 'No cash entries yet', source: 'empty' };
  }
  const num = (v) => NUM_FMT.format(Number(v || 0));
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const balClass = (b) => { const r = round2(b); return r < 0 ? 'neg' : r > 0 ? 'pos' : 'zero'; };
  function statusFor(balance) {
    const b = round2(balance);
    if (b < 0) return { label: 'Due to mess', cls: 'owing' };
    if (b > 0) return { label: 'Credit with mess', cls: 'credit' };
    return { label: 'Settled', cls: 'settled' };
  }
  const dayLabel = (date) => fmtDate(date, { weekday: 'short', day: 'numeric', month: 'short' });

  /* ---------------- Clipboard & Toast / confirm ---------------- */
  async function copyText(text) {
    try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; } } catch (e) { /* fall through */ }
    const ta = document.createElement('textarea');
    ta.value = text; ta.className = 'clipboard-helper'; ta.setAttribute('aria-hidden', 'true');
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }

  function showToast(message, opts = {}) {
    const t = $('#toast'), btn = $('#toast-action');
    $('#toast-text').textContent = message;
    t.classList.toggle('error', !!opts.error);
    undoFn = opts.action ? opts.action.fn : null;
    btn.hidden = !opts.action;
    if (opts.action) btn.textContent = opts.action.label;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), opts.duration || (opts.action ? 8000 : opts.error ? 5000 : 2800));
  }
  $('#toast-action').addEventListener('click', () => { const fn = undoFn; undoFn = null; $('#toast').classList.remove('show'); if (fn) fn(); });

  function resetDialogState(dialog) {
    if (!dialog) return;
    cancelSmoothResize(dialog);
    dialog.classList.remove('is-closing');
    delete dialog.dataset.closing;
  }

  function closeDialogSmooth(dialog, returnValue) {
    if (!dialog || !dialog.open) return;
    cancelSmoothResize(dialog);
    if (prefersReducedMotion()) {
      dialog.close(returnValue);
      return;
    }
    if (dialog.dataset.closing === '1') return;
    dialog.dataset.closing = '1';
    dialog.classList.add('is-closing');
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resetDialogState(dialog);
      if (dialog.open) dialog.close(returnValue);
    };
    dialog.addEventListener('animationend', (ev) => {
      if (ev.target === dialog) finish();
    }, { once: true });
    setTimeout(finish, 230);
  }

  function askConfirm({ title, message, confirmLabel = 'Confirm', confirmIcon = '', iconOnlyConfirm = false, danger = false, confirmationText = '', confirmationPrompt = 'Type the requested text to confirm.', confirmationPromptHtml = '', extraAction = null, altLabel = '' }) {
    return new Promise((resolve) => {
      $('#confirm-title').textContent = title;
      $('#confirm-text').textContent = message;
      const ok = $('#confirm-ok');
      const extra = $('#confirm-extra');
      const typeWrap = $('#confirm-type-wrap');
      const typeInput = $('#confirm-type-input');
      const requiredText = String(confirmationText || '').trim();
      const normalizeConfirmation = (value) => String(value || '').trim().toLocaleLowerCase();
      const matches = () => !requiredText || normalizeConfirmation(typeInput.value) === normalizeConfirmation(requiredText);

      if (iconOnlyConfirm && confirmIcon) {
        ok.innerHTML = icon(confirmIcon);
        ok.setAttribute('aria-label', confirmLabel);
        ok.setAttribute('title', confirmLabel);
        ok.className = `btn btn-icon ${danger ? 'btn-danger' : 'btn-primary'}`;
      } else {
        ok.innerHTML = `${confirmIcon ? icon(confirmIcon) : ''}${esc(confirmLabel)}`;
        ok.removeAttribute('aria-label');
        ok.removeAttribute('title');
        ok.className = `btn ${danger ? 'btn-danger' : 'btn-primary'}`;
      }

      if (extra) {
        if (altLabel) {
          extra.hidden = false; extra.innerHTML = esc(altLabel);
          extra.onclick = () => closeDialogSmooth(confirmDialog, 'alt');
        } else if (extraAction && extraAction.label && typeof extraAction.fn === 'function') {
          const defaultHtml = `${extraAction.icon ? icon(extraAction.icon) : ''}${esc(extraAction.label)}`;
          extra.hidden = false;
          extra.innerHTML = defaultHtml;
          extra.onclick = () => {
            extraAction.fn();
            extra.innerHTML = `${extraAction.icon ? icon(extraAction.icon) : ''}Backup saved`;
            setTimeout(() => { if (confirmDialog.open) extra.innerHTML = defaultHtml; }, 2000);
          };
        } else {
          extra.hidden = true;
          extra.innerHTML = '';
          extra.onclick = null;
        }
      }

      let copyTimer = 0;

      const performCopyAndFill = async (ev) => {
        if (ev) { ev.preventDefault(); ev.stopPropagation(); }
        if (!requiredText) return;
        await copyText(requiredText);
        showToast(`Copied "${requiredText}" to clipboard.`);
      };

      typeWrap.hidden = !requiredText;
      typeInput.value = '';
      if (confirmationPromptHtml) $('#confirm-type-label').innerHTML = confirmationPromptHtml;
      else $('#confirm-type-label').textContent = confirmationPrompt;

      const phraseBadge = $('#confirm-type-label strong');
      if (phraseBadge && requiredText) {
        phraseBadge.classList.add('confirm-copy-badge');
        phraseBadge.setAttribute('title', `Click to copy "${requiredText}"`);
        phraseBadge.onclick = performCopyAndFill;
      }

      ok.disabled = !!requiredText;
      typeInput.oninput = () => { ok.disabled = !matches(); };
      typeInput.onkeydown = (event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        if (matches() && !ok.disabled) ok.click();
      };

      confirmDialog.returnValue = '';
      confirmDialog.addEventListener('close', () => {
        clearTimeout(copyTimer);
        const accepted = confirmDialog.returnValue === 'ok' && matches();
        typeInput.oninput = null;
        typeInput.onkeydown = null;
        typeInput.value = '';
        if (extra) extra.onclick = null;
        const phrase = $('#confirm-type-label strong');
        if (phrase) {
          phrase.onclick = null;
          phrase.classList.remove('confirm-copy-badge');
        }
        resolve(confirmDialog.returnValue === 'alt' ? 'alt' : accepted);
      }, { once: true });
      resetDialogState(confirmDialog);
      confirmDialog.showModal();
      if (requiredText) requestAnimationFrame(() => typeInput.focus());
    });
  }

  /* ---------------- Overview ---------------- */
  function niceMax(max) {
    const raw = max / 4;
    const pow = 10 ** Math.floor(Math.log10(raw));
    return ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((m) => m * pow >= raw) || 10) * pow * 4;
  }
  const compact = (v) => (v >= 1000 ? `${+(v / 1000).toFixed(1)}k` : String(Math.round(v)));
  const responsiveLabel = (full, short) => `<span class="label-full">${full}</span><span class="label-short">${short}</span>`;

  function chartBarClass(value, max) {
    const pct = Math.max(0, Math.min(100, Math.round((value / max) * 100)));
    return `bar-height-${pct}`;
  }

  function chartReadoutHtml(d, idx = 0, total = 0) {
    if (!d) return '<div class="chart-readout-empty">Select a day to inspect daily cash flow</div>';
    const isToday = d.date === todayKey();
    return `<div class="chart-readout-main"><strong class="chart-readout-date" data-chart-field="date">${esc(fmtDate(d.date, { weekday: 'short', day: 'numeric', month: 'short' }))}</strong><div class="chart-readout-metrics"><span class="chart-readout-metric"><span class="crm-label">Deposits</span><b data-chart-field="deposits">${money(d.deposits)}</b></span><span class="chart-readout-metric"><span class="crm-label">Expense</span><b data-chart-field="expense">${money(d.expense)}</b></span><span class="chart-readout-metric"><span class="crm-label">Withdrawals</span><b data-chart-field="cashTaken">${money(d.cashTaken)}</b></span><span class="chart-readout-metric"><span class="crm-label">In hand</span><b data-chart-field="balance" class="${d.balance < 0 ? 'neg' : ''}">${money(d.balance)}</b></span></div></div><div class="chart-readout-actions"><button type="button" class="icon-btn chart-step-btn" data-chart-step="-1" aria-label="Previous day" ${idx <= 0 ? 'disabled' : ''}>${icon('chevL')}</button><button type="button" class="btn btn-quiet btn-sm chart-today-btn${isToday ? ' is-active' : ''}" data-action="chart-today" aria-pressed="${isToday}" title="Jump to today on the cash flow chart">Today</button><button type="button" class="icon-btn chart-step-btn" data-chart-step="1" aria-label="Next day" ${idx >= total - 1 ? 'disabled' : ''}>${icon('chevR')}</button><button type="button" class="btn btn-quiet btn-sm chart-edit-btn" data-action="edit-day" data-date="${d.date}">Edit day</button></div>`;
  }

  function chartEmptyReadoutHtml(hasToday) {
    return `<div class="chart-readout-empty">No deposits, expenses, or withdrawals recorded yet</div>${hasToday ? '' : '<div class="chart-readout-actions"><button type="button" class="btn btn-quiet btn-sm chart-today-btn" data-action="chart-today" aria-pressed="false" title="Jump to today on the cash flow chart">Today</button></div>'}`;
  }

  function chartModel(s) {
    const has = s.totalDeposits > 0 || s.totalExpense > 0 || s.totalCashTaken > 0;
    const activeDay = (activeChartDate && s.daily.find((d) => d.date === activeChartDate))
      || [...s.daily].reverse().find((d) => d.hasActivity)
      || s.daily[0];
    activeChartDate = activeDay ? activeDay.date : null;
    const activeIdx = activeDay ? s.daily.indexOf(activeDay) : 0;
    const hasToday = s.days.includes(todayKey());
    const max = niceMax(Math.max(100, ...s.daily.map((d) => Math.max(d.deposits, d.expense, d.cashTaken))));
    return { has, activeDay, activeIdx, hasToday, max };
  }

  function chartBarColHtml(d, i, total, max) {
    const label = i % 5 === 0 || i === total - 1 ? String(Number(d.date.slice(8))) : '';
    const activeCls = d.date === activeChartDate ? ' is-active' : '';
    return `<div class="col${activeCls}" data-chart-date="${d.date}"><i class="${chartBarClass(d.deposits, max)}"></i><i class="exp ${chartBarClass(d.expense, max)}"></i><i class="taken ${chartBarClass(d.cashTaken, max)}"></i><em>${label}</em></div>`;
  }

  function chartBarsHtml(s, max) {
    return s.daily.map((d, i) => chartBarColHtml(d, i, s.daily.length, max)).join('');
  }

  function chartHtml(s) {
    const { has, activeDay, activeIdx, hasToday, max } = chartModel(s);
    const lines = [0, 1, 2, 3, 4].map((i) => `<div class="gridline gridline-${i}"><span data-gridline-val="${i}">${compact(max * (1 - i / 4))}</span></div>`).join('');
    const cols = chartBarsHtml(s, max);
    const instantChart = !has || prefersReducedMotion() || typeof IntersectionObserver === 'undefined';
    return `<div class="chart${instantChart ? ' is-inview' : ''}" id="cash-flow-chart"><div class="chart-lines" id="chart-lines">${lines}</div><div class="bars" id="cash-flow-bars">${cols}</div><div class="chart-empty" id="chart-empty"${has ? ' hidden' : ''}>No cash flow recorded for this period</div></div><div class="chart-readout" id="chart-readout" aria-live="polite">${has ? chartReadoutHtml(activeDay, activeIdx, s.daily.length) : chartEmptyReadoutHtml(hasToday)}</div>`;
  }

  function overviewAlertsHtml(s) {
    const alerts = [];
    if (storageLoadError) alerts.push(`<div class="alert bad">${icon('alert')}<div class="grow"><b>Saved data could not be read.</b> The original data has been left untouched. Download a copy before restoring a valid backup or erasing the ledger.</div><button class="btn btn-sm btn-quiet" data-action="download-recovery-copy">Download original data</button></div>`);
    else if (!storageOK) alerts.push(`<div class="alert bad">${icon('alert')}<div class="grow"><b>Changes can’t be saved in this browser.</b> Download a backup now so you don’t lose work.</div><button class="btn btn-sm btn-quiet" data-action="export-backup">Download backup</button></div>`);
    if (s.totalExpense > 0 && s.totalMeals === 0) alerts.push(`<div class="alert warn">${icon('alert')}<div class="grow"><b>Expenses are recorded but no meals are.</b> Enter meal counts so the meal rate and member costs can be calculated.</div><button class="btn btn-sm btn-quiet" data-action="go-log">Open daily log</button></div>`);
    const cloudOnNow = !!(window.HLCloud && window.HLCloud.isConnected());
    if (cloudOnNow) {
      const pending = window.HLCloud.pendingCount();
      const isBrowserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      if (pending > 0 && cloudStatus.cls === 'offline' && isBrowserOffline) {
        alerts.push(`<div class="alert info">${icon('info')}<div class="grow"><b>${pending} change${pending === 1 ? '' : 's'} not in the cloud yet.</b> They’re safe on this device and will upload automatically when you’re back online.</div></div>`);
      } else if (cloudStatus.cls === 'error' && cloudStatus.text && cloudStatus.text !== 'Saved data needs recovery' && cloudStatus.text !== 'Cloud error — will retry') {
        if (cloudStatus.text === 'Session expired — reconnect') {
          alerts.push(`<div class="alert warn">${icon('alert')}<div class="grow"><b>Cloud sync session expired.</b> Reconnect in Settings to resume automatic syncing.</div><button class="btn btn-sm btn-quiet" data-action="go-settings">Open settings</button></div>`);
        } else {
          alerts.push(`<div class="alert warn">${icon('alert')}<div class="grow"><b>${esc(cloudStatus.text)}.</b>${pending > 0 ? ` ${pending} change${pending === 1 ? '' : 's'} waiting to upload.` : ''}</div><button class="btn btn-sm btn-quiet" data-action="supabase-sync">Sync now</button></div>`);
        }
      }
    }
    return alerts.join('');
  }

  function refreshOverviewAlerts(animate = true) {
    if (activePage !== 'overview') return;
    const alertsEl = $('#ov-alerts');
    if (!alertsEl) return;
    const alertsHtml = overviewAlertsHtml(calc());
    setHtmlChanged(alertsEl, alertsHtml, 'sig', alertsHtml, animate && !!alertsHtml);
  }

  function overviewStarterHtml(entriesHere) {
    if (entriesHere !== 0) return '';
    return `<section class="panel"><div class="panel-head"><div><h2>Get started</h2><p>Three quick steps to set up this period.</p></div></div><div class="start-steps">
      <div class="start-step"><b>1. Check your members</b><p><span id="ov-starter-members">${state.members.length} ${state.members.length === 1 ? 'member is' : 'members are'}</span> set up. Rename, add or remove anyone.</p><button class="btn btn-quiet btn-sm" data-action="go-members">${icon('members')}Review members</button></div>
      <div class="start-step"><b>2. Restore a saved backup</b><p>Already downloaded a backup (.json)? Restore your members and records here.</p><button class="btn btn-quiet btn-sm" data-action="import-backup">${icon('upload')}Restore from backup</button></div>
      <div class="start-step"><b>3. Record the first day</b><p>Enter meals, deposits and the kitchen expense for <span id="ov-starter-date">${esc(fmtDate(defaultEntryDate()))}</span>.</p><button class="btn btn-primary btn-sm" data-action="quick-add">${icon('plus')}Record entry</button></div></div></section>`;
  }

  function overviewRowsHtml(s) {
    const memberRows = state.members.map((m) => {
      const t = s.memberTotals[m.id], st = statusFor(t.balance);
      return `<tr data-stmt-member="${esc(m.id)}"><td data-stmt-col="name">${esc(m.name)}</td><td class="num" data-label="Meals" data-stmt-col="meals">${num(t.meals)}</td><td class="num" data-label="Gross deposited" data-stmt-col="deposits">${money(t.deposits)}</td><td class="num" data-label="Cash withdrawn" data-stmt-col="cashTaken">${money(t.cashTaken)}</td><td class="num ${balClass(t.netPaid)}" data-label="Net paid"><strong data-stmt-col="netPaid">${money(t.netPaid, true)}</strong></td><td class="num" data-label="Meal cost" data-stmt-col="cost">${money(t.cost, true)}</td><td class="num ${balClass(t.balance)}" data-label="After meal cost" data-stmt-col="balance">${money(t.balance, true)}</td><td data-label="Status"><span class="pill ${st.cls}" data-stmt-col="status">${st.label}</span></td></tr>`;
    }).join('');
    const extraNet = s.totalExtra - s.sharedCashTaken;
    const extraRow = `<tr data-stmt-extra="1"><td>Extra (shared pool)</td><td class="num" data-label="Meals">—</td><td class="num" data-label="Gross deposits" data-stmt-extra-col="deposits">${money(s.totalExtra)}</td><td class="num" data-label="Cash withdrawn" data-stmt-extra-col="cashTaken">${money(s.sharedCashTaken)}</td><td class="num ${balClass(extraNet)}" data-label="Net paid"><strong data-stmt-extra-col="netPaid">${money(extraNet, true)}</strong></td><td class="num" data-label="Meal cost">${money(0)}</td><td class="num ${balClass(extraNet)}" data-label="After meal cost" data-stmt-extra-col="balance">${money(extraNet, true)}</td><td data-label="Status"><span class="pill shared">Shared pool</span></td></tr>`;
    return memberRows + extraRow;
  }

  function overviewFootSummaryHtml(s) {
    if (!s.owingCount && !s.creditCount) {
      return `<span class="status-segment"><b>All member balances are settled</b></span><span class="status-segment">${s.settledCount} settled</span>`;
    }
    return `${s.owingCount ? `<span class="status-segment"><b class="neg">${s.owingCount} ${s.owingCount === 1 ? 'owes' : 'owe'} ${money(s.owingTotal, true)}</b></span>` : ''}${s.creditCount ? `<span class="status-segment"><b class="pos">${s.creditCount} in credit by ${money(s.creditTotal, true)}</b></span>` : ''}<span class="status-segment">${s.settledCount} settled</span>`;
  }

  function renderOverview() {
    const s = calc();
    const entriesHere = Object.keys(ensurePeriod(state.currentPeriod).entries).length;
    const alertsHtml = overviewAlertsHtml(s);
    const starterHtml = overviewStarterHtml(entriesHere);
    const footSummaryHtml = overviewFootSummaryHtml(s);
    const totalNetPaid = round3(s.totalDeposits - s.totalCashTaken);
    const totalNet = s.totalDeposits - s.totalCost - s.totalCashTaken;
    const balInfo = previousBalanceDisplay(s);
    const prevLabelText = balInfo.hasPrevious ? `Previous · ${balInfo.contextLabel}` : balInfo.contextLabel;
    const prevValText = balInfo.hasPrevious ? money(balInfo.previous) : '—';
    const deltaText = balInfo.hasPrevious ? signedMoney(balInfo.delta) : '';

    root.innerHTML = `
      <section class="page-heading"><div><h1>Overview</h1><p><span id="ov-period-label">${periodLabel()}</span>. Who owes what, where the money went, and what’s left in hand.</p></div>
        <div class="heading-actions"><button class="btn btn-quiet" data-action="copy-summary" title="Click to copy · Hold or right-click to share">${icon('copy')}Copy summary</button><button class="btn btn-quiet" data-action="export-pdf" title="Click to download · Hold or right-click to share">${icon('download')}Download PDF</button></div></section>
      <div id="ov-alerts">${alertsHtml}</div>
      <section class="summary-strip balance-summary card balance-${s.balanceInHand < 0 ? 'negative' : s.balanceInHand > 0 ? 'positive' : 'zero'}" id="ov-balance-card" aria-label="Balance in hand">
        <div class="balance-card-copy">
          <strong>Balance in hand</strong>
          <span>${responsiveLabel('Gross deposits', 'Deposits')} − expense − withdrawals</span>
          <span class="balance-warning" id="ov-balance-warn"${s.balanceInHand < 0 ? '' : ' hidden'}>${icon('alert')}Cash in hand is below zero</span>
        </div>
        <div class="balance-figures">
          <div class="balance-prev-col" id="ov-balance-prev-col">
            <span class="balance-col-label" id="ov-balance-prev-label">${esc(prevLabelText)}</span>
            <div class="balance-prev-row">
              <strong class="balance-prev-val" id="ov-balance-prev-val">${prevValText}</strong>
              <span class="balance-delta ${balClass(balInfo.delta)}" id="ov-balance-delta"${deltaText ? '' : ' hidden'}>${deltaText}</span>
            </div>
          </div>
          <div class="balance-now-col">
            <span class="balance-col-label">Current in hand</span>
            <strong class="summary-strip-value ${s.balanceInHand < 0 ? 'neg' : ''}" id="ov-balance-val">${money(s.balanceInHand)}</strong>
          </div>
        </div>
        <button type="button" class="btn btn-quiet btn-sm balance-history-btn" id="ov-balance-history-btn" data-action="open-balance-history" title="View old Balance in hand changes, daily ledger, and past periods">${icon('history')}<span>Old records</span></button>
      </section>
      <section class="kpi-grid" aria-label="Period financial summary">
        <article class="kpi"><div class="kpi-label">Meal rate</div><div class="kpi-value" id="ov-kpi-rate-val">${money(s.mealRate, true)}</div><div class="kpi-foot" id="ov-kpi-rate-foot">${num(s.totalMeals)} ${s.totalMeals === 1 ? 'meal' : 'meals'} · ${state.members.length} ${state.members.length === 1 ? 'member' : 'members'}</div></article>
        <article class="kpi"><div class="kpi-label">Total expense</div><div class="kpi-value" id="ov-kpi-exp-val">${money(s.totalExpense)}</div><div class="kpi-foot" id="ov-kpi-exp-foot">${money(s.totalExpense / s.days.length)} per day</div></article>
        <article class="kpi"><div class="kpi-label">Net deposits</div><div class="kpi-value" id="ov-kpi-dep-val">${money(totalNetPaid)}</div><div class="kpi-foot" id="ov-kpi-dep-foot">${s.totalCashTaken > 0 ? `${money(s.totalDeposits)} gross − ${money(s.totalCashTaken)} taken` : 'After withdrawals'}</div></article>
        <article class="kpi"><div class="kpi-label">Cash withdrawn</div><div class="kpi-value" id="ov-kpi-wd-val">${money(s.totalCashTaken)}</div><div class="kpi-foot" id="ov-kpi-wd-foot">${money(s.sharedCashTaken)} shared / other</div></article>
      </section>
      <div id="ov-starter">${starterHtml}</div>
      <section class="panel">
        <div class="panel-head stmt-panel-head"><h2>Member statement</h2><button class="link-btn" data-action="go-members">Manage members</button><p class="stmt-formula"><span>Net paid = ${responsiveLabel('gross deposits', 'deposits')} − personal withdrawals.</span> <span>Remaining balance = net paid − meal cost.</span></p></div>
        <div class="table-scroll"><table class="stmt">
          <thead><tr><th>Member</th><th class="num">Meals</th><th class="num">Gross deposits</th><th class="num">Cash withdrawn</th><th class="num">Net paid</th><th class="num">Meal cost</th><th class="num">After meal cost</th><th>Status</th></tr></thead>
          <tbody id="ov-stmt-body">${overviewRowsHtml(s)}</tbody>
          <tfoot id="ov-stmt-foot"><tr><td>Total</td><td class="num" data-label="Meals" data-stmt-foot-col="meals">${num(s.totalMeals)}</td><td class="num" data-label="Gross deposits" data-stmt-foot-col="deposits">${money(s.totalDeposits)}</td><td class="num" data-label="Cash withdrawn" data-stmt-foot-col="cashTaken">${money(s.totalCashTaken)}</td><td class="num ${balClass(totalNetPaid)}" data-label="Net paid"><strong data-stmt-foot-col="netPaid">${money(totalNetPaid, true)}</strong></td><td class="num" data-label="Meal cost" data-stmt-foot-col="cost">${money(s.totalCost, true)}</td><td class="num ${balClass(totalNet)}" data-label="After meal cost" data-stmt-foot-col="balance">${money(totalNet, true)}</td><td data-label="Status">—</td></tr></tfoot>
        </table></div>
        <div class="panel-foot"><span class="panel-foot-summary" id="ov-stmt-foot-summary">${footSummaryHtml}</span></div>
      </section>
      <section class="panel"><div class="panel-head cash-flow-head"><div><h2>Cash flow</h2><p>${responsiveLabel('Gross deposits', 'Deposits')}, kitchen expense and withdrawals</p></div><div class="legend"><span><i></i>${responsiveLabel('Gross deposits', 'Deposits')}</span><span><i class="exp"></i>Expense</span><span><i class="taken"></i>Withdrawals</span></div></div>${chartHtml(s)}</section>`;
    const alertsEl = $('#ov-alerts');
    if (alertsEl) alertsEl.dataset.sig = alertsHtml;
    const starterEl = $('#ov-starter');
    if (starterEl) starterEl.dataset.sig = entriesHere === 0 ? 'shown' : 'hidden';
    const footSumEl = $('#ov-stmt-foot-summary');
    if (footSumEl) footSumEl.dataset.sig = footSummaryHtml;
    root.dataset.page = 'overview';
  }

  function syncOverviewInPlace(animate = true) {
    const s = calc();
    const entriesHere = Object.keys(ensurePeriod(state.currentPeriod).entries).length;
    setTextChanged($('#ov-period-label'), periodLabel(), animate);

    const alertsHtml = overviewAlertsHtml(s);
    setHtmlChanged($('#ov-alerts'), alertsHtml, 'sig', alertsHtml, animate);

    const balCard = $('#ov-balance-card');
    if (balCard) {
      balCard.classList.remove('balance-negative', 'balance-positive', 'balance-zero');
      balCard.classList.add(`balance-${s.balanceInHand < 0 ? 'negative' : s.balanceInHand > 0 ? 'positive' : 'zero'}`);
    }
    const balWarn = $('#ov-balance-warn');
    if (balWarn) {
      const wasHidden = balWarn.hidden;
      balWarn.hidden = s.balanceInHand >= 0;
      if (wasHidden && !balWarn.hidden && animate) pulseChangedNode(balWarn);
    }
    const balVal = $('#ov-balance-val');
    if (balVal) {
      balVal.classList.toggle('neg', s.balanceInHand < 0);
      setTextChanged(balVal, money(s.balanceInHand), animate);
    }
    const balInfo = previousBalanceDisplay(s);
    setTextChanged($('#ov-balance-prev-label'), balInfo.hasPrevious ? `Previous · ${balInfo.contextLabel}` : balInfo.contextLabel, animate);
    setTextChanged($('#ov-balance-prev-val'), balInfo.hasPrevious ? money(balInfo.previous) : '—', animate);
    const balDeltaEl = $('#ov-balance-delta');
    if (balDeltaEl) {
      const deltaText = balInfo.hasPrevious ? signedMoney(balInfo.delta) : '';
      balDeltaEl.hidden = !deltaText;
      balDeltaEl.className = `balance-delta ${balClass(balInfo.delta)}`;
      if (deltaText) setTextChanged(balDeltaEl, deltaText, animate);
    }

    const totalNetPaid = round3(s.totalDeposits - s.totalCashTaken);
    setTextChanged($('#ov-kpi-rate-val'), money(s.mealRate, true), animate);
    setTextChanged($('#ov-kpi-rate-foot'), `${num(s.totalMeals)} ${s.totalMeals === 1 ? 'meal' : 'meals'} · ${state.members.length} ${state.members.length === 1 ? 'member' : 'members'}`, animate);
    setTextChanged($('#ov-kpi-exp-val'), money(s.totalExpense), animate);
    setTextChanged($('#ov-kpi-exp-foot'), `${money(s.totalExpense / s.days.length)} per day`, animate);
    setTextChanged($('#ov-kpi-dep-val'), money(totalNetPaid), animate);
    setTextChanged($('#ov-kpi-dep-foot'), s.totalCashTaken > 0 ? `${money(s.totalDeposits)} gross − ${money(s.totalCashTaken)} taken` : 'After withdrawals', animate);
    setTextChanged($('#ov-kpi-wd-val'), money(s.totalCashTaken), animate);
    setTextChanged($('#ov-kpi-wd-foot'), `${money(s.sharedCashTaken)} shared / other`, animate);

    const starterEl = $('#ov-starter');
    const starterSig = entriesHere === 0 ? 'shown' : 'hidden';
    if (starterEl) {
      if (starterEl.dataset.sig !== starterSig) {
        setHtmlChanged(starterEl, overviewStarterHtml(entriesHere), 'sig', starterSig, animate);
      } else if (entriesHere === 0) {
        setTextChanged($('#ov-starter-members'), `${state.members.length} ${state.members.length === 1 ? 'member is' : 'members are'}`, animate);
        setTextChanged($('#ov-starter-date'), fmtDate(defaultEntryDate()), animate);
      }
    }

    const tbody = $('#ov-stmt-body');
    if (tbody) {
      const domRows = Array.from(tbody.querySelectorAll('tr[data-stmt-member]'));
      const sameRoster = domRows.length === state.members.length && domRows.every((tr, idx) => tr.dataset.stmtMember === state.members[idx].id);
      if (sameRoster) {
        domRows.forEach((tr, idx) => {
          const m = state.members[idx];
          const t = s.memberTotals[m.id];
          const st = statusFor(t.balance);
          setTextChanged(tr.querySelector('[data-stmt-col="name"]'), m.name, animate);
          setTextChanged(tr.querySelector('[data-stmt-col="meals"]'), num(t.meals), animate);
          setTextChanged(tr.querySelector('[data-stmt-col="deposits"]'), money(t.deposits), animate);
          setTextChanged(tr.querySelector('[data-stmt-col="cashTaken"]'), money(t.cashTaken), animate);
          const netEl = tr.querySelector('[data-stmt-col="netPaid"]');
          if (netEl) {
            netEl.parentElement.className = `num ${balClass(t.netPaid)}`;
            setTextChanged(netEl, money(t.netPaid, true), animate);
          }
          setTextChanged(tr.querySelector('[data-stmt-col="cost"]'), money(t.cost, true), animate);
          const balEl = tr.querySelector('[data-stmt-col="balance"]');
          if (balEl) {
            balEl.className = `num ${balClass(t.balance)}`;
            setTextChanged(balEl, money(t.balance, true), animate);
          }
          const statusEl = tr.querySelector('[data-stmt-col="status"]');
          if (statusEl) {
            statusEl.className = `pill ${st.cls}`;
            setTextChanged(statusEl, st.label, animate);
          }
        });
        const extraRow = tbody.querySelector('tr[data-stmt-extra]');
        if (extraRow) {
          const extraNet = s.totalExtra - s.sharedCashTaken;
          setTextChanged(extraRow.querySelector('[data-stmt-extra-col="deposits"]'), money(s.totalExtra), animate);
          setTextChanged(extraRow.querySelector('[data-stmt-extra-col="cashTaken"]'), money(s.sharedCashTaken), animate);
          const exNetEl = extraRow.querySelector('[data-stmt-extra-col="netPaid"]');
          if (exNetEl) {
            exNetEl.parentElement.className = `num ${balClass(extraNet)}`;
            setTextChanged(exNetEl, money(extraNet, true), animate);
          }
          const exBalEl = extraRow.querySelector('[data-stmt-extra-col="balance"]');
          if (exBalEl) {
            exBalEl.className = `num ${balClass(extraNet)}`;
            setTextChanged(exBalEl, money(extraNet, true), animate);
          }
        }
      } else {
        tbody.innerHTML = overviewRowsHtml(s);
        if (animate) pulseChangedNode(tbody);
      }
    }

    const tfoot = $('#ov-stmt-foot');
    if (tfoot) {
      const totalNetPaid = round3(s.totalDeposits - s.totalCashTaken);
      const totalNet = s.totalDeposits - s.totalCost - s.totalCashTaken;
      setTextChanged(tfoot.querySelector('[data-stmt-foot-col="meals"]'), num(s.totalMeals), animate);
      setTextChanged(tfoot.querySelector('[data-stmt-foot-col="deposits"]'), money(s.totalDeposits), animate);
      setTextChanged(tfoot.querySelector('[data-stmt-foot-col="cashTaken"]'), money(s.totalCashTaken), animate);
      const footNetEl = tfoot.querySelector('[data-stmt-foot-col="netPaid"]');
      if (footNetEl) {
        footNetEl.parentElement.className = `num ${balClass(totalNetPaid)}`;
        setTextChanged(footNetEl, money(totalNetPaid, true), animate);
      }
      setTextChanged(tfoot.querySelector('[data-stmt-foot-col="cost"]'), money(s.totalCost, true), animate);
      const footBalEl = tfoot.querySelector('[data-stmt-foot-col="balance"]');
      if (footBalEl) {
        footBalEl.className = `num ${balClass(totalNet)}`;
        setTextChanged(footBalEl, money(totalNet, true), animate);
      }
    }

    const footSummaryHtml = overviewFootSummaryHtml(s);
    setHtmlChanged($('#ov-stmt-foot-summary'), footSummaryHtml, 'sig', footSummaryHtml, animate);

    const { has, activeDay, activeIdx, hasToday, max } = chartModel(s);
    const chartEl = $('#cash-flow-chart');
    const emptyEl = $('#chart-empty');
    if (emptyEl) emptyEl.hidden = has;
    [0, 1, 2, 3, 4].forEach((i) => {
      setTextChanged(root.querySelector(`[data-gridline-val="${i}"]`), compact(max * (1 - i / 4)), animate);
    });
    const barsEl = $('#cash-flow-bars');
    if (barsEl) {
      const cols = Array.from(barsEl.children);
      const sharedLen = Math.min(cols.length, s.daily.length);
      for (let i = 0; i < sharedLen; i++) {
        const d = s.daily[i];
        const col = cols[i];
        col.dataset.chartDate = d.date;
        col.classList.toggle('is-active', d.date === activeChartDate);
        const bars = col.querySelectorAll('i');
        if (bars[0]) bars[0].className = chartBarClass(d.deposits, max);
        if (bars[1]) bars[1].className = `exp ${chartBarClass(d.expense, max)}`;
        if (bars[2]) bars[2].className = `taken ${chartBarClass(d.cashTaken, max)}`;
        let em = col.querySelector('em');
        const nextEm = i % 5 === 0 || i === s.daily.length - 1 ? String(Number(d.date.slice(8))) : '';
        if (!em) {
          em = document.createElement('em');
          col.appendChild(em);
        }
        if (em.textContent !== nextEm) em.textContent = nextEm;
      }
      while (barsEl.children.length > s.daily.length) {
        barsEl.lastElementChild.remove();
      }
      for (let i = cols.length; i < s.daily.length; i++) {
        barsEl.insertAdjacentHTML('beforeend', chartBarColHtml(s.daily[i], i, s.daily.length, max));
        if (animate && barsEl.lastElementChild) pulseChangedNode(barsEl.lastElementChild);
      }
    }
    if (chartEl && has && !chartEl.classList.contains('is-inview')) observeChartReveal();
    const readout = $('#chart-readout');
    if (readout) {
      if (has) {
        const hasPopulatedReadout = !!readout.querySelector('[data-chart-field="date"]');
        if (hasPopulatedReadout && activeDay) {
          setTextChanged(readout.querySelector('[data-chart-field="date"]'), fmtDate(activeDay.date, { weekday: 'short', day: 'numeric', month: 'short' }), animate);
          setTextChanged(readout.querySelector('[data-chart-field="deposits"]'), money(activeDay.deposits), animate);
          setTextChanged(readout.querySelector('[data-chart-field="expense"]'), money(activeDay.expense), animate);
          setTextChanged(readout.querySelector('[data-chart-field="cashTaken"]'), money(activeDay.cashTaken), animate);
          const chartBalEl = readout.querySelector('[data-chart-field="balance"]');
          if (chartBalEl) {
            chartBalEl.className = activeDay.balance < 0 ? 'neg' : '';
            setTextChanged(chartBalEl, money(activeDay.balance), animate);
          }
          const prevBtn = readout.querySelector('[data-chart-step="-1"]');
          const nextBtn = readout.querySelector('[data-chart-step="1"]');
          const todayBtn = readout.querySelector('[data-action="chart-today"]');
          const editBtn = readout.querySelector('[data-action="edit-day"]');
          const isToday = activeDay.date === todayKey();
          if (prevBtn) prevBtn.disabled = activeIdx <= 0;
          if (nextBtn) nextBtn.disabled = activeIdx >= s.daily.length - 1;
          if (todayBtn) {
            todayBtn.classList.toggle('is-active', isToday);
            todayBtn.setAttribute('aria-pressed', String(isToday));
          }
          if (editBtn) editBtn.dataset.date = activeDay.date;
        } else {
          readout.innerHTML = chartReadoutHtml(activeDay, activeIdx, s.daily.length);
          if (animate) pulseChangedNode(readout);
        }
      } else {
        const nextEmpty = chartEmptyReadoutHtml(hasToday);
        if (readout.querySelector('[data-chart-field="date"]') || readout.innerHTML !== nextEmpty) {
          readout.innerHTML = nextEmpty;
          if (animate) pulseChangedNode(readout);
        }
      }
    }

  }

  /* ---------------- Daily log ---------------- */
  function activeDaysText(s) {
    const todayIdx = s.days.indexOf(todayKey());
    const total = todayIdx >= 0 ? Math.max(todayIdx + 1, s.activeDays) : s.days.length;
    return `${s.activeDays} active of ${total} day${total === 1 ? '' : 's'}`;
  }

  function logCellHtml(kind, date, member, value) {
    const n = nonNegative(value);
    const text = n > 0 ? (kind === 'meal' ? num(n) : money(n)) : '–';
    return `<span class="log-cell-val${kind === 'meal' ? '' : ' money'}${n > 0 ? '' : ' is-empty'}" data-cell="${kind}" data-date="${date}"${member ? ` data-member="${esc(member)}"` : ''}>${text}</span>`;
  }

  const dailyLogColSig = () => state.members.map((m) => m.id).join(',');

  function dailyLogStructureSig(s) {
    const visibleDates = s.days.filter((_, i) => logFilter === 'all' || s.daily[i].hasActivity);
    if (!visibleDates.length) return `empty:${logFilter}`;
    return `${dailyLogColSig()}|${visibleDates.join(',')}`;
  }

  function formatTakerText(withdrawals, memberById) {
    if (!withdrawals || !withdrawals.length) return '–';
    return withdrawals.map((w) => (memberById ? memberById.get(w.takenBy) : state.members.find((m) => m.id === w.takenBy)?.name) || 'Shared / other').join(', ');
  }

  function dailyLogRowHtml(s, i, today = todayKey()) {
    const date = s.days[i];
    const e = getEntry(date), d = s.daily[i];
    const isToday = date === today;
    const meals = state.members.map((m) => `<td>${logCellHtml('meal', date, m.id, e.meals[m.id])}</td>`).join('');
    const deps = state.members.map((m, k) => `<td${k === 0 ? ' class="sep"' : ''}>${logCellHtml('deposit', date, m.id, e.deposits[m.id])}</td>`).join('');
    const dayNet = round2(d.deposits - d.expense - d.cashTaken);
    const showDelta = Math.abs(dayNet) >= 0.01;
    return `<tr class="${isToday ? 'is-today' : ''}" data-row-date="${date}">
      <th class="date-col" scope="row"><div class="date-btn date-static"><b data-date-label>${esc(dayLabel(date))}</b><small><span data-day-num>Day ${i + 1}</span><span class="today" data-today-badge${isToday ? '' : ' hidden'}>Today</span></small></div></th>
      ${meals}<td class="calc"><span data-out="meals" data-date="${date}">${d.meals ? num(d.meals) : '–'}</span></td>
      ${deps}<td>${logCellHtml('extra', date, null, e.extra)}</td>
      <td class="calc"><span data-out="deposits" data-date="${date}">${d.deposits ? money(d.deposits) : '–'}</span></td>
      <td class="sep">${logCellHtml('expense', date, null, e.expense)}</td>
      <td class="calc cash-taken-cell"><div class="cash-taken-view"><span data-out="cashTaken" data-date="${date}">${d.cashTaken ? money(d.cashTaken) : '–'}</span><small data-wd-count="${date}"${e.withdrawals.length ? '' : ' hidden'}>${e.withdrawals.length ? `${e.withdrawals.length} record${e.withdrawals.length === 1 ? '' : 's'}` : ''}</small></div></td>
      <td class="taken-by" data-taker="${date}">${esc(formatTakerText(e.withdrawals))}</td>
      <td class="bal ${d.balance < 0 ? 'negative' : ''}"><div class="bal-view"><span data-out="balance" data-date="${date}">${d.hasActivity ? money(d.balance) : '–'}</span><small class="bal-delta ${balClass(dayNet)}" data-out-delta="${date}"${showDelta ? '' : ' hidden'}>${showDelta ? signedMoney(dayNet) : ''}</small></div></td></tr>`;
  }

  function makeDailyLogRow(s, i, today = todayKey()) {
    const tpl = document.createElement('template');
    tpl.innerHTML = dailyLogRowHtml(s, i, today);
    return tpl.content.firstElementChild;
  }

  function updateDailyLogRowInPlace(tr, s, dayIdx, memberById, today, animate) {
    const date = s.days[dayIdx];
    const e = getEntry(date);
    const d = s.daily[dayIdx];
    const isToday = date === today;

    tr.dataset.rowDate = date;
    tr.classList.toggle('is-today', isToday);
    setTextChanged(tr.querySelector('[data-date-label]'), dayLabel(date), animate);
    setTextChanged(tr.querySelector('[data-day-num]'), `Day ${dayIdx + 1}`, animate);
    const todayBadge = tr.querySelector('[data-today-badge]');
    if (todayBadge) {
      const wasHidden = todayBadge.hidden;
      todayBadge.hidden = !isToday;
      if (wasHidden && isToday && animate) pulseChangedNode(todayBadge);
    }

    tr.querySelectorAll('[data-cell]').forEach((cell) => {
      const kind = cell.dataset.cell;
      const memberId = cell.dataset.member || '';
      cell.dataset.date = date;
      const rawVal = kind === 'meal' ? e.meals[memberId]
        : kind === 'deposit' ? e.deposits[memberId]
        : e[kind];
      const n = nonNegative(rawVal);
      const nextText = n > 0 ? (kind === 'meal' ? num(n) : money(n)) : '–';
      cell.classList.toggle('is-empty', n <= 0);
      setTextChanged(cell, nextText, animate);
    });

    const outMeals = tr.querySelector('[data-out="meals"]');
    if (outMeals) {
      outMeals.dataset.date = date;
      setTextChanged(outMeals, d.meals ? num(d.meals) : '–', animate);
    }
    const outDeps = tr.querySelector('[data-out="deposits"]');
    if (outDeps) {
      outDeps.dataset.date = date;
      setTextChanged(outDeps, d.deposits ? money(d.deposits) : '–', animate);
    }
    const outTaken = tr.querySelector('[data-out="cashTaken"]');
    if (outTaken) {
      outTaken.dataset.date = date;
      setTextChanged(outTaken, d.cashTaken ? money(d.cashTaken) : '–', animate);
    }
    const wdCountEl = tr.querySelector('[data-wd-count]');
    if (wdCountEl) {
      wdCountEl.dataset.wdCount = date;
      wdCountEl.hidden = e.withdrawals.length === 0;
      setTextChanged(wdCountEl, e.withdrawals.length ? `${e.withdrawals.length} record${e.withdrawals.length === 1 ? '' : 's'}` : '', animate);
    }
    const takerEl = tr.querySelector('[data-taker]');
    if (takerEl) {
      takerEl.dataset.taker = date;
      setTextChanged(takerEl, formatTakerText(e.withdrawals, memberById), animate);
    }
    const outBal = tr.querySelector('[data-out="balance"]');
    const balTd = tr.querySelector('td.bal');
    if (outBal) {
      outBal.dataset.date = date;
      if (balTd) balTd.classList.toggle('negative', d.balance < 0);
      setTextChanged(outBal, d.hasActivity ? money(d.balance) : '–', animate);
    }
    const outDelta = tr.querySelector('[data-out-delta]');
    if (outDelta) {
      const dayNet = round2(d.deposits - d.expense - d.cashTaken);
      const showDelta = Math.abs(dayNet) >= 0.01;
      outDelta.dataset.outDelta = date;
      outDelta.hidden = !showDelta;
      outDelta.className = `bal-delta ${balClass(dayNet)}`;
      setTextChanged(outDelta, showDelta ? signedMoney(dayNet) : '', animate);
    }
  }

  function dailyLogBodyHtml(s) {
    const n = state.members.length;
    const today = todayKey();
    const visibleIndices = s.days.map((_, i) => i).filter((i) => logFilter === 'all' || s.daily[i].hasActivity);
    const rows = visibleIndices.map((i) => dailyLogRowHtml(s, i, today)).join('');
    const head1 = state.members.map((m) => `<th class="name g-meals" data-head-meal-member="${esc(m.id)}" title="${esc(m.name)}">${esc(m.name)}</th>`).join('');
    const totMeals = state.members.map((m) => `<td data-tot-meals="${esc(m.id)}">${num(s.memberTotals[m.id].meals)}</td>`).join('');
    const totDeps = state.members.map((m, k) => `<td${k === 0 ? ' class="sep"' : ''} data-tot-deps="${esc(m.id)}">${money(s.memberTotals[m.id].deposits)}</td>`).join('');
    const head2 = state.members.map((m) => `<th class="name g-dep" data-head-dep-member="${esc(m.id)}" title="${esc(m.name)}">${esc(m.name)}</th>`).join('');
    return rows
      ? `<div class="log-scroll"><table class="log-table">
          <thead>
            <tr><th class="date-col" rowspan="2">Date</th><th class="g-meals" colspan="${n + 1}">Meals</th><th class="g-dep" colspan="${n + 2}">Gross deposits (৳)</th><th class="g-exp" rowspan="2">Expense (৳)</th><th class="g-taken" colspan="2">Withdrawals</th><th class="g-bal" rowspan="2">Balance (৳)</th></tr>
            <tr>${head1}<th class="g-meals">Total</th>${head2}<th class="g-dep">Extra</th><th class="g-dep">Total</th><th class="g-taken">Amount (৳)</th><th class="g-taken">Taken by</th></tr>
          </thead>
          <tbody>${rows}</tbody>
          <tfoot><tr><th class="date-col" scope="row">Period total</th>${totMeals}<td id="lt-meals">${num(s.totalMeals)}</td>${totDeps}<td id="lt-extra">${money(s.totalExtra)}</td><td id="lt-dep">${money(s.totalDeposits)}</td><td id="lt-exp" class="sep">${money(s.totalExpense)}</td><td id="lt-taken">${money(s.totalCashTaken)}</td><td>—</td><td id="lt-bal">${money(s.balanceInHand)}</td></tr></tfoot>
        </table></div>`
      : `<div class="empty"><strong>No active days recorded in this period</strong><p>Switch to all days or record an entry to get started.</p><div class="empty-actions"><button type="button" class="btn btn-quiet btn-sm" data-log-filter="all">Show all days</button><button type="button" class="btn btn-primary btn-sm" data-action="quick-add">${icon('plus')}Record entry</button></div></div>`;
  }

  function replayAnim(el, cls = 'is-animating') {
    if (!el || prefersReducedMotion()) return;
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  }

  function applyLogFilter(nextFilter, { smoothLeave = true } = {}) {
    const normalized = nextFilter === 'active' ? 'active' : 'all';
    const hasLeaving = !!root.querySelector('.log-table tbody tr.is-row-leaving');
    if (logFilter === normalized && $('#log-body-wrap') && !hasLeaving) return;
    logFilter = normalized;
    logFilterSeq += 1;
    clearTimeout(logLeaveTimer);
    logLeaveTimer = 0;
    root.querySelectorAll('.log-table tbody tr.is-row-leaving').forEach((tr) => tr.classList.remove('is-row-leaving'));
    root.querySelectorAll('.log-tools-actions [data-log-filter]').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.logFilter === logFilter));
    });
    if (!$('#log-body-wrap')) { renderCurrentPage(); return; }
    syncDailyLogInPlace(true, { smoothLeave });
  }

  function renderDailyLog() {
    const s = calc();
    const bodyHtml = dailyLogBodyHtml(s);
    const sig = dailyLogStructureSig(s);
    const hasRows = s.days.some((_, i) => logFilter === 'all' || s.daily[i].hasActivity);
    root.innerHTML = `
      <section class="page-heading"><div><h1>Daily log</h1><p>Read-only daily ledger for this period. Use Record entry to add, edit, or delete records.</p></div>
        <div class="heading-actions"><button class="btn btn-quiet" data-action="import-file">${icon('upload')}Import Excel</button><button class="btn btn-quiet" data-action="export-excel">${icon('download')}Export Excel</button></div></section>
      <section class="summary-strip summary-metrics summary-metrics-4 card" aria-label="Daily log summary">
        <div class="summary-metric"><span>Total meals</span><strong id="ls-meals">${num(s.totalMeals)}</strong></div>
        <div class="summary-metric"><span>${responsiveLabel('Gross deposits', 'Deposits')}</span><strong id="ls-deposits">${money(s.totalDeposits)}</strong></div>
        <div class="summary-metric"><span>Meal rate</span><strong id="ls-meal-rate">${money(s.mealRate, true)}</strong></div>
        <div class="summary-metric"><span>Balance in hand</span><strong id="ls-balance" class="${s.balanceInHand < 0 ? 'neg' : ''}">${money(s.balanceInHand)}</strong></div>
      </section>
      <section class="panel">
        <div class="log-tools">
          <div><strong><span id="log-period-label">${periodLabel()}</span> · <span id="log-active-summary">${activeDaysText(s)}</span></strong></div>
          <div class="log-tools-actions">
            <div class="seg seg-sm" role="group" aria-label="Filter days">
              <button type="button" data-log-filter="all" aria-pressed="${logFilter === 'all'}">All (<span id="log-all-count">${s.days.length}</span>)</button>
              <button type="button" data-log-filter="active" aria-pressed="${logFilter === 'active'}">Active (<span id="log-active-count">${s.activeDays}</span>)</button>
            </div>
            <button type="button" class="btn btn-quiet btn-sm" data-action="jump-today" title="Jump to today in the daily log">Today</button>
          </div>
        </div>
        <div class="log-body-wrap" id="log-body-wrap">${bodyHtml}</div>
        <div class="log-note"><b>How it’s calculated:</b> a member’s net paid = their gross deposits − withdrawals assigned to them. Their remaining balance = net paid − meal cost. Shared / other withdrawals reduce shared cash and cash in hand only.</div>
      </section>`;
    const wrap = $('#log-body-wrap');
    if (wrap) {
      wrap.dataset.logSig = sig;
      wrap.dataset.colSig = hasRows ? dailyLogColSig() : '';
      wrap.dataset.emptyFilter = hasRows ? '' : logFilter;
    }
    root.dataset.page = 'log';
  }

  function syncDailyLogInPlace(animate = true, { smoothLeave = false } = {}) {
    if (!smoothLeave) {
      logFilterSeq += 1;
      clearTimeout(logLeaveTimer);
      logLeaveTimer = 0;
    }
    const s = calc();
    setTextChanged($('#log-period-label'), periodLabel(), animate);
    setTextChanged($('#log-all-count'), String(s.days.length), animate);
    setTextChanged($('#ls-meals'), num(s.totalMeals), animate);
    setTextChanged($('#ls-deposits'), money(s.totalDeposits), animate);
    setTextChanged($('#ls-meal-rate'), money(s.mealRate, true), animate);
    const lsBalEl = $('#ls-balance');
    if (lsBalEl) {
      lsBalEl.className = s.balanceInHand < 0 ? 'neg' : '';
      setTextChanged(lsBalEl, money(s.balanceInHand), animate);
    }
    setTextChanged($('#log-active-summary'), activeDaysText(s), animate);
    setTextChanged($('#log-active-count'), String(s.activeDays), animate);
    root.querySelectorAll('.log-tools-actions [data-log-filter]').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.logFilter === logFilter));
    });

    const wrap = $('#log-body-wrap');
    if (!wrap) return;
    const nextSig = dailyLogStructureSig(s);
    const colSig = dailyLogColSig();
    const visibleIndices = s.days.map((_, i) => i).filter((i) => logFilter === 'all' || s.daily[i].hasActivity);
    const tbody = wrap.querySelector('.log-table tbody');

    if (smoothLeave && animate && !prefersReducedMotion() && tbody && wrap.dataset.colSig === colSig) {
      const existingRows = Array.from(tbody.children);
      const visibleDateSet = new Set(visibleIndices.map((dayIdx) => s.days[dayIdx]));
      const leavingRows = existingRows.filter((tr) => !visibleDateSet.has(tr.dataset.rowDate));
      const hasOverlapOrEmpty = visibleIndices.length === 0 || visibleIndices.some((dayIdx) => existingRows.some((tr) => tr.dataset.rowDate === s.days[dayIdx]));
      if (leavingRows.length > 0 && hasOverlapOrEmpty) {
        leavingRows.forEach((tr) => tr.classList.add('is-row-leaving'));
        const seq = logFilterSeq;
        logLeaveTimer = setTimeout(() => {
          if (seq !== logFilterSeq || activePage !== 'log') return;
          logLeaveTimer = 0;
          syncDailyLogInPlace(true, { smoothLeave: false });
        }, 155);
        return;
      }
    }

    if (tbody && wrap.dataset.colSig === colSig && visibleIndices.length > 0) {
      wrap.dataset.logSig = nextSig;
      wrap.dataset.emptyFilter = '';
      const today = todayKey();
      const memberById = new Map(state.members.map((m) => [m.id, m.name]));

      state.members.forEach((m) => {
        const mealHead = wrap.querySelector(`[data-head-meal-member="${CSS.escape(m.id)}"]`);
        if (mealHead) {
          mealHead.title = m.name;
          setTextChanged(mealHead, m.name, animate);
        }
        const depHead = wrap.querySelector(`[data-head-dep-member="${CSS.escape(m.id)}"]`);
        if (depHead) {
          depHead.title = m.name;
          setTextChanged(depHead, m.name, animate);
        }
      });

      const existingRows = Array.from(tbody.children);
      const existingByDate = new Map();
      const oldTopByDate = new Map();
      const canFlip = animate && !prefersReducedMotion();
      existingRows.forEach((tr) => {
        tr.classList.remove('is-row-leaving');
        if (tr.dataset.rowDate) {
          existingByDate.set(tr.dataset.rowDate, tr);
          if (canFlip) oldTopByDate.set(tr.dataset.rowDate, tr.getBoundingClientRect().top);
        }
      });
      const samePeriodOverlap = visibleIndices.some((dayIdx) => existingByDate.has(s.days[dayIdx]));

      if (samePeriodOverlap) {
        const visibleDateSet = new Set(visibleIndices.map((dayIdx) => s.days[dayIdx]));
        existingRows.forEach((tr) => {
          if (!visibleDateSet.has(tr.dataset.rowDate)) tr.remove();
        });
        const keptRows = [];
        for (let r = 0; r < visibleIndices.length; r++) {
          const dayIdx = visibleIndices[r];
          const date = s.days[dayIdx];
          let tr = existingByDate.get(date);
          const isNew = !tr;
          if (!tr) tr = makeDailyLogRow(s, dayIdx, today);
          else {
            updateDailyLogRowInPlace(tr, s, dayIdx, memberById, today, animate);
            keptRows.push(tr);
          }
          const currentAtPos = tbody.children[r] || null;
          if (currentAtPos !== tr) tbody.insertBefore(tr, currentAtPos);
          if (isNew && animate) pulseEnteringRow(tr);
        }
        if (canFlip && keptRows.length) {
          keptRows.forEach((tr) => {
            const oldTop = oldTopByDate.get(tr.dataset.rowDate);
            if (oldTop === undefined || typeof tr.animate !== 'function') return;
            const dy = oldTop - tr.getBoundingClientRect().top;
            if (Math.abs(dy) > 1 && Math.abs(dy) < 900) {
              tr.animate(
                [{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0)' }],
                { duration: 250, easing: 'cubic-bezier(.22,.61,.36,1)' }
              );
            }
          });
        }
      } else {
        const sharedLen = Math.min(existingRows.length, visibleIndices.length);
        for (let r = 0; r < sharedLen; r++) {
          updateDailyLogRowInPlace(existingRows[r], s, visibleIndices[r], memberById, today, animate);
        }
        while (tbody.children.length > visibleIndices.length) {
          tbody.lastElementChild.remove();
        }
        for (let r = existingRows.length; r < visibleIndices.length; r++) {
          const tr = makeDailyLogRow(s, visibleIndices[r], today);
          tbody.appendChild(tr);
          if (animate) pulseEnteringRow(tr);
        }
      }

      const setFoot = (sel, text) => setTextChanged(wrap.querySelector(sel), text, animate);
      setFoot('#lt-meals', num(s.totalMeals));
      setFoot('#lt-extra', money(s.totalExtra));
      setFoot('#lt-dep', money(s.totalDeposits));
      setFoot('#lt-exp', money(s.totalExpense));
      setFoot('#lt-taken', money(s.totalCashTaken));
      setFoot('#lt-bal', money(s.balanceInHand));
      state.members.forEach((m) => {
        setFoot(`[data-tot-meals="${CSS.escape(m.id)}"]`, num(s.memberTotals[m.id].meals));
        setFoot(`[data-tot-deps="${CSS.escape(m.id)}"]`, money(s.memberTotals[m.id].deposits));
      });
    } else if (visibleIndices.length === 0) {
      if (wrap.dataset.emptyFilter !== logFilter) {
        wrap.dataset.logSig = nextSig;
        wrap.dataset.colSig = '';
        wrap.dataset.emptyFilter = logFilter;
        wrap.innerHTML = dailyLogBodyHtml(s);
        if (animate) replayAnim(wrap, 'is-animating');
      }
    } else if (wrap.dataset.logSig !== nextSig || wrap.dataset.colSig !== colSig) {
      wrap.dataset.logSig = nextSig;
      wrap.dataset.colSig = colSig;
      wrap.dataset.emptyFilter = '';
      wrap.innerHTML = dailyLogBodyHtml(s);
      if (animate) wrap.querySelectorAll('.log-table tbody tr').forEach((tr) => pulseEnteringRow(tr));
    }
  }

  /* ---------------- Members ---------------- */
  const memberInitials = (name) => String(name || '').trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase() || '?';

  function memberFilterTilesData(s) {
    return [
      { key: 'all', label: 'All members', count: state.members.length, countClass: '', sub: `${state.members.length} total` },
      { key: 'owing', label: 'Owing', count: s.owingCount, countClass: s.owingCount ? 'neg' : '', sub: s.owingCount ? money(s.owingTotal, true) : 'All settled' },
      { key: 'credit', label: 'In credit', count: s.creditCount, countClass: s.creditCount ? 'pos' : '', sub: s.creditCount ? money(s.creditTotal, true) : 'None' },
      { key: 'settled', label: 'Settled', count: s.settledCount, countClass: '', sub: s.settledCount === state.members.length ? 'All clear' : 'Balanced' }
    ];
  }

  function memberCardHtml(m, i, t, st) {
    return `<article class="member-card" data-member-card-id="${esc(m.id)}">
      <div class="member-top"><div class="avatar t${i % 4}" data-member-field="avatar">${esc(memberInitials(m.name))}</div><div class="member-name"><strong data-member-field="name">${esc(m.name)}</strong><span data-member-field="meals-sub">${num(t.meals)} ${t.meals === 1 ? 'meal' : 'meals'} this period</span></div></div>
      <section class="member-net" aria-label="${esc(m.name)} net paid calculation">
        <div class="member-net-head"><span>Net paid</span><span class="member-net-hint">Deposits minus withdrawals</span></div>
        <strong class="member-net-value ${balClass(t.netPaid)}" data-member-field="netPaid">${money(t.netPaid, true)}</strong>
        <div class="member-net-breakdown"><span>Deposited <b data-member-field="deposits">${money(t.deposits)}</b></span><span>Cash withdrawn <b data-member-field="cashTaken">${money(t.cashTaken)}</b></span></div>
      </section>
      <div class="member-settlement">
        <div class="member-settlement-cost"><span>Meal cost</span><b data-member-field="cost">${money(t.cost, true)}</b></div>
        <div class="member-settlement-balance"><span>Remaining after meals</span><div><strong class="${balClass(t.balance)}" data-member-field="balance">${money(Math.abs(t.balance), true)}</strong><span class="pill ${st.cls}" data-member-field="status">${st.label}</span></div></div>
      </div>
      <div class="member-actions"><button class="btn btn-quiet btn-sm" data-action="edit-member" data-member="${esc(m.id)}">${icon('edit')}Rename</button><button class="btn btn-danger btn-sm" data-action="remove-member" data-member="${esc(m.id)}">${icon('trash')}Remove</button></div></article>`;
  }

  function makeMemberCardNode(m, i, t, st) {
    const tpl = document.createElement('template');
    tpl.innerHTML = memberCardHtml(m, i, t, st);
    return tpl.content.firstElementChild;
  }

  function updateMemberCardInPlace(card, m, i, t, st, animate) {
    const avatarEl = card.querySelector('[data-member-field="avatar"]');
    if (avatarEl) {
      avatarEl.className = `avatar t${i % 4}`;
      setTextChanged(avatarEl, memberInitials(m.name), animate);
    }
    setTextChanged(card.querySelector('[data-member-field="name"]'), m.name, animate);
    setTextChanged(card.querySelector('[data-member-field="meals-sub"]'), `${num(t.meals)} ${t.meals === 1 ? 'meal' : 'meals'} this period`, animate);
    const netSection = card.querySelector('.member-net');
    if (netSection) netSection.setAttribute('aria-label', `${m.name} net paid calculation`);
    const netEl = card.querySelector('[data-member-field="netPaid"]');
    if (netEl) {
      netEl.className = `member-net-value ${balClass(t.netPaid)}`;
      setTextChanged(netEl, money(t.netPaid, true), animate);
    }
    setTextChanged(card.querySelector('[data-member-field="deposits"]'), money(t.deposits), animate);
    setTextChanged(card.querySelector('[data-member-field="cashTaken"]'), money(t.cashTaken), animate);
    setTextChanged(card.querySelector('[data-member-field="cost"]'), money(t.cost, true), animate);
    const balEl = card.querySelector('[data-member-field="balance"]');
    if (balEl) {
      balEl.className = balClass(t.balance);
      setTextChanged(balEl, money(Math.abs(t.balance), true), animate);
    }
    const statusEl = card.querySelector('[data-member-field="status"]');
    if (statusEl) {
      statusEl.className = `pill ${st.cls}`;
      setTextChanged(statusEl, st.label, animate);
    }
  }

  function membersResultsData(s) {
    const filteredMembers = state.members.filter((m) => {
      if (memberFilter === 'all') return true;
      return statusFor(s.memberTotals[m.id].balance).cls === memberFilter;
    });
    const cards = filteredMembers.map((m) => {
      const i = state.members.indexOf(m);
      const t = s.memberTotals[m.id], st = statusFor(t.balance);
      return memberCardHtml(m, i, t, st);
    }).join('');
    const gridHtml = cards
      ? `<section class="member-grid">${cards}</section>`
      : `<section class="panel"><div class="empty"><strong>No members match this filter</strong><p>Switch back to all members to view everyone.</p></div></section>`;
    const metaHtml = `<span class="members-toolbar-hint">Showing <b id="member-filter-count">${filteredMembers.length}</b> of <span id="member-filter-total">${state.members.length}</span> <span id="member-filter-unit">${state.members.length === 1 ? 'member' : 'members'}</span></span><button type="button" class="link-btn member-reset-link${memberFilter !== 'all' ? ' is-visible' : ''}" id="member-reset-link" data-member-filter="all"${memberFilter === 'all' ? ' tabindex="-1" aria-hidden="true"' : ''}>Show all members</button>`;
    return { filteredMembers, filteredCount: filteredMembers.length, gridHtml, metaHtml };
  }

  function applyMemberFilter(nextFilter) {
    const normalized = nextFilter || 'all';
    const resultsEl = $('#member-results');
    if (memberFilter === normalized && resultsEl && !resultsEl.classList.contains('is-leaving')) return;
    memberFilter = normalized;
    memberFilterSeq += 1;
    clearTimeout(memberLeaveTimer);
    memberLeaveTimer = 0;
    root.querySelectorAll('.member-filter-tile[data-member-filter]').forEach((tile) => {
      const active = tile.dataset.memberFilter === memberFilter;
      tile.classList.toggle('is-active', active);
      tile.setAttribute('aria-pressed', String(active));
    });
    if (!resultsEl || !$('#member-filter-meta')) { renderCurrentPage(); return; }
    if (prefersReducedMotion()) {
      resultsEl.classList.remove('is-leaving', 'is-animating');
      syncMembersInPlace(false);
      return;
    }
    const s = calc();
    const { filteredCount } = membersResultsData(s);
    setTextChanged($('#member-filter-count'), String(filteredCount), true);
    setTextChanged($('#member-filter-total'), String(state.members.length), true);
    setTextChanged($('#member-filter-unit'), state.members.length === 1 ? 'member' : 'members', true);
    const resetLink = $('#member-reset-link');
    if (resetLink) {
      const showReset = memberFilter !== 'all';
      resetLink.classList.toggle('is-visible', showReset);
      if (showReset) { resetLink.removeAttribute('tabindex'); resetLink.removeAttribute('aria-hidden'); }
      else { resetLink.setAttribute('tabindex', '-1'); resetLink.setAttribute('aria-hidden', 'true'); }
    }
    const seq = memberFilterSeq;
    resultsEl.classList.remove('is-animating');
    resultsEl.classList.add('is-leaving');
    memberLeaveTimer = setTimeout(() => {
      if (seq !== memberFilterSeq || activePage !== 'members') return;
      memberLeaveTimer = 0;
      resultsEl.classList.remove('is-leaving');
      syncMembersInPlace(false);
      replayAnim(resultsEl, 'is-animating');
    }, 145);
  }

  function renderMembers() {
    const s = calc();
    const { gridHtml, metaHtml } = membersResultsData(s);
    const filterCards = memberFilterTilesData(s).map((f) => `
      <button type="button" class="member-filter-tile card ${memberFilter === f.key ? 'is-active' : ''}" data-member-filter="${f.key}" aria-pressed="${memberFilter === f.key}">
        <div class="tile-top"><span class="tile-label">${f.label}</span></div>
        <div class="tile-main"><strong class="tile-val ${f.countClass}" data-tile-val="${f.key}">${f.count}</strong><span class="tile-sub" data-tile-sub="${f.key}">${f.sub}</span></div>
      </button>
    `).join('');

    root.innerHTML = `
      <section class="page-heading"><div><h1>Members</h1><p>Net paid = deposits − withdrawals. Remaining after meals = net paid − meal cost.</p></div><div class="heading-actions"><button class="btn btn-primary" data-action="add-member">${icon('plus')}Add member</button></div></section>
      <section class="member-filter-strip" role="group" aria-label="Filter members by balance status">
        <div class="member-filter-tiles">${filterCards}</div>
        <div class="member-filter-meta" id="member-filter-meta">${metaHtml}</div>
      </section>
      <div class="member-results" id="member-results">${gridHtml}</div>
      <p class="member-remove-note">Renaming keeps a member’s history. Removing deletes their meals and deposits from every saved period, but you can undo right after.</p>`;
    root.dataset.page = 'members';
  }

  function syncMembersInPlace(animate = true) {
    const s = calc();
    memberFilterTilesData(s).forEach((f) => {
      const tile = root.querySelector(`.member-filter-tile[data-member-filter="${f.key}"]`);
      if (tile) {
        const active = memberFilter === f.key;
        tile.classList.toggle('is-active', active);
        tile.setAttribute('aria-pressed', String(active));
      }
      const valEl = root.querySelector(`[data-tile-val="${f.key}"]`);
      if (valEl) {
        valEl.className = `tile-val ${f.countClass}`;
        setTextChanged(valEl, String(f.count), animate);
      }
      setTextChanged(root.querySelector(`[data-tile-sub="${f.key}"]`), f.sub, animate);
    });

    const { filteredMembers, filteredCount, gridHtml } = membersResultsData(s);
    setTextChanged($('#member-filter-count'), String(filteredCount), animate);
    setTextChanged($('#member-filter-total'), String(state.members.length), animate);
    setTextChanged($('#member-filter-unit'), state.members.length === 1 ? 'member' : 'members', animate);
    const resetLink = $('#member-reset-link');
    if (resetLink) {
      const showReset = memberFilter !== 'all';
      resetLink.classList.toggle('is-visible', showReset);
      if (showReset) { resetLink.removeAttribute('tabindex'); resetLink.removeAttribute('aria-hidden'); }
      else { resetLink.setAttribute('tabindex', '-1'); resetLink.setAttribute('aria-hidden', 'true'); }
    }

    const resultsEl = $('#member-results');
    if (!resultsEl) return;
    const gridEl = resultsEl.querySelector('.member-grid');
    if (filteredMembers.length > 0 && gridEl) {
      const existingById = new Map();
      Array.from(gridEl.querySelectorAll('.member-card[data-member-card-id]')).forEach((card) => {
        existingById.set(card.dataset.memberCardId, card);
      });
      const visibleIds = new Set(filteredMembers.map((m) => m.id));
      existingById.forEach((card, id) => {
        if (!visibleIds.has(id)) card.remove();
      });
      filteredMembers.forEach((m, idx) => {
        const i = state.members.indexOf(m);
        const t = s.memberTotals[m.id], st = statusFor(t.balance);
        let card = existingById.get(m.id);
        const isNew = !card;
        if (!card) card = makeMemberCardNode(m, i, t, st);
        else updateMemberCardInPlace(card, m, i, t, st, animate);
        const currentAtPos = gridEl.children[idx] || null;
        if (currentAtPos !== card) gridEl.insertBefore(card, currentAtPos);
        if (isNew && animate) pulseChangedNode(card);
      });
    } else if (filteredMembers.length === 0) {
      if (resultsEl.querySelector('.empty') && !gridEl) return;
      resultsEl.innerHTML = gridHtml;
      if (animate) pulseChangedNode(resultsEl);
    } else {
      resultsEl.innerHTML = gridHtml;
      if (animate) pulseChangedNode(resultsEl);
    }
  }

  function pushCardState(cloudConnected) {
    if (!cloudConnected) {
      return {
        sig: 'disconnected',
        html: `<h2>Notifications</h2><p>Get cloud sync alerts even when the app is closed.</p>
          <div class="callout"><strong>Connect Cloud sync first</strong>Sign in to Supabase in the Cloud sync card to register this device for push notifications.</div>`
      };
    }
    if (!pushStatus && window.HLPush) {
      refreshPushStatus(true);
      return {
        sig: 'checking',
        html: `<h2>Notifications</h2><p>Get cloud sync alerts even when the app is closed.</p>
          <div class="setting-row"><div><strong>Status</strong><span>Checking device support…</span></div></div>`
      };
    }
    const ps = pushStatus || { supported: false, iosNeedsInstall: false, permission: 'default', subscribed: false, timezone: 'UTC', prefs: { notifyMealReminder: false, notifySyncUpdates: true } };
    if (!ps.supported) {
      const msg = ps.iosNeedsInstall
        ? '<strong>Add to Home Screen on iPhone / iPad</strong>Tap Share → Add to Home Screen, then open the installed app to turn on notifications.'
        : '<strong>Not supported in this browser</strong>Open Hostel Ledger in a modern browser that supports Web Push notifications.';
      return {
        sig: `unsupported:${ps.iosNeedsInstall ? 'ios' : 'web'}`,
        html: `<h2>Notifications</h2><p>Get cloud sync alerts even when the app is closed.</p>
          <div class="callout">${msg}</div>`
      };
    }
    const blocked = ps.permission === 'denied';
    const statusLabel = ps.subscribed
      ? '<span class="val val-ok">Enabled on this device</span>'
      : blocked
        ? '<span class="val val-bad">Blocked in browser settings</span>'
        : '<span>Off on this device</span>';
    const toggleBtn = ps.subscribed
      ? `<button class="btn btn-quiet btn-sm" data-action="push-disable" ${pushBusy ? 'disabled' : ''}>${icon('bellOff')}<span>${pushBusy ? 'Working…' : 'Disable'}</span></button>`
      : `<button class="btn btn-primary btn-sm" data-action="push-enable" ${pushBusy || blocked ? 'disabled' : ''}>${icon('bell')}<span>${pushBusy ? 'Enabling…' : 'Enable notifications'}</span></button>`;
    const prefsHtml = ps.subscribed ? `
      <div class="setting-row setting-row-switch"><div><strong>Cloud sync updates</strong><span>Notify when hostel mates sync changes.</span></div><button type="button" class="switch-btn" role="switch" aria-checked="${ps.prefs.notifySyncUpdates ? 'true' : 'false'}" aria-label="Cloud sync updates" data-push-pref="notifySyncUpdates" ${pushBusy ? 'disabled' : ''}><span></span></button></div>
    ` : blocked ? `<div class="callout"><strong>Permission blocked</strong>Allow notifications for this site in your browser or OS settings, then reload.</div>` : '';
    return {
      sig: `ready:${ps.subscribed ? '1' : '0'}:${blocked ? '1' : '0'}:${ps.timezone}`,
      html: `<h2>Notifications</h2><p>Get cloud sync alerts even when the app is closed.</p>
        <div class="setting-row"><div><strong>Status</strong>${statusLabel}</div>${toggleBtn}</div>
        ${prefsHtml}`
    };
  }

  function cloudCardInnerHtml(cloudConnected) {
    const syncText = cloudConnected && cloudStatus.text ? cloudStatus.text : 'Connected';
    const devName = cloudConnected ? (window.HLCloud.getConfig().deviceName || '') : '';
    return `<h2>Cloud sync</h2><p>Keeps the same mess data on every hostel mate’s phone. It works offline and syncs when you’re back online.</p>
      ${cloudConnected ? `
        <div class="setting-row setting-row-cloud-status"><div><strong>Status</strong><span class="val ${cloudStatusValClass(cloudStatus.cls)} js-cloud-status"><span class="js-cloud-status-text">${esc(syncText)}</span><span class="cloud-status-sep" aria-hidden="true"> · </span><span id="sb-connected-email">${esc(window.HLCloud.getConfig().email)}</span></span></div><button class="btn btn-quiet btn-sm" data-action="supabase-disconnect">${icon('unlink')}Disconnect</button></div>
        <div class="setting-row"><div><strong>Your name (for notifications)</strong><span>Shown as “Done by …” in alerts, sync updates, and history.</span></div><form id="sb-name-form" class="setting-name-form"><input class="text-input" id="sb-connected-name" maxlength="32" value="${esc(devName)}" placeholder="Enter your name" autocomplete="off" aria-label="Your name for notifications" /><button class="btn btn-quiet btn-sm" type="submit">Save</button></form></div>
        <div class="setting-row"><div><strong>Manual sync</strong><span>Push/pull latest updates.</span></div><button class="btn btn-primary btn-sm" data-action="supabase-sync">${icon('sync')}Sync now</button></div>
      ` : `
        <form id="supabase-form" class="supabase-form">
          <div><label class="field-label" for="sb-url">Supabase Project URL</label><input class="text-input" id="sb-url" type="url" placeholder="https://xyz.supabase.co" autocomplete="off" required /></div>
          <div><label class="field-label" for="sb-key">Supabase Anon Key</label><input class="text-input" id="sb-key" placeholder="eyJhbGciOi..." autocomplete="off" required /></div>
          <div><label class="field-label" for="sb-email">Mess Email</label><input class="text-input" id="sb-email" type="email" placeholder="mess@hostel.com" autocomplete="username" required /></div>
          <div><label class="field-label" for="sb-pass">Mess Password</label><input class="text-input" id="sb-pass" type="password" placeholder="••••••••" autocomplete="current-password" required /></div>
          <div><label class="field-label" for="sb-name">Your name (shown in notifications &amp; sync)</label><input class="text-input" id="sb-name" maxlength="32" placeholder="e.g. Rahim" autocomplete="off" /></div>
          <button class="btn btn-primary btn-sm" type="submit" id="supabase-connect">${icon('link')}Connect &amp; Sync</button>
        </form>
      `}`;
  }

  /* ---------------- Settings ---------------- */
  function settingsAlertsHtml() {
    return storageLoadError ? `<div class="alert bad">${icon('alert')}<div class="grow"><b>Saved data could not be read.</b> The original data has not been overwritten. Download a copy before restoring a valid backup.</div><button class="btn btn-quiet btn-sm" data-action="download-recovery-copy">${icon('download')}Download original data</button></div>` : '';
  }

  function renderSettings() {
    const periods = Object.values(state.periods).filter((p) => Object.keys(p.entries || {}).length).length;
    const backupLine = state.lastBackup ? new Date(state.lastBackup).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : 'Never';
    const cloudConnected = !!(window.HLCloud && window.HLCloud.isConnected());
    const alertsHtml = settingsAlertsHtml();
    const pushCard = pushCardState(cloudConnected);
    const dangerDescHtml = `Remove every member figure and period from this ${cloudConnected ? 'device. The shared cloud copy is kept.' : 'browser.'} <strong class="danger-note-strong">Download a backup first if you might need it.</strong>`;
    root.innerHTML = `
      <section class="page-heading"><div><h1>Settings</h1><p id="settings-subtitle">${cloudConnected ? 'Appearance, cloud sync, backups and imports.' : 'Appearance, backups and imports. Your data is stored in this browser.'}</p></div></section>
      <div id="settings-alerts">${alertsHtml}</div>
      <section class="card appearance"><div class="setting-row setting-row-compact"><div><strong>Theme</strong><span>Follow your device or pick one.</span></div><div class="seg" role="group" aria-label="Theme">${['system', 'light', 'dark'].map((v) => `<button type="button" data-theme-set="${v}" aria-pressed="${hlTheme.get() === v}">${v[0].toUpperCase() + v.slice(1)}</button>`).join('')}</div></div></section>
      <section class="settings-grid${cloudConnected ? ' is-cloud-connected' : ''}" id="settings-grid">
        <article class="card settings-card-cloud" id="settings-cloud-card">${cloudCardInnerHtml(cloudConnected)}</article>
        <article class="card" id="settings-workspace-card"><h2>This workspace</h2><p>A quick look at what’s saved.</p>
          <div class="setting-row"><div><strong>Current period</strong></div><div class="val" id="ws-current-period">${periodLabel()}</div></div>
          <div class="setting-row"><div><strong>Periods with records</strong></div><div class="val" id="ws-periods-count">${periods}</div></div>
          <div class="setting-row"><div><strong>Days with records</strong></div><div class="val" id="ws-days-count">${countEntries()}</div></div>
          <div class="setting-row"><div><strong>Last backup</strong></div><div class="val" id="ws-last-backup">${esc(backupLine)}</div></div>
          <div class="setting-row"><div><strong>Device storage</strong></div><div class="val" id="ws-storage-engine">${esc(storageEngineLabel())}</div></div>
        </article>
        <article class="card" id="settings-push-card">${pushCard.html}</article>
        <article class="card settings-card-full"><h2>Your data</h2><p id="settings-data-desc">${cloudConnected ? 'Your data is also kept in the cloud. A backup file is an extra safety copy.' : 'Download a backup regularly. It’s the only copy outside this browser.'} Tap and hold (or right-click) Backup, Excel, or PDF buttons to share.</p>
          <div class="setting-row"><div><strong>Download backup</strong><span>Members and every period in one file (.json).</span></div><button class="btn btn-primary btn-sm" data-action="export-backup" title="Click to download · Hold or right-click to share">${icon('download')}Download</button></div>
          <div class="setting-row"><div><strong>Restore from backup</strong><span>Replaces what’s in this browser with a backup file.</span></div><button class="btn btn-quiet btn-sm" data-action="import-backup">${icon('upload')}Restore</button></div>
          <div class="setting-row"><div><strong>Import your Excel tracker</strong><span>Choose the .xlsx workbook (its “Daily Log” sheet) or a CSV.</span></div><button class="btn btn-quiet btn-sm" data-action="import-file">${icon('upload')}Import</button></div>
          <div class="setting-row"><div><strong>Export this period to Excel (.xlsx)</strong><span>Formatted workbook with dates, totals and a member summary.</span></div><button class="btn btn-quiet btn-sm" data-action="export-excel" title="Click to export · Hold or right-click to share">${icon('download')}Export</button></div>
          <div class="setting-row"><div><strong>Download Summary PDF</strong><span>Formatted statement with member settlement and chart.</span></div><button class="btn btn-quiet btn-sm" data-action="export-pdf" title="Click to download · Hold or right-click to share">${icon('download')}Download</button></div>
        </article>
      </section>
      <section class="card danger-zone"><h2>Start over</h2><p id="settings-danger-desc">${dangerDescHtml}</p>
        <div class="setting-row"><div><strong>Erase all data</strong><span>Leaves one placeholder member named ${esc(PLACEHOLDER_NAME)} and an empty ledger.</span></div><button class="btn btn-danger btn-sm" data-action="reset-all">${icon('trash')}Erase everything</button></div></section>`;
    const alertsEl = $('#settings-alerts');
    if (alertsEl) alertsEl.dataset.sig = alertsHtml;
    const cloudCardEl = $('#settings-cloud-card');
    if (cloudCardEl) cloudCardEl.dataset.cloudMode = cloudConnected ? 'connected' : 'disconnected';
    const pushCardEl = $('#settings-push-card');
    if (pushCardEl) pushCardEl.dataset.pushSig = pushCard.sig;
    const dangerDescEl = $('#settings-danger-desc');
    if (dangerDescEl) dangerDescEl.dataset.sig = dangerDescHtml;
    root.dataset.page = 'settings';
  }

  function syncSettingsInPlace(animate = true) {
    const periods = Object.values(state.periods).filter((p) => Object.keys(p.entries || {}).length).length;
    const backupLine = state.lastBackup ? new Date(state.lastBackup).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : 'Never';
    const cloudConnected = !!(window.HLCloud && window.HLCloud.isConnected());

    setTextChanged($('#settings-subtitle'), cloudConnected ? 'Appearance, cloud sync, backups and imports.' : 'Appearance, backups and imports. Your data is stored in this browser.', animate);
    const alertsHtml = settingsAlertsHtml();
    setHtmlChanged($('#settings-alerts'), alertsHtml, 'sig', alertsHtml, animate);

    const settingsGrid = $('#settings-grid');
    if (settingsGrid) settingsGrid.classList.toggle('is-cloud-connected', cloudConnected);
    const cloudCard = $('#settings-cloud-card');
    const nextCloudMode = cloudConnected ? 'connected' : 'disconnected';
    if (cloudCard) {
      if (cloudCard.dataset.cloudMode !== nextCloudMode) {
        cloudCard.dataset.cloudMode = nextCloudMode;
        cloudCard.innerHTML = cloudCardInnerHtml(cloudConnected);
        if (animate) pulseChangedNode(cloudCard);
      } else if (cloudConnected) {
        setTextChanged($('#sb-connected-email'), window.HLCloud.getConfig().email || '', animate);
        const nameInput = $('#sb-connected-name');
        if (nameInput && document.activeElement !== nameInput) {
          const nextName = window.HLCloud.getConfig().deviceName || '';
          if (nameInput.value !== nextName) nameInput.value = nextName;
        }
      }
    }

    setTextChanged($('#ws-current-period'), periodLabel(), animate);
    setTextChanged($('#ws-periods-count'), String(periods), animate);
    setTextChanged($('#ws-days-count'), String(countEntries()), animate);
    setTextChanged($('#ws-last-backup'), backupLine, animate);
    setTextChanged($('#ws-storage-engine'), storageEngineLabel(), animate);

    const pushCardEl = $('#settings-push-card');
    const nextPush = pushCardState(cloudConnected);
    if (pushCardEl) {
      if (pushCardEl.dataset.pushSig !== nextPush.sig) {
        pushCardEl.dataset.pushSig = nextPush.sig;
        pushCardEl.innerHTML = nextPush.html;
        if (animate) pulseChangedNode(pushCardEl);
      } else if (cloudConnected && pushStatus && pushStatus.supported) {
        const ps = pushStatus;
        const toggleActionBtn = pushCardEl.querySelector('[data-action="push-disable"], [data-action="push-enable"]');
        if (toggleActionBtn) {
          const isSub = toggleActionBtn.dataset.action === 'push-disable';
          toggleActionBtn.disabled = pushBusy || (!isSub && ps.permission === 'denied');
          setTextChanged(toggleActionBtn.querySelector('span') || toggleActionBtn, isSub ? (pushBusy ? 'Working…' : 'Disable') : (pushBusy ? 'Enabling…' : 'Enable notifications'), false);
        }
        pushCardEl.querySelectorAll('[data-push-pref]').forEach((sw) => {
          const key = sw.dataset.pushPref;
          const nextChecked = String(!!(ps.prefs && ps.prefs[key]));
          if (sw.getAttribute('aria-checked') !== nextChecked) {
            sw.setAttribute('aria-checked', nextChecked);
            if (animate) pulseChangedNode(sw);
          }
          sw.disabled = pushBusy;
        });
      }
    }

    setTextChanged($('#settings-data-desc'), (cloudConnected ? 'Your data is also kept in the cloud. A backup file is an extra safety copy.' : 'Download a backup regularly. It’s the only copy outside this browser.') + ' Tap and hold (or right-click) Backup, Excel, or PDF buttons to share.', animate);
    const dangerDescHtml = `Remove every member figure and period from this ${cloudConnected ? 'device. The shared cloud copy is kept.' : 'browser.'} <strong class="danger-note-strong">Download a backup first if you might need it.</strong>`;
    setHtmlChanged($('#settings-danger-desc'), dangerDescHtml, 'sig', dangerDescHtml, animate);
  }

  /* ---------------- History timeline ---------------- */
  function historyCategoryMeta(cat) {
    if (cat === 'entry') return { cls: 'cat-entry', label: 'Meals & money' };
    if (cat === 'member') return { cls: 'cat-member', label: 'Members' };
    if (cat === 'reminder') return { cls: 'cat-reminder', label: 'Reminder' };
    if (cat === 'backup') return { cls: 'cat-backup', label: 'Backup & file' };
    return { cls: 'cat-sync', label: 'Cloud sync' };
  }

  function historyPeopleOptions() {
    if (window.HLHistoryUtils && typeof window.HLHistoryUtils.collectPeopleOptions === 'function') {
      return window.HLHistoryUtils.collectPeopleOptions(historyLog, state.members);
    }
    return state.members.map((m) => ({ value: m.name, label: m.name }));
  }

  function historyPersonOptionsHtml() {
    const opts = historyPeopleOptions();
    if (historyPersonFilter !== 'all' && !opts.some((o) => o.value.toLowerCase() === historyPersonFilter.toLowerCase())) {
      opts.push({ value: historyPersonFilter, label: historyPersonFilter });
    }
    return `<option value="all"${historyPersonFilter === 'all' ? ' selected' : ''}>All people</option>` +
      opts.map((o) => `<option value="${esc(o.value)}"${historyPersonFilter.toLowerCase() === o.value.toLowerCase() ? ' selected' : ''}>${esc(o.label)}</option>`).join('');
  }

  function hasActiveHistoryFilter() {
    return historyFilter !== 'all' || historyPersonFilter !== 'all';
  }

  function filteredHistoryItems() {
    if (window.HLHistoryUtils && typeof window.HLHistoryUtils.filterHistoryItems === 'function') {
      return window.HLHistoryUtils.filterHistoryItems(historyLog, historyFilter, historyPersonFilter);
    }
    if (historyFilter === 'all') return historyLog;
    if (historyFilter === 'sync') return historyLog.filter((x) => x.category === 'sync' || x.category === 'reminder' || x.category === 'backup' || x.source === 'push');
    return historyLog.filter((x) => x.category === historyFilter);
  }

  function historyDayLabel(dayStr) {
    const today = todayKey();
    if (dayStr === today) return 'Today';
    if (dayStr === addDays(today, -1)) return 'Yesterday';
    return fmtDate(dayStr, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  }

  function historyTimelineHtml(items) {
    if (!items.length) {
      const title = historyLog.length ? 'No events match this filter' : 'No activity recorded yet';
      const msg = historyLog.length
        ? 'Switch back to all history to view every event.'
        : 'All meal updates, deposits, expenses, member changes, sync alerts, and reminders will appear here with exact date and time.';
      const actions = historyLog.length
        ? '<div class="empty-actions"><button type="button" class="btn btn-quiet btn-sm" data-action="reset-history">Show all history</button></div>'
        : '';
      return `<div class="empty"><strong>${esc(title)}</strong><p>${esc(msg)}</p>${actions}</div>`;
    }
    const groups = [];
    const groupMap = new Map();
    items.forEach((item) => {
      const d = new Date(item.ts);
      const dayStr = dateKey(d);
      let g = groupMap.get(dayStr);
      if (!g) {
        g = { dayStr, items: [] };
        groupMap.set(dayStr, g);
        groups.push(g);
      }
      g.items.push(item);
    });
    return `<div class="timeline-list">${groups.map((g) => `
      <section class="timeline-day">
        <header class="timeline-day-head">
          <h2>${esc(historyDayLabel(g.dayStr))}</h2>
          <span>${g.items.length} event${g.items.length === 1 ? '' : 's'}</span>
        </header>
        <div class="timeline-rail">
          ${g.items.map((item) => {
            const meta = historyCategoryMeta(item.category);
            const dt = new Date(item.ts);
            const timeStr = dt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
            const fullStamp = dt.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'medium' });
            const detailsHtml = item.details && item.details.length
              ? `<ul class="timeline-details">${item.details.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>`
              : '';
            const footHtml = item.date
              ? `<div class="timeline-foot"><button type="button" class="link-btn" data-action="edit-day" data-date="${esc(item.date)}">Open ${esc(fmtDate(item.date))}</button></div>`
              : '';
            return `<article class="timeline-item">
              <span class="timeline-dot ${meta.cls}" aria-hidden="true"></span>
              <div class="timeline-top">
                <div class="timeline-who">
                  <span class="timeline-actor">${esc(item.actor || 'You')}</span>
                  <span class="timeline-badge ${meta.cls}">${esc(meta.label)}</span>
                </div>
                <time class="timeline-time" datetime="${esc(dt.toISOString())}" title="${esc(fullStamp)}">${esc(timeStr)}</time>
              </div>
              <div class="timeline-title">${esc(item.title)}</div>
              ${detailsHtml}
              ${footHtml}
            </article>`;
          }).join('')}
        </div>
      </section>
    `).join('')}</div>`;
  }

  function historyMetaUpdate(itemsCount, animate = true) {
    setTextChanged($('#history-filter-count'), String(itemsCount), animate);
    setTextChanged($('#history-filter-total'), String(historyLog.length), animate);
    setTextChanged($('#history-filter-unit'), historyLog.length === 1 ? 'event' : 'events', false);
    const resetLink = $('#history-reset-link');
    if (resetLink) {
      const showReset = hasActiveHistoryFilter();
      resetLink.classList.toggle('is-visible', showReset);
      if (showReset) { resetLink.removeAttribute('tabindex'); resetLink.removeAttribute('aria-hidden'); }
      else { resetLink.setAttribute('tabindex', '-1'); resetLink.setAttribute('aria-hidden', 'true'); }
    }
  }

  function syncHistoryControlsUi() {
    root.querySelectorAll('.history-toolbar [data-history-filter]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.historyFilter === historyFilter));
    });
    const personSel = $('#history-person-select');
    if (personSel) {
      const optsHtml = historyPersonOptionsHtml();
      if (personSel.dataset.sig !== optsHtml) {
        personSel.dataset.sig = optsHtml;
        personSel.innerHTML = optsHtml;
      }
      const matchedOpt = Array.from(personSel.options).find((o) => o.value.toLowerCase() === historyPersonFilter.toLowerCase());
      personSel.value = matchedOpt ? matchedOpt.value : 'all';
    }
  }

  function refreshHistoryTimelineTransition() {
    const tl = $('#history-timeline');
    if (!tl || !$('#history-filter-meta')) { renderCurrentPage(); return; }
    const items = filteredHistoryItems();
    const timelineHtml = historyTimelineHtml(items);
    historyMetaUpdate(items.length, !prefersReducedMotion());
    if (prefersReducedMotion() || tl.dataset.sig === timelineHtml) {
      tl.classList.remove('is-leaving', 'is-animating');
      setHtmlChanged(tl, timelineHtml, 'sig', timelineHtml, false);
      return;
    }
    const seq = historyFilterSeq;
    tl.classList.remove('is-animating');
    tl.classList.add('is-leaving');
    historyLeaveTimer = setTimeout(() => {
      if (seq !== historyFilterSeq || activePage !== 'history') return;
      historyLeaveTimer = 0;
      tl.classList.remove('is-leaving');
      tl.dataset.sig = timelineHtml;
      tl.innerHTML = timelineHtml;
      replayAnim(tl, 'is-animating');
    }, 145);
  }

  function applyHistoryFilter(nextFilter, { resetPerson = false } = {}) {
    const normalized = nextFilter || 'all';
    const nextPerson = resetPerson ? 'all' : historyPersonFilter;
    const tl = $('#history-timeline');
    if (historyFilter === normalized && historyPersonFilter === nextPerson && tl && !tl.classList.contains('is-leaving')) return;
    historyFilter = normalized;
    historyPersonFilter = nextPerson;
    historyFilterSeq += 1;
    clearTimeout(historyLeaveTimer);
    historyLeaveTimer = 0;
    syncHistoryControlsUi();
    refreshHistoryTimelineTransition();
  }

  function applyHistoryPersonFilter(nextPerson) {
    const normalized = String(nextPerson || '').trim() || 'all';
    const tl = $('#history-timeline');
    if (historyPersonFilter === normalized && tl && !tl.classList.contains('is-leaving')) return;
    historyPersonFilter = normalized;
    historyFilterSeq += 1;
    clearTimeout(historyLeaveTimer);
    historyLeaveTimer = 0;
    syncHistoryControlsUi();
    refreshHistoryTimelineTransition();
  }

  function renderHistory() {
    const items = filteredHistoryItems();
    const timelineHtml = historyTimelineHtml(items);
    const personOptionsHtml = historyPersonOptionsHtml();
    const showReset = hasActiveHistoryFilter();
    const filters = [
      ['all', 'All'],
      ['entry', 'Meals & money'],
      ['member', 'Members'],
      ['sync', 'Sync & alerts']
    ];
    root.innerHTML = `
      <section class="page-heading">
        <div><h1>History</h1><p>Chronological timeline of every update and notification — who changed what and when.</p></div>
        <div class="heading-actions history-heading-actions">
          <select class="text-input history-person-select" id="history-person-select" aria-label="Filter history by person">${personOptionsHtml}</select>
          <button class="btn btn-quiet btn-sm" id="history-clear-btn" data-action="clear-history" ${historyLog.length ? '' : 'hidden'}>${icon('trash')}Clear history</button>
        </div>
      </section>
      <section class="history-filter-strip" aria-label="Filter activity history">
        <div class="history-toolbar">
          <div class="seg" role="group" aria-label="Filter history">
            ${filters.map(([key, label]) => `<button type="button" data-history-filter="${key}" aria-pressed="${historyFilter === key}">${label}</button>`).join('')}
          </div>
          <div class="history-filter-meta" id="history-filter-meta">
            <span class="history-count" id="history-count">Showing <b id="history-filter-count">${items.length}</b> of <span id="history-filter-total">${historyLog.length}</span> <span id="history-filter-unit">event${historyLog.length === 1 ? '' : 's'}</span></span>
            <button type="button" class="link-btn history-reset-link${showReset ? ' is-visible' : ''}" id="history-reset-link" data-action="reset-history"${showReset ? '' : ' tabindex="-1" aria-hidden="true"'}>Show all history</button>
          </div>
        </div>
      </section>
      <div class="history-timeline-wrap" id="history-timeline">${timelineHtml}</div>`;
    const personSel = $('#history-person-select');
    if (personSel) personSel.dataset.sig = personOptionsHtml;
    const tl = $('#history-timeline');
    if (tl) tl.dataset.sig = timelineHtml;
    root.dataset.page = 'history';
  }

  function syncHistoryInPlace(animate = true) {
    const items = filteredHistoryItems();
    const timelineHtml = historyTimelineHtml(items);
    const clearBtn = $('#history-clear-btn');
    if (clearBtn) clearBtn.hidden = !historyLog.length;
    syncHistoryControlsUi();
    historyMetaUpdate(items.length, animate);
    setHtmlChanged($('#history-timeline'), timelineHtml, 'sig', timelineHtml, animate);
  }

  /* ---------------- Page routing ---------------- */
  function updateChrome(animate = false) {
    periodPicker.value = state.currentPeriod;
    setTextChanged($('#period-range'), `to ${fmtDate(periodEnd(), { day: 'numeric', month: 'short', year: 'numeric' })}`, animate);
    const isThisMonth = state.currentPeriod === thisMonthKey();
    const periodTodayBtn = $('#period-today');
    if (periodTodayBtn) {
      periodTodayBtn.classList.toggle('is-active', isThisMonth);
      periodTodayBtn.setAttribute('aria-pressed', String(isThisMonth));
      periodTodayBtn.textContent = 'This month';
    }
    document.querySelectorAll('.nav-item').forEach((b) => {
      const on = b.dataset.page === activePage;
      b.classList.toggle('active', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    document.title = `${{ overview: 'Overview', log: 'Daily log', members: 'Members', history: 'History', settings: 'Settings' }[activePage] || 'Overview'} · Hostel Ledger`;
    updateSaveChip();
  }

  function disconnectChartReveal() {
    if (chartRevealRaf) { cancelAnimationFrame(chartRevealRaf); chartRevealRaf = 0; }
    if (chartObserver) { chartObserver.disconnect(); chartObserver = null; }
  }

  function observeChartReveal() {
    disconnectChartReveal();
    const chartEl = $('#cash-flow-chart');
    if (!chartEl || chartEl.classList.contains('is-inview')) return;
    if (prefersReducedMotion() || typeof IntersectionObserver === 'undefined') {
      chartEl.classList.add('is-inview');
      return;
    }
    chartRevealRaf = requestAnimationFrame(() => {
      chartRevealRaf = 0;
      const el = $('#cash-flow-chart');
      if (!el || !el.isConnected || el.classList.contains('is-inview')) return;
      chartObserver = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            el.classList.add('is-inview');
            disconnectChartReveal();
            break;
          }
        }
      }, { threshold: 0.25, rootMargin: '0px 0px -24px 0px' });
      chartObserver.observe(el);
    });
  }

  function renderCurrentPage({ force = false, animate = true } = {}) {
    if (!force && root.dataset.page === activePage) {
      if (activePage === 'overview') syncOverviewInPlace(animate);
      else if (activePage === 'log') syncDailyLogInPlace(animate);
      else if (activePage === 'members') syncMembersInPlace(animate);
      else if (activePage === 'history') syncHistoryInPlace(animate);
      else syncSettingsInPlace(animate);
      updateChrome(animate);
      return;
    }
    disconnectChartReveal();
    const sc = root.querySelector('.log-scroll');
    const keep = sc ? { t: sc.scrollTop, l: sc.scrollLeft } : null;
    if (activePage === 'overview') renderOverview();
    else if (activePage === 'log') renderDailyLog();
    else if (activePage === 'members') renderMembers();
    else if (activePage === 'history') renderHistory();
    else renderSettings();
    if (keep && activePage === 'log') { const n = root.querySelector('.log-scroll'); if (n) { n.scrollTop = keep.t; n.scrollLeft = keep.l; } }
    if (activePage === 'overview') observeChartReveal();
    updateChrome(false);
  }

  function crossfadeRootRender(onAfterSwap) {
    clearTimeout(pageLeaveTimer);
    clearTimeout(pageEnterTimer);
    clearTimeout(logLeaveTimer);
    clearTimeout(memberLeaveTimer);
    clearTimeout(historyLeaveTimer);
    logLeaveTimer = 0;
    memberLeaveTimer = 0;
    historyLeaveTimer = 0;
    logFilterSeq += 1;
    memberFilterSeq += 1;
    historyFilterSeq += 1;
    const seq = ++pageNavSeq;
    updateChrome(false);
    const runSwap = () => {
      if (seq !== pageNavSeq) return;
      root.classList.remove('is-leaving');
      renderCurrentPage({ force: true, animate: false });
      replayAnim(root, 'enter');
      pageEnterTimer = setTimeout(() => { if (seq === pageNavSeq) root.classList.remove('enter'); }, 520);
      if (onAfterSwap) onAfterSwap();
    };
    if (prefersReducedMotion()) { runSwap(); return; }
    root.classList.remove('enter');
    root.classList.add('is-leaving');
    pageLeaveTimer = setTimeout(runSwap, 115);
  }

  function switchPage(page) {
    if (page === activePage) {
      window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
      return;
    }
    activePage = page;
    crossfadeRootRender(() => {
      window.scrollTo({ top: 0 });
      if (page === 'log') requestAnimationFrame(() => scrollLogToToday(false));
      if (page === 'settings' && window.HLCloud && window.HLCloud.isConnected() && window.HLPush) {
        refreshPushStatus(true).catch(() => {});
      }
    });
  }

  function scrollLogToToday(smooth = false) {
    const sc = root.querySelector('.log-scroll');
    const row = root.querySelector('tr.is-today') || root.querySelector(`tr[data-row-date="${defaultEntryDate()}"]`);
    if (sc && row) {
      const theadH = sc.querySelector('thead')?.offsetHeight || 72;
      const top = Math.max(0, sc.scrollTop + (row.getBoundingClientRect().top - sc.getBoundingClientRect().top) - theadH - 12);
      sc.scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' });
      if (smooth) {
        row.classList.remove('is-flash');
        void row.offsetWidth;
        row.classList.add('is-flash');
      }
    }
  }

  function setPeriod(key) {
    if (key === state.currentPeriod) return;
    state.currentPeriod = key;
    ensurePeriod(key);
    saveState(true);
    renderCurrentPage();
    if (activePage === 'log' && periodDays().includes(todayKey())) {
      requestAnimationFrame(() => scrollLogToToday(false));
    }
  }

  /* ---------------- Balance in hand history dialog ---------------- */
  function formatBalanceChangeStamp(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const dk = dateKey(d);
    const today = todayKey();
    const dayWord = dk === today ? 'Today' : dk === addDays(today, -1) ? 'Yesterday' : fmtDate(dk, { day: 'numeric', month: 'short', year: 'numeric' });
    const timeStr = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    return `${dayWord}, ${timeStr}`;
  }

  function ensureBalanceHistoryShell() {
    if (!balanceHistoryDialog || balanceHistoryDialog.querySelector('#bh-body')) return;
    balanceHistoryDialog.innerHTML = `<form class="bh-form" method="dialog">
      <div class="modal-head">
        <div>
          <h2 id="bh-title">Balance in hand history</h2>
          <p class="bh-subtitle" id="bh-subtitle"></p>
        </div>
        <button class="icon-btn" type="button" data-bh-close="1" aria-label="Close">${icon('close')}</button>
      </div>
      <div class="bh-summary">
        <div class="bh-stat"><span id="bh-prev-label">Previous</span><strong id="bh-prev-val">—</strong></div>
        <div class="bh-stat"><span>Last change</span><strong id="bh-delta-val">—</strong></div>
        <div class="bh-stat"><span>Current in hand</span><strong id="bh-cur-val">৳0</strong></div>
      </div>
      <div class="bh-toolbar">
        <div class="seg" role="tablist" aria-label="Balance history views">
          <button type="button" role="tab" id="bh-tab-changes" data-bh-tab="changes" aria-selected="true" aria-pressed="true">Changes (0)</button>
          <button type="button" role="tab" id="bh-tab-daily" data-bh-tab="daily" aria-selected="false" aria-pressed="false">Day by day (0)</button>
          <button type="button" role="tab" id="bh-tab-periods" data-bh-tab="periods" aria-selected="false" aria-pressed="false">All periods (0)</button>
        </div>
      </div>
      <div class="modal-body bh-body" id="bh-body"></div>
    </form>`;
  }

  function renderBalanceHistoryDialog({ animate = true } = {}) {
    if (!balanceHistoryDialog) return;
    const hadShell = !!balanceHistoryDialog.querySelector('#bh-body');
    ensureBalanceHistoryShell();
    const s = calc();
    const balInfo = previousBalanceDisplay(s);
    const days = periodDays();
    const changes = window.HLBalanceUtils && typeof window.HLBalanceUtils.getPeriodBalanceChanges === 'function'
      ? window.HLBalanceUtils.getPeriodBalanceChanges({
          periodKey: state.currentPeriod,
          periodDays: days,
          snapshotMap: balancePrevMap,
          historyLog
        })
      : [];
    const dailyRows = window.HLBalanceUtils && typeof window.HLBalanceUtils.buildDailyBalanceLedger === 'function'
      ? window.HLBalanceUtils.buildDailyBalanceLedger(s)
      : [];
    const periodRows = window.HLBalanceUtils && typeof window.HLBalanceUtils.buildPeriodBalanceList === 'function'
      ? window.HLBalanceUtils.buildPeriodBalanceList({
          periods: state.periods,
          currentPeriod: state.currentPeriod,
          snapshotMap: balancePrevMap,
          summarizePeriod: (k) => calc(k)
        })
      : [];

    if (!['changes', 'daily', 'periods'].includes(balanceHistoryTab)) balanceHistoryTab = 'changes';

    let bodyHtml = '';
    if (balanceHistoryTab === 'changes') {
      if (!changes.length) {
        bodyHtml = `<div class="empty"><strong>No balance changes recorded yet in ${esc(periodLabel())}</strong><p>${dailyRows.length ? 'Check “Day by day” to see each day’s running balance for this period.' : 'Record a deposit, expense, or cash withdrawal and every before/after balance update will be listed here.'}</p><div class="empty-actions">${dailyRows.length ? '<button type="button" class="btn btn-quiet btn-sm" data-bh-tab="daily">View day-by-day ledger</button>' : ''}<button type="button" class="btn btn-primary btn-sm" data-bh-quick-add="1">${icon('plus')}Record entry</button></div></div>`;
      } else {
        bodyHtml = `<div class="bh-change-list">${changes.map((item) => {
          const title = item.title || item.label || (item.date ? `Updated ${dayLabel(item.date)}` : 'Updated Balance in hand');
          const stamp = formatBalanceChangeStamp(item.ts);
          const metaParts = [item.actor || '', stamp, item.date ? fmtDate(item.date, { day: 'numeric', month: 'short' }) : ''].filter(Boolean);
          const canOpenDay = !!(item.date && days.includes(item.date));
          return `<article class="bh-change-row">
            <div class="bh-change-main">
              <div class="bh-change-title">${esc(title)}</div>
              ${metaParts.length ? `<div class="bh-change-meta">${metaParts.map((m) => `<span>${esc(m)}</span>`).join('<span aria-hidden="true">·</span>')}</div>` : ''}
              ${item.note ? `<p class="bh-change-note">${esc(item.note)}</p>` : ''}
            </div>
            <div class="bh-change-side">
              <div class="bh-flow">
                <span class="bh-prev">${money(item.prev)}</span>
                <span class="bh-arrow" aria-hidden="true">→</span>
                <strong class="bh-next ${item.next < 0 ? 'neg' : ''}">${money(item.next)}</strong>
              </div>
              <div class="bh-side-sub">
                <span class="bh-delta ${balClass(item.delta)}">${signedMoney(item.delta)}</span>
                ${canOpenDay ? `<button type="button" class="link-btn bh-open-day" data-bh-open-day="${esc(item.date)}">Open day</button>` : ''}
              </div>
            </div>
          </article>`;
        }).join('')}</div>`;
      }
    } else if (balanceHistoryTab === 'daily') {
      if (!dailyRows.length) {
        bodyHtml = `<div class="empty"><strong>No cash entries in ${esc(periodLabel())}</strong><p>Once you record deposits, expenses, or withdrawals, each day’s opening and closing Balance in hand will appear here.</p><div class="empty-actions"><button type="button" class="btn btn-primary btn-sm" data-bh-quick-add="1">${icon('plus')}Record entry</button></div></div>`;
      } else {
        bodyHtml = `<div class="table-scroll"><table class="stmt bh-table">
          <thead><tr><th>Date</th><th class="num">Opening</th><th class="num">Deposits</th><th class="num">Outflow</th><th class="num">Day net</th><th class="num">Closing</th><th></th></tr></thead>
          <tbody>${dailyRows.map((r) => `
            <tr>
              <td><button type="button" class="link-btn bh-date-link" data-bh-open-day="${esc(r.date)}">${esc(dayLabel(r.date))}</button></td>
              <td class="num" data-label="Opening">${money(r.opening)}</td>
              <td class="num" data-label="Deposits">${r.deposits > 0 ? `+${money(r.deposits)}` : '—'}</td>
              <td class="num" data-label="Outflow">${r.outflow > 0 ? `−${money(r.outflow)}` : '—'}</td>
              <td class="num ${balClass(r.dayNet)}" data-label="Day net">${signedMoney(r.dayNet)}</td>
              <td class="num ${r.closing < 0 ? 'neg' : ''}" data-label="Closing"><strong>${money(r.closing)}</strong></td>
              <td class="bh-row-action"><button type="button" class="link-btn" data-bh-open-day="${esc(r.date)}">Edit day</button></td>
            </tr>`).join('')}</tbody>
        </table></div>
        <p class="bh-footnote">Showing ${dailyRows.length} cash-active ${dailyRows.length === 1 ? 'day' : 'days'} in chronological reverse order · Period opens at ৳0.</p>`;
      }
    } else {
      if (!periodRows.length) {
        bodyHtml = '<div class="empty"><strong>No saved periods yet</strong><p>Start recording entries and every month’s closing Balance in hand will appear here.</p></div>';
      } else {
        bodyHtml = `<div class="bh-period-list">${periodRows.map((p) => `
          <article class="bh-period-row${p.isCurrent ? ' is-current' : ''}">
            <div class="bh-period-main">
              <div class="bh-period-title"><strong>${esc(periodLabel(p.periodKey))}</strong>${p.isCurrent ? '<span class="bh-current-mark">Current period</span>' : ''}</div>
              <div class="bh-change-meta">
                <span>${p.activeDays} active ${p.activeDays === 1 ? 'day' : 'days'}</span>
                <span aria-hidden="true">·</span>
                <span>Deposits ${money(p.deposits)}</span>
                <span aria-hidden="true">·</span>
                <span>Outflow ${money(p.expense + p.cashTaken)}</span>
              </div>
            </div>
            <div class="bh-period-side">
              <div class="bh-period-bal">
                <span>Ending balance</span>
                <strong class="${p.balanceInHand < 0 ? 'neg' : ''}">${money(p.balanceInHand)}</strong>
              </div>
              <button type="button" class="btn btn-quiet btn-sm" data-bh-open-period="${esc(p.periodKey)}">${p.isCurrent ? 'Day by day' : 'View records'}</button>
            </div>
          </article>`).join('')}</div>`;
      }
    }

    const shouldAnimate = animate && hadShell && balanceHistoryDialog.open && !prefersReducedMotion();
    const applyUpdate = () => {
      setTextChanged($('#bh-subtitle'), periodLabel(), shouldAnimate);
      setTextChanged($('#bh-prev-label'), balInfo.hasPrevious ? `Previous · ${balInfo.contextLabel}` : 'Previous', shouldAnimate);
      setTextChanged($('#bh-prev-val'), balInfo.hasPrevious ? money(balInfo.previous) : '—', shouldAnimate);
      const deltaEl = $('#bh-delta-val');
      if (deltaEl) {
        deltaEl.className = balClass(balInfo.delta);
        setTextChanged(deltaEl, balInfo.hasPrevious ? signedMoney(balInfo.delta) : '—', shouldAnimate);
      }
      const curEl = $('#bh-cur-val');
      if (curEl) {
        curEl.className = s.balanceInHand < 0 ? 'neg' : '';
        setTextChanged(curEl, money(s.balanceInHand), shouldAnimate);
      }

      const tabSpecs = [
        ['changes', `Changes (${changes.length})`],
        ['daily', `Day by day (${dailyRows.length})`],
        ['periods', `All periods (${periodRows.length})`]
      ];
      tabSpecs.forEach(([key, label]) => {
        const btn = $(`#bh-tab-${key}`);
        if (!btn) return;
        const active = balanceHistoryTab === key;
        btn.setAttribute('aria-selected', String(active));
        btn.setAttribute('aria-pressed', String(active));
        if (btn.textContent !== label) btn.textContent = label;
      });

      const bodyEl = $('#bh-body');
      if (bodyEl) {
        const bodyChanged = bodyEl.dataset.tab !== balanceHistoryTab || bodyEl.dataset.sig !== bodyHtml;
        if (bodyChanged) {
          bodyEl.dataset.tab = balanceHistoryTab;
          bodyEl.dataset.sig = bodyHtml;
          bodyEl.innerHTML = bodyHtml;
          bodyEl.scrollTop = 0;
          if (shouldAnimate) animateSwapContent(bodyEl, { duration: 220, y: 6 });
        }
      }
    };

    if (shouldAnimate) {
      withSmoothResize(balanceHistoryDialog, applyUpdate, { duration: 280 });
    } else {
      applyUpdate();
    }
  }

  function openBalanceHistory(tab = null) {
    if (!balanceHistoryDialog) return;
    if (tab && ['changes', 'daily', 'periods'].includes(tab)) {
      balanceHistoryTab = tab;
    } else {
      const s = calc();
      const hasChanges = window.HLBalanceUtils && window.HLBalanceUtils.getPeriodBalanceChanges({
        periodKey: state.currentPeriod,
        periodDays: periodDays(),
        snapshotMap: balancePrevMap,
        historyLog
      }).length > 0;
      const hasDaily = s.daily.some((d) => d.deposits > 0 || d.expense > 0 || d.cashTaken > 0);
      balanceHistoryTab = hasChanges ? 'changes' : (hasDaily ? 'daily' : 'periods');
    }
    renderBalanceHistoryDialog({ animate: false });
    if (!balanceHistoryDialog.open) {
      resetDialogState(balanceHistoryDialog);
      balanceHistoryDialog.showModal();
    }
  }

  if (balanceHistoryDialog) {
    balanceHistoryDialog.addEventListener('click', (ev) => {
      if (ev.target === balanceHistoryDialog) {
        closeDialogSmooth(balanceHistoryDialog, '');
        return;
      }
      const closeBtn = ev.target.closest('[data-bh-close]');
      if (closeBtn) {
        closeDialogSmooth(balanceHistoryDialog, '');
        return;
      }
      const tabBtn = ev.target.closest('[data-bh-tab]');
      if (tabBtn) {
        const nextTab = tabBtn.dataset.bhTab;
        if (nextTab && nextTab !== balanceHistoryTab) {
          balanceHistoryTab = nextTab;
          renderBalanceHistoryDialog({ animate: true });
        }
        return;
      }
      const openDayBtn = ev.target.closest('[data-bh-open-day]');
      if (openDayBtn) {
        const d = openDayBtn.dataset.bhOpenDay;
        closeDialogSmooth(balanceHistoryDialog, '');
        setTimeout(() => openEntry(d), prefersReducedMotion() ? 0 : 180);
        return;
      }
      const quickAddBtn = ev.target.closest('[data-bh-quick-add]');
      if (quickAddBtn) {
        closeDialogSmooth(balanceHistoryDialog, '');
        setTimeout(() => openEntry(), prefersReducedMotion() ? 0 : 180);
        return;
      }
      const openPeriodBtn = ev.target.closest('[data-bh-open-period]');
      if (openPeriodBtn) {
        const pk = openPeriodBtn.dataset.bhOpenPeriod;
        if (pk) {
          if (pk !== state.currentPeriod) setPeriod(pk);
          balanceHistoryTab = 'daily';
          renderBalanceHistoryDialog({ animate: true });
        }
      }
    });
    balanceHistoryDialog.addEventListener('cancel', (ev) => {
      ev.preventDefault();
      closeDialogSmooth(balanceHistoryDialog, '');
    });
  }

  /* ---------------- Entry dialog (record a whole day) ---------------- */
  function defaultEntryDate() {
    const days = periodDays();
    const t = todayKey();
    if (days.includes(t)) return t;
    const s = calc();
    let last = -1;
    s.daily.forEach((d, i) => { if (d.hasActivity) last = i; });
    return days[Math.min(last + 1, days.length - 1)];
  }

  function openEntry(date) {
    const days = periodDays();
    entryDate = date && days.includes(date) ? date : defaultEntryDate();
    renderEntry();
    if (!entryDialog.open) {
      resetDialogState(entryDialog);
      entryDialog.showModal();
    }
  }

  function renderEntry() {
    const days = periodDays(), idx = days.indexOf(entryDate);
    const e = getEntry(entryDate);
    const s = calc();
    const today = todayKey();
    const isToday = entryDate === today;
    const options = days.map((d, i) => `<option value="${d}" ${d === entryDate ? 'selected' : ''}>${esc(dayLabel(d))} · Day ${i + 1}${s.daily[i].hasActivity ? ' ●' : ''}</option>`).join('');
    const mealRows = state.members.map((m) => `<div class="e-row"><span class="e-name">${esc(m.name)}</span><div class="stepper"><button type="button" data-step="-1" data-m="${esc(m.id)}" aria-label="One less meal for ${esc(m.name)}">−</button><input class="e-in" data-f="meal" data-m="${esc(m.id)}" type="text" inputmode="decimal" autocomplete="off" placeholder="0" value="${e.meals[m.id] || ''}" aria-label="${esc(m.name)} meals" /><button type="button" data-step="1" data-m="${esc(m.id)}" aria-label="One more meal for ${esc(m.name)}">${icon('plus')}</button></div></div>`).join('');
    const depRows = state.members.map((m) => `<div class="e-row"><span class="e-name">${esc(m.name)}</span><div class="money-in"><i>৳</i><input class="e-in" data-f="deposit" data-m="${esc(m.id)}" type="text" inputmode="decimal" autocomplete="off" placeholder="0" value="${e.deposits[m.id] || ''}" aria-label="${esc(m.name)} deposit" /></div></div>`).join('');
    const withdrawalRows = e.withdrawals.map((w, i) => withdrawalRowHtml(w, i)).join('');
    entryForm.innerHTML = `
      <div class="modal-head"><h2 id="entry-title">Record entry<span class="entry-today-tag${isToday ? ' is-visible' : ''}" id="entry-today-tag" aria-hidden="${!isToday}">Today</span></h2><button class="icon-btn" type="button" data-e="cancel" aria-label="Close">${icon('close')}</button></div>
      <div class="day-nav"><button class="icon-btn" type="button" data-e="prev" aria-label="Previous day" ${idx <= 0 ? 'disabled' : ''}>${icon('chevL')}</button><select id="entry-date" aria-label="Day">${options}</select><div class="entry-day-actions${isToday ? ' is-today' : ''}" id="entry-day-actions"><button class="btn btn-quiet btn-sm entry-today-btn" type="button" data-e="today" aria-hidden="${isToday}"${isToday ? ' tabindex="-1"' : ''}>Today</button><button class="btn btn-primary btn-sm entry-nav-save" type="submit">Save</button></div><button class="icon-btn" type="button" data-e="next" aria-label="Next day" ${idx >= days.length - 1 ? 'disabled' : ''}>${icon('chevR')}</button></div>
      <div class="modal-body">
        <div class="entry-cols"><div class="entry-meals-col"><h3>Meals eaten</h3>${mealRows}</div>
        <div class="entry-deps-col"><h3>Member deposits (৳)</h3>${depRows}</div>
        <div class="quick-fill"><div class="quick-fill-left"><button type="button" class="btn btn-quiet btn-sm" data-e="all1"><span class="quick-label-full">Everyone 1 meal</span><span class="quick-label-short">All 1 meal</span></button><button type="button" class="btn btn-quiet btn-sm" data-e="copy-prev" ${idx <= 0 ? 'disabled' : ''}><span class="quick-label-full">Same as yesterday</span><span class="quick-label-short">Copy yesterday</span></button></div></div></div>
        <div class="entry-shared"><div><h3>Extra deposit to shared pool (৳)</h3><div class="money-in"><i>৳</i><input class="e-in e-in-wide" data-f="extra" type="text" inputmode="decimal" autocomplete="off" placeholder="0" value="${e.extra || ''}" aria-label="Extra deposit" /></div></div>
        <div><h3>Kitchen expense today (৳)</h3><div class="money-in"><i>৳</i><input class="e-in e-in-wide" data-f="expense" type="text" inputmode="decimal" autocomplete="off" placeholder="0" value="${e.expense || ''}" aria-label="Kitchen expense" /></div></div></div>
        <section class="withdrawal-section" aria-labelledby="withdrawal-heading">
          <div class="withdrawal-head"><div><h3 id="withdrawal-heading">Cash withdrawals</h3><p>Add one separate record each time someone takes cash.</p></div><button type="button" class="btn btn-quiet btn-sm" data-e="add-withdrawal">${icon('plus')}Add withdrawal</button></div>
          <div class="withdrawal-list" id="withdrawal-list">${withdrawalRows || '<div class="withdrawals-empty">No cash withdrawn on this day.</div>'}</div>
          <p class="withdrawal-note">A member withdrawal reduces that person’s net paid amount. “Shared / other” reduces shared cash only.</p>
        </section>
        <div class="entry-sum" id="entry-sum">
          <div class="entry-sum-row">
            <span>Meals <b data-entry-sum="meals"></b></span>
            <span>${responsiveLabel('Gross deposits', 'Deposits')} <b data-entry-sum="deposits"></b></span>
            <span>Expense <b data-entry-sum="expense"></b></span>
            <span>Withdrawals <b data-entry-sum="withdrawals"></b></span>
          </div>
          <div class="entry-sum-balance" id="entry-sum-balance">
            <span class="entry-bal-label">Balance in hand</span>
            <div class="entry-bal-flow">
              <span class="entry-bal-prev" data-entry-sum="prevBal"></span>
              <span class="entry-bal-arrow" aria-hidden="true">→</span>
              <strong class="entry-bal-next" data-entry-sum="nextBal"></strong>
              <span class="entry-bal-delta" data-entry-sum="balDelta"></span>
            </div>
          </div>
        </div>
      </div>`;
    updateEntrySummary();
  }

  function withdrawalRowHtml(withdrawal = {}, index = 0) {
    const id = String(withdrawal.id || makeId());
    const options = state.members.map((m) => `<option value="${esc(m.id)}" ${m.id === withdrawal.takenBy ? 'selected' : ''}>${esc(m.name)}</option>`).join('');
    return `<div class="withdrawal-item" data-wid="${esc(id)}">
      <div class="withdrawal-item-head"><strong>Withdrawal ${index + 1}</strong><button type="button" class="withdrawal-remove" data-e="remove-withdrawal" data-wid="${esc(id)}" aria-label="Remove withdrawal ${index + 1}" title="Remove withdrawal ${index + 1}">${icon('close')}</button></div>
      <label class="withdrawal-field"><span>Amount (৳)</span><div class="money-in"><i>৳</i><input class="e-in" data-f="withdrawal-amount" data-wid="${esc(id)}" type="text" inputmode="decimal" autocomplete="off" placeholder="0" value="${withdrawal.amount ? esc(String(withdrawal.amount)) : ''}" aria-label="Withdrawal ${index + 1} amount" /></div></label>
      <label class="withdrawal-field"><span>Taken by</span><select class="text-input" data-f="withdrawal-taker" data-wid="${esc(id)}" aria-label="Who took withdrawal ${index + 1}"><option value="" ${!withdrawal.takenBy ? 'selected' : ''}>Shared / other</option>${options}</select></label>
    </div>`;
  }

  function pulseEntryNode(el) {
    if (!el || prefersReducedMotion()) return;
    el.classList.remove('is-entry-changed');
    requestAnimationFrame(() => {
      if (entryDialog.open && el.isConnected) el.classList.add('is-entry-changed');
    });
  }

  function syncEntryValue(input, nextRaw) {
    if (!input) return;
    const nextStr = nonNegative(nextRaw) > 0 ? String(nextRaw) : '';
    const changed = nonNegative(input.value) !== nonNegative(nextStr);
    if (input.value !== nextStr) input.value = nextStr;
    if (changed) pulseEntryNode(input);
  }

  const entryInputs = () => Array.from(entryForm.querySelectorAll('input[data-f], select[data-f]'));
  function readWithdrawalDrafts() {
    return Array.from(entryForm.querySelectorAll('.withdrawal-item')).map((row) => ({
      id: row.dataset.wid || makeId(),
      amount: row.querySelector('[data-f="withdrawal-amount"]')?.value || '',
      takenBy: row.querySelector('[data-f="withdrawal-taker"]')?.value || ''
    }));
  }
  function validWithdrawalDrafts() {
    return readWithdrawalDrafts().map((w) => ({ id: w.id, amount: nonNegative(w.amount), takenBy: w.takenBy }))
      .filter((w) => w.amount > 0);
  }
  function readEntryTotals() {
    let meals = 0, dep = 0, extra = 0, expense = 0;
    entryInputs().forEach((i) => {
      if (i.dataset.f === 'withdrawal-taker') return;
      const v = nonNegative(i.value);
      if (i.dataset.f === 'meal') meals += v; else if (i.dataset.f === 'deposit') dep += v;
      else if (i.dataset.f === 'extra') extra = v; else if (i.dataset.f === 'expense') expense = v;
    });
    const withdrawals = validWithdrawalDrafts();
    const cashTaken = sumWithdrawals(withdrawals);
    return { meals, dep, extra, expense, cashTaken, withdrawalCount: withdrawals.length };
  }
  function updateEntrySummary({ animate = false } = {}) {
    const t = readEntryTotals();
    const el = $('#entry-sum');
    if (!el) return;
    const s = calc();
    const savedDayEntry = getEntry(entryDate);
    const preview = window.HLBalanceUtils && typeof window.HLBalanceUtils.computeEntryBalancePreview === 'function'
      ? window.HLBalanceUtils.computeEntryBalancePreview({
          savedPeriodBalance: s.balanceInHand,
          savedDayEntry,
          draftDayTotals: t
        })
      : { previousBalance: round2(s.balanceInHand), projectedBalance: round2(s.balanceInHand), deltaFromSaved: 0 };

    const values = {
      meals: num(t.meals),
      deposits: money(t.dep + t.extra),
      expense: money(t.expense),
      withdrawals: `${t.withdrawalCount} · ${money(t.cashTaken)}`,
      prevBal: money(preview.previousBalance),
      nextBal: money(preview.projectedBalance),
      balDelta: Math.abs(preview.deltaFromSaved) >= 0.01 ? signedMoney(preview.deltaFromSaved) : 'No change'
    };
    Object.entries(values).forEach(([key, text]) => {
      const target = el.querySelector(`[data-entry-sum="${key}"]`);
      if (!target) return;
      if (key === 'nextBal') target.className = `entry-bal-next ${preview.projectedBalance < 0 ? 'neg' : ''}`;
      if (key === 'balDelta') target.className = `entry-bal-delta ${balClass(preview.deltaFromSaved)}`;
      if (target.textContent === text) return;
      target.textContent = text;
      if (animate) pulseEntryNode(target);
    });
  }
  function resizeEntrySection(mutateFn) {
    if (!entryDialog || !entryDialog.open || prefersReducedMotion()) {
      mutateFn();
      return;
    }
    const list = $('#withdrawal-list');
    const beforeListH = list ? list.getBoundingClientRect().height : 0;
    const resizedDialog = withSmoothResize(entryDialog, mutateFn, { duration: 260 });
    if (!resizedDialog && list && list.isConnected) {
      const afterListH = list.getBoundingClientRect().height;
      if (beforeListH > 0 && afterListH > 0 && Math.abs(afterListH - beforeListH) >= 2 && typeof list.animate === 'function') {
        cancelSmoothResize(list);
        const anim = list.animate(
          [{ height: `${beforeListH}px`, overflow: 'hidden' }, { height: `${afterListH}px`, overflow: 'hidden' }],
          { duration: 240, easing: MOTION_CURVE }
        );
        modalResizeAnimations.set(list, anim);
        const cleanup = () => { if (modalResizeAnimations.get(list) === anim) modalResizeAnimations.delete(list); };
        anim.addEventListener('finish', cleanup, { once: true });
        anim.addEventListener('cancel', cleanup, { once: true });
      }
    }
  }

  function renderWithdrawalDrafts(drafts, { appendOnly = false } = {}) {
    const list = $('#withdrawal-list');
    if (!list) return;
    resizeEntrySection(() => {
      if (!drafts.length) {
        list.innerHTML = '<div class="withdrawals-empty">No cash withdrawn on this day.</div>';
        animateSwapContent(list, { duration: 200, y: 4 });
      } else if (appendOnly && list.querySelector('.withdrawal-item')) {
        const idx = drafts.length - 1;
        const w = drafts[idx];
        list.insertAdjacentHTML('beforeend', withdrawalRowHtml({ ...w, amount: w.amount === '' ? 0 : w.amount }, idx));
      } else {
        list.innerHTML = drafts.map((w, i) => withdrawalRowHtml({ ...w, amount: w.amount === '' ? 0 : w.amount }, i)).join('');
      }
      updateEntrySummary({ animate: true });
    });
  }
  function syncWithdrawalsToEntry(withdrawals) {
    const list = $('#withdrawal-list');
    if (!list) return;
    const nextList = Array.isArray(withdrawals) ? withdrawals : [];
    const curItems = Array.from(list.querySelectorAll('.withdrawal-item'));
    if (nextList.length === 0) {
      if (curItems.length > 0 || !list.querySelector('.withdrawals-empty')) {
        list.innerHTML = '<div class="withdrawals-empty">No cash withdrawn on this day.</div>';
        pulseEntryNode(list.firstElementChild);
      }
      return;
    }
    if (curItems.length === 0) {
      list.innerHTML = nextList.map((w, i) => withdrawalRowHtml(w, i)).join('');
      return;
    }
    const common = Math.min(curItems.length, nextList.length);
    for (let i = 0; i < common; i++) {
      const row = curItems[i];
      const w = nextList[i];
      const id = String(w.id || makeId());
      row.dataset.wid = id;
      const rm = row.querySelector('[data-e="remove-withdrawal"]');
      if (rm) rm.dataset.wid = id;
      const amtIn = row.querySelector('[data-f="withdrawal-amount"]');
      if (amtIn) {
        amtIn.dataset.wid = id;
        syncEntryValue(amtIn, w.amount);
      }
      const takerSel = row.querySelector('[data-f="withdrawal-taker"]');
      if (takerSel) {
        takerSel.dataset.wid = id;
        const nextTaker = w.takenBy || '';
        if (takerSel.value !== nextTaker) {
          takerSel.value = nextTaker;
          pulseEntryNode(takerSel);
        }
      }
    }
    if (curItems.length > nextList.length) {
      for (let i = nextList.length; i < curItems.length; i++) curItems[i].remove();
    } else if (nextList.length > curItems.length) {
      const extraHtml = nextList.slice(curItems.length).map((w, j) => withdrawalRowHtml(w, curItems.length + j)).join('');
      list.insertAdjacentHTML('beforeend', extraHtml);
    }
  }
  function syncEntryToDate(nextDate, rebuildOptions = false) {
    const days = periodDays();
    const dateChanged = entryDate !== nextDate;
    entryDate = nextDate;
    const idx = days.indexOf(entryDate);
    const e = getEntry(entryDate);
    const s = calc();
    const today = todayKey();
    const isToday = entryDate === today;

    const todayTag = $('#entry-today-tag');
    if (todayTag) {
      todayTag.classList.toggle('is-visible', isToday);
      todayTag.setAttribute('aria-hidden', String(!isToday));
    }

    const dateSel = $('#entry-date');
    if (dateSel) {
      if (rebuildOptions) {
        dateSel.innerHTML = days.map((d, i) => `<option value="${d}" ${d === entryDate ? 'selected' : ''}>${esc(dayLabel(d))} · Day ${i + 1}${s.daily[i].hasActivity ? ' ●' : ''}</option>`).join('');
      } else {
        Array.from(dateSel.options).forEach((opt, i) => {
          const d = days[i];
          if (!d) return;
          const nextText = `${dayLabel(d)} · Day ${i + 1}${s.daily[i].hasActivity ? ' ●' : ''}`;
          if (opt.textContent !== nextText) opt.textContent = nextText;
        });
        dateSel.value = entryDate;
      }
      if (dateChanged) pulseEntryNode(dateSel);
    }

    const prevBtn = entryForm.querySelector('[data-e="prev"]');
    const nextBtn = entryForm.querySelector('[data-e="next"]');
    const todayBtn = entryForm.querySelector('[data-e="today"]');
    const dayActions = $('#entry-day-actions');
    const navSaveBtn = entryForm.querySelector('.entry-nav-save');
    const copyPrevBtn = entryForm.querySelector('[data-e="copy-prev"]');
    const prevFocus = document.activeElement;
    if (prevBtn) prevBtn.disabled = idx <= 0;
    if (nextBtn) nextBtn.disabled = idx >= days.length - 1;
    if (copyPrevBtn) copyPrevBtn.disabled = idx <= 0;
    if (dayActions) dayActions.classList.toggle('is-today', isToday);
    if (todayBtn) {
      todayBtn.setAttribute('aria-hidden', String(isToday));
      if (isToday) todayBtn.setAttribute('tabindex', '-1');
      else todayBtn.removeAttribute('tabindex');
    }
    if (prevFocus && entryForm.contains(prevFocus) && (prevFocus.disabled || prevFocus.hidden || (prevFocus === todayBtn && isToday))) {
      const fallback = prevFocus === prevBtn ? nextBtn : prevFocus === nextBtn ? prevBtn : prevFocus === todayBtn ? navSaveBtn : null;
      (fallback && !fallback.disabled && !fallback.hidden ? fallback : dateSel)?.focus();
    }

    entryForm.querySelectorAll('input[data-f="meal"]').forEach((input) => {
      syncEntryValue(input, e.meals[input.dataset.m]);
    });
    entryForm.querySelectorAll('input[data-f="deposit"]').forEach((input) => {
      syncEntryValue(input, e.deposits[input.dataset.m]);
    });
    syncEntryValue(entryForm.querySelector('input[data-f="extra"]'), e.extra);
    syncEntryValue(entryForm.querySelector('input[data-f="expense"]'), e.expense);
    resizeEntrySection(() => {
      syncWithdrawalsToEntry(e.withdrawals);
      updateEntrySummary({ animate: true });
    });
  }
  function commitEntry() {
    if (blockIfRecoveryNeeded()) return false;
    const prevBal = calc().balanceInHand;
    const before = snapshotEntry(getEntry(entryDate));
    const fields = entryInputs();
    fields.filter((i) => !['withdrawal-amount', 'withdrawal-taker'].includes(i.dataset.f))
      .forEach((i) => setEntryValue(entryDate, i.dataset.f, i.dataset.m || null, i.value));
    setEntryWithdrawals(entryDate, validWithdrawalDrafts());
    const after = snapshotEntry(getEntry(entryDate));
    const afterBal = calc().balanceInHand;
    const balDelta = round2(afterBal - prevBal);
    const details = describeLocalDayDiff(entryDate, before, after);
    const saved = saveState();
    lastCommittedBalance = null;
    if (saved) {
      const label = dayLabel(entryDate);
      const hadAny = entryHasActivity(before);
      const hasAny = entryHasActivity(after);
      const entryTitle = !hasAny ? `Cleared ${label}` : hadAny ? `Updated ${label}` : `Added ${label}`;
      const snap = recordPeriodBalanceChange(state.currentPeriod, prevBal, afterBal, {
        label: `Before ${fmtDate(entryDate)} update`,
        title: entryTitle,
        note: details.slice(0, 3).join(' · '),
        actor: localActorName(),
        date: entryDate
      });
      if (snap || Math.abs(balDelta) >= 0.01) {
        lastCommittedBalance = { prev: round2(prevBal), next: round2(afterBal), delta: balDelta };
      }
      if (details.length) {
        const historyDetails = Math.abs(balDelta) >= 0.01
          ? details.concat([`Balance in hand: ${money(prevBal)} → ${money(afterBal)} (${signedMoney(balDelta)})`])
          : details;
        recordHistoryItem({
          actor: localActorName(),
          category: 'entry',
          title: entryTitle,
          details: historyDetails,
          date: entryDate,
          source: 'local'
        });
      }
    }
    renderCurrentPage();
    if (!saved) showToast('This entry could not be saved in this browser. Download a backup before leaving.', { error: true });
    return saved;
  }
  function gotoEntryDay(date) {
    if (!date || date === entryDate) return;
    if (commitEntry()) syncEntryToDate(date);
  }

  entryForm.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (!commitEntry()) return;
    const change = lastCommittedBalance;
    lastCommittedBalance = null;
    closeDialogSmooth(entryDialog);
    const actor = localActorName();
    if (change && Math.abs(change.delta) >= 0.01) {
      showToast(`Saved ${fmtDate(entryDate, { weekday: 'short', day: 'numeric', month: 'short' })} · Balance in hand: ${money(change.prev)} → ${money(change.next)} (${signedMoney(change.delta)})`, { duration: 4800 });
    } else {
      showToast(`Saved ${fmtDate(entryDate, { weekday: 'short', day: 'numeric', month: 'short' })} · Done by ${actor}.`);
    }
  });
  entryForm.addEventListener('input', (ev) => {
    const i = ev.target.closest('input[data-f]');
    if (!i) return;
    if (i.dataset.f !== 'takenBy') {
      const c = cleanTyped(i.value);
      if (c !== i.value) i.value = c;
    }
    updateEntrySummary({ animate: true });
  });
  entryForm.addEventListener('focusin', (ev) => { if (ev.target.matches('input[data-f]')) ev.target.select(); });
  entryForm.addEventListener('change', (ev) => {
    if (ev.target.id === 'entry-date') gotoEntryDay(ev.target.value);
    else if (ev.target.matches('[data-f="withdrawal-taker"]')) updateEntrySummary({ animate: true });
  });
  entryForm.addEventListener('click', (ev) => {
    const step = ev.target.closest('[data-step]');
    if (step) {
      const input = entryForm.querySelector(`input[data-f="meal"][data-m="${step.dataset.m}"]`);
      if (!input) return;
      const nextVal = Math.max(0, round3(toNumber(input.value) + Number(step.dataset.step)));
      syncEntryValue(input, nextVal);
      updateEntrySummary({ animate: true });
      return;
    }
    const b = ev.target.closest('[data-e]');
    if (!b) return;
    const days = periodDays(), idx = days.indexOf(entryDate), act = b.dataset.e;
    if (act === 'cancel') closeDialogSmooth(entryDialog);
    else if (act === 'add-withdrawal') {
      const drafts = readWithdrawalDrafts();
      drafts.push({ id: makeId(), amount: '', takenBy: '' });
      renderWithdrawalDrafts(drafts, { appendOnly: true });
      const latest = entryForm.querySelector('.withdrawal-item:last-child [data-f="withdrawal-amount"]');
      latest?.focus();
    }
    else if (act === 'remove-withdrawal') {
      const row = b.closest('.withdrawal-item');
      const wid = b.dataset.wid;
      if (row && !prefersReducedMotion()) {
        row.classList.add('is-removing');
        setTimeout(() => renderWithdrawalDrafts(readWithdrawalDrafts().filter((w) => w.id !== wid)), 145);
      } else {
        renderWithdrawalDrafts(readWithdrawalDrafts().filter((w) => w.id !== wid));
      }
      return;
    }
    else if (act === 'prev' && idx > 0) gotoEntryDay(days[idx - 1]);
    else if (act === 'next' && idx < days.length - 1) gotoEntryDay(days[idx + 1]);
    else if (act === 'today') {
      const today = todayKey();
      if (days.includes(today)) {
        if (entryDate !== today) gotoEntryDay(today);
      } else if (commitEntry()) {
        state.currentPeriod = thisMonthKey();
        ensurePeriod(state.currentPeriod);
        saveState(true);
        renderCurrentPage();
        syncEntryToDate(today, true);
      }
    }
    else if (act === 'all1') {
      entryForm.querySelectorAll('input[data-f="meal"]').forEach((i) => syncEntryValue(i, 1));
      updateEntrySummary({ animate: true });
    }
    else if (act === 'copy-prev' && idx > 0) {
      const prev = getEntry(days[idx - 1]);
      entryForm.querySelectorAll('input[data-f="meal"]').forEach((i) => syncEntryValue(i, prev.meals[i.dataset.m] || ''));
      updateEntrySummary({ animate: true });
    }
    else updateEntrySummary();
  });

  /* ---------------- Members actions ---------------- */
  function openMemberDialog(mode, id = null) {
    editingMemberId = mode === 'edit' ? id : null;
    const m = editingMemberId ? state.members.find((x) => x.id === editingMemberId) : null;
    $('#member-title').textContent = m ? 'Rename member' : 'Add a member';
    $('#member-name').value = m ? m.name : '';
    $('#member-save').textContent = m ? 'Save name' : 'Add member';
    resetDialogState(memberDialog);
    memberDialog.showModal();
    setTimeout(() => { const i = $('#member-name'); i.focus(); i.select(); }, 30);
  }
  $('#member-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (blockIfRecoveryNeeded()) return;
    const name = $('#member-name').value.trim().slice(0, 32);
    if (!name) return;
    if (state.members.some((m) => m.name.toLowerCase() === name.toLowerCase() && m.id !== editingMemberId)) { showToast(`${name} is already added.`, { error: true }); return; }
    let historyEntry = null;
    if (editingMemberId) {
      const target = state.members.find((m) => m.id === editingMemberId);
      if (!target) return;
      const prevName = target.name;
      target.name = name;
      if (prevName !== name) {
        historyEntry = {
          actor: localActorName(),
          category: 'member',
          title: `Renamed member ${prevName} → ${name}`,
          details: [`Previous name: ${prevName}`, `New name: ${name}`],
          source: 'local'
        };
      }
      showToast('Name updated.');
    } else {
      const dropped = dropUnusedPlaceholder();
      state.members.push({ id: makeId(), name });
      historyEntry = {
        actor: localActorName(),
        category: 'member',
        title: `Added member ${name}`,
        details: dropped ? [`Removed unused placeholder “${PLACEHOLDER_NAME}”`] : [`Total members: ${state.members.length}`],
        source: 'local'
      };
      showToast(dropped ? `${name} added. Placeholder “${PLACEHOLDER_NAME}” removed.` : `${name} added.`);
    }
    saveState();
    if (historyEntry) recordHistoryItem(historyEntry);
    closeDialogSmooth(memberDialog); renderCurrentPage();
  });
  $('#member-close').addEventListener('click', () => closeDialogSmooth(memberDialog));
  $('#member-cancel').addEventListener('click', () => closeDialogSmooth(memberDialog));

  /* The starter member "Demo User" is only a placeholder: once real members arrive and it holds no figures, it goes away. */
  function dropUnusedPlaceholder() {
    const ph = state.members.find((m) => m.id === PLACEHOLDER_ID && (m.name === PLACEHOLDER_NAME || m.name === 'User'));
    if (!ph) return false;
    const used = Object.values(state.periods).some((p) => Object.values((p && p.entries) || {}).some((e) =>
      (e.meals && e.meals[ph.id]) || (e.deposits && e.deposits[ph.id]) || (Array.isArray(e.withdrawals) && e.withdrawals.some((w) => w.takenBy === ph.id))));
    if (used) return false;
    state.members = state.members.filter((m) => m !== ph);
    return true;
  }

  async function removeMember(id) {
    if (blockIfRecoveryNeeded()) return;
    const memberIdx = state.members.findIndex((m) => m.id === id);
    const member = memberIdx >= 0 ? state.members[memberIdx] : null;
    if (!member) return;
    if (state.members.length <= 1) { showToast('At least one member must remain.', { error: true }); return; }
    const ok = await askConfirm({ title: `Remove ${member.name}?`, message: 'Their meals and deposits will be removed from every saved period. Any cash withdrawals assigned to them will remain recorded as shared / other. You can undo right after.', confirmLabel: 'Remove member', danger: true, confirmationText: member.name, confirmationPrompt: `Type ${member.name} to confirm member removal.`, confirmationPromptHtml: `Type <strong>${esc(member.name)}</strong> to confirm member removal.` });
    if (!ok) return;
    const prevBal = calc().balanceInHand;
    const removedMember = { id: member.id, name: member.name };
    const removedData = [];
    state.members = state.members.filter((m) => m.id !== id);
    for (const [periodKey, p] of Object.entries(state.periods)) {
      for (const [date, e] of Object.entries(p.entries || {})) {
        const meal = e.meals && e.meals[id];
        const deposit = e.deposits && e.deposits[id];
        const wdIds = Array.isArray(e.withdrawals) ? e.withdrawals.filter((w) => w.takenBy === id).map((w) => w.id) : [];
        const legacyTakenBy = !Array.isArray(e.withdrawals) && e.takenBy === id;
        if (meal || deposit || wdIds.length || legacyTakenBy) {
          removedData.push({ periodKey, date, meal, deposit, wdIds, legacyTakenBy });
        }
        if (e.meals) delete e.meals[id];
        if (e.deposits) delete e.deposits[id];
        if (Array.isArray(e.withdrawals)) e.withdrawals.forEach((w) => { if (w.takenBy === id) w.takenBy = ''; });
        else if (e.takenBy === id) e.takenBy = '';
        if (!entryHasActivity(e)) delete p.entries[date];
      }
    }
    const afterBal = calc().balanceInHand;
    recordPeriodBalanceChange(state.currentPeriod, prevBal, afterBal, {
      label: `Before removing ${removedMember.name}`,
      title: `Removed member ${removedMember.name}`,
      actor: localActorName(),
      note: 'Member deposits and records removed'
    });
    saveState();
    recordHistoryItem({
      actor: localActorName(),
      category: 'member',
      title: `Removed member ${removedMember.name}`,
      details: ['Meals and deposits removed from saved periods'],
      source: 'local'
    });
    renderCurrentPage();
    showToast(`${removedMember.name} removed.`, { action: { label: 'Undo', fn: () => {
      const preUndoBal = calc().balanceInHand;
      if (!state.members.some((m) => m.id === removedMember.id)) {
        const insertAt = Math.min(memberIdx, state.members.length);
        state.members.splice(insertAt, 0, removedMember);
      }
      removedData.forEach(({ periodKey, date, meal, deposit, wdIds, legacyTakenBy }) => {
        const period = ensurePeriod(periodKey);
        if (!period.entries[date]) period.entries[date] = { meals: {}, deposits: {}, extra: 0, expense: 0, withdrawals: [] };
        const entry = period.entries[date];
        if (meal) { entry.meals = entry.meals || {}; entry.meals[removedMember.id] = meal; }
        if (deposit) { entry.deposits = entry.deposits || {}; entry.deposits[removedMember.id] = deposit; }
        if (wdIds.length && Array.isArray(entry.withdrawals)) {
          const idSet = new Set(wdIds);
          entry.withdrawals.forEach((w) => { if (idSet.has(w.id)) w.takenBy = removedMember.id; });
        }
        if (legacyTakenBy && !Array.isArray(entry.withdrawals)) entry.takenBy = removedMember.id;
      });
      const postUndoBal = calc().balanceInHand;
      recordPeriodBalanceChange(state.currentPeriod, preUndoBal, postUndoBal, {
        label: `Before restoring ${removedMember.name}`,
        title: `Restored member ${removedMember.name}`,
        actor: localActorName(),
        note: 'Undid member removal'
      });
      saveState();
      recordHistoryItem({
        actor: localActorName(),
        category: 'member',
        title: `Restored member ${removedMember.name}`,
        details: ['Undid member removal'],
        source: 'local'
      });
      renderCurrentPage();
      showToast(`${removedMember.name} restored.`);
    } } });
  }

  /* ---------------- Files: download helpers ---------------- */
  function download(filename, content, mime) {
    const url = URL.createObjectURL(new Blob([content], { type: mime }));
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function downloadRecoveryCopy() {
    if (typeof rawSavedData !== 'string' || !rawSavedData.length) {
      showToast('No readable original data copy is available in this browser.', { error: true });
      return;
    }
    download(`hostel-ledger-recovery-copy-${todayKey()}.json`, rawSavedData, 'application/json;charset=utf-8');
    showToast('Original saved data downloaded without changes.');
  }

  function exportBackup() {
    if (storageLoadError) { downloadRecoveryCopy(); return; }
    state.lastBackup = new Date().toISOString();
    saveState();
    download(`hostel-ledger-backup-${todayKey()}.json`, JSON.stringify(state, null, 2), 'application/json;charset=utf-8');
    recordHistoryItem({
      actor: localActorName(),
      category: 'backup',
      title: 'Downloaded backup (.json)',
      details: [`${state.members.length} ${state.members.length === 1 ? 'member' : 'members'} · ${countEntries()} ${countEntries() === 1 ? 'day' : 'days'}`],
      source: 'local'
    });
    showToast('Backup downloaded. Keep it somewhere safe.');
    if (activePage === 'overview' || activePage === 'settings') renderCurrentPage();
  }

  /* ---------------- Lazy Excel (.xlsx) & CSV loader ---------------- */
  let xlsxLoaderPromise = null;
  function loadXlsxIo() {
    if (window.hlXlsxIo) return Promise.resolve(window.hlXlsxIo);
    if (!xlsxLoaderPromise) {
      xlsxLoaderPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'xlsx-io.js';
        s.async = true;
        s.onload = () => (window.hlXlsxIo ? resolve(window.hlXlsxIo) : reject(new Error('Excel tools failed to initialize.')));
        s.onerror = () => {
          xlsxLoaderPromise = null;
          reject(new Error('Could not load Excel tools. Please check your connection.'));
        };
        document.head.appendChild(s);
      });
    }
    return xlsxLoaderPromise;
  }
  const xlsxContext = () => ({
    round3, calc, periodLabel, getEntry, nonNegative, statusFor, periodDays, download, showToast,
    blockIfRecoveryNeeded, ensurePeriod, dateKey, dateFromKey, periodLen, addDays, sumWithdrawals,
    fmtDate, askConfirm, makeId,
    saveState: (...args) => {
      const prevBal = calc().balanceInHand;
      const ok = saveState(...args);
      const nextBal = calc().balanceInHand;
      recordPeriodBalanceChange(state.currentPeriod, prevBal, nextBal, {
        label: 'Before file import',
        title: 'Imported Excel / CSV',
        actor: localActorName(),
        note: 'Updated ledger from imported file'
      });
      return ok;
    },
    renderCurrentPage, getState: () => state,
    dropUnusedPlaceholder, placeholderName: PLACEHOLDER_NAME,
    recordHistory: (item) => recordHistoryItem(Object.assign({ actor: localActorName() }, item))
  });
  async function exportExcel() {
    const mod = await loadXlsxIo();
    mod.exportExcel(xlsxContext());
  }

  let pdfLoaderPromise = null;
  function loadPdfExport() {
    if (window.hlPdfExport) return Promise.resolve(window.hlPdfExport);
    if (!pdfLoaderPromise) {
      pdfLoaderPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'pdf-export.js';
        s.async = true;
        s.onload = () => (window.hlPdfExport ? resolve(window.hlPdfExport) : reject(new Error('PDF tools failed to initialize.')));
        s.onerror = () => {
          pdfLoaderPromise = null;
          reject(new Error('Could not load PDF tools. Please check your connection.'));
        };
        document.head.appendChild(s);
      });
    }
    return pdfLoaderPromise;
  }
  async function exportPdf() {
    try {
      const mod = await loadPdfExport();
      await mod.exportPdf(xlsxContext());
    } catch (err) {
      showToast(err.message || 'Could not generate PDF.', { error: true });
    }
  }

  function buildSummaryText() {
    const s = calc();
    const chatMoney = (value) => {
      const n = Math.round((Number(value) || 0) * 100) / 100;
      const isWhole = Math.abs(n - Math.round(n)) < 0.005;
      const formatted = Math.abs(n).toLocaleString('en-IN', {
        minimumFractionDigits: isWhole ? 0 : 2,
        maximumFractionDigits: isWhole ? 0 : 2
      });
      return `${n < -0.005 ? '−৳' : '৳'}${formatted}`;
    };

    const div = '━━━━━━━━━━━━━━━━━━━━';
    const lines = [
      '📊 *HOSTEL LEDGER*',
      `🗓 *${periodLabel()}*`,
      div,
      '',
      '💰 *FINANCIAL OVERVIEW*',
      `• Meal Rate: *${chatMoney(s.mealRate)}* (${num(s.totalMeals)} ${s.totalMeals === 1 ? 'meal' : 'meals'})`,
      `• Total Expense: *${chatMoney(s.totalExpense)}*`,
      `• Gross Deposits: *${chatMoney(s.totalDeposits)}*`
    ];

    if (s.totalCashTaken > 0) {
      lines.push(`• Cash Withdrawn: *${chatMoney(s.totalCashTaken)}*`);
      lines.push(`• Net Cash: *${chatMoney(s.totalDeposits - s.totalCashTaken)}*`);
    }
    lines.push(`• Balance in Hand: *${chatMoney(s.balanceInHand)}*`);

    lines.push('', '👥 *MEMBER SETTLEMENT*', div, '');

    state.members.forEach((m) => {
      const t = s.memberTotals[m.id];
      const b = Math.round(t.balance * 100) / 100;
      const mealsLabel = `${num(t.meals)} meal${t.meals === 1 ? '' : 's'}`;

      lines.push(`*${m.name}* · ${mealsLabel}`);
      if (t.cashTaken > 0) {
        lines.push(`  • Paid: ${chatMoney(t.netPaid)} (Dep ${chatMoney(t.deposits)} − Wd ${chatMoney(t.cashTaken)}) | Cost: ${chatMoney(t.cost)}`);
      } else {
        lines.push(`  • Paid: ${chatMoney(t.netPaid)} | Cost: ${chatMoney(t.cost)}`);
      }

      if (b < -0.005) {
        lines.push(`  • *Owes: ${chatMoney(-b)}* ⚠️`);
      } else if (b > 0.005) {
        lines.push(`  • *Refund: ${chatMoney(b)}* (Credit) ✅`);
      } else {
        lines.push(`  • *Settled (৳0.00)* ✅`);
      }
      lines.push('');
    });

    if (s.totalExtra > 0 || s.sharedCashTaken > 0) {
      const netShared = s.totalExtra - s.sharedCashTaken;
      lines.push('*Extra (Shared Pool)*');
      if (s.sharedCashTaken > 0) {
        lines.push(`  • Pool: ${chatMoney(s.totalExtra)} − Wd ${chatMoney(s.sharedCashTaken)} = *${chatMoney(netShared)}*`);
      } else {
        lines.push(`  • Pool Balance: *${chatMoney(s.totalExtra)}*`);
      }
      lines.push('');
    }

    lines.push(div);
    const summaryParts = [];
    if (s.owingCount > 0) summaryParts.push(`${s.owingCount} owe ${chatMoney(s.owingTotal)}`);
    if (s.creditCount > 0) summaryParts.push(`${s.creditCount} in credit by ${chatMoney(s.creditTotal)}`);
    if (s.settledCount > 0) summaryParts.push(`${s.settledCount} settled`);
    lines.push(`📌 *Summary:* ${summaryParts.join(' · ') || 'All member balances settled'}`);
    lines.push(s.totalExpense > 0 && s.totalMeals === 0
      ? `⚠️ Expenses recorded without meals — enter meal counts to calculate balances`
      : `✓ Cash in hand reconciles with member balances`);
    return lines.join('\n');
  }

  async function copySummary() {
    const ok = await copyText(buildSummaryText());
    showToast(ok ? 'Summary copied. Ready to paste into WhatsApp or Messenger.' : 'Could not copy summary.', { error: !ok });
  }

  async function buildSharePayload(action) {
    if (action === 'copy-summary') {
      return {
        label: 'Summary',
        shareData: {
          title: `Hostel Ledger · ${periodLabel()}`,
          text: buildSummaryText()
        }
      };
    }
    if (action === 'export-pdf') {
      const mod = await loadPdfExport();
      const res = await mod.generatePdf(xlsxContext());
      const file = new File([res.bytes], res.filename, { type: res.mime });
      return {
        label: 'Summary PDF',
        fallbackFile: res,
        shareData: {
          title: `Hostel Ledger Summary · ${periodLabel()}`,
          text: `Hostel Ledger summary PDF (${periodLabel()})`,
          files: [file]
        }
      };
    }
    if (action === 'export-excel') {
      const mod = await loadXlsxIo();
      const res = mod.generateExcel(xlsxContext());
      const file = new File([res.bytes], res.filename, { type: res.mime });
      return {
        label: 'Excel workbook',
        fallbackFile: res,
        shareData: {
          title: `Hostel Ledger Workbook · ${periodLabel()}`,
          text: `Hostel Ledger Excel workbook (${periodLabel()})`,
          files: [file]
        }
      };
    }
    if (action === 'export-backup') {
      if (storageLoadError && typeof rawSavedData === 'string' && rawSavedData.length) {
        const filename = `hostel-ledger-recovery-copy-${todayKey()}.json`;
        const mime = 'application/json;charset=utf-8';
        return {
          label: 'Recovery backup',
          fallbackFile: { filename, bytes: rawSavedData, mime },
          shareData: {
            title: 'Hostel Ledger Recovery Backup',
            files: [new File([rawSavedData], filename, { type: 'application/json' })]
          }
        };
      }
      state.lastBackup = new Date().toISOString();
      saveState();
      const jsonText = JSON.stringify(state, null, 2);
      const filename = `hostel-ledger-backup-${todayKey()}.json`;
      const file = new File([jsonText], filename, { type: 'application/json' });
      return {
        label: 'Backup',
        fallbackFile: { filename, bytes: jsonText, mime: 'application/json;charset=utf-8' },
        shareData: {
          title: 'Hostel Ledger Backup',
          text: `Hostel Ledger backup (${todayKey()})`,
          files: [file]
        }
      };
    }
    return null;
  }

  async function shareAction(action) {
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
      showToast('Web Share is not supported in this browser. Click normally to copy or download.', { error: true });
      return;
    }
    try {
      const built = await buildSharePayload(action);
      if (!built) return;
      const { label, shareData, fallbackFile } = built;
      if (shareData.files && typeof navigator.canShare === 'function' && !navigator.canShare({ files: shareData.files })) {
        if (fallbackFile) {
          download(fallbackFile.filename, fallbackFile.bytes, fallbackFile.mime);
          showToast(`File sharing is not supported in this browser; downloaded ${label} instead.`);
        } else {
          showToast('File sharing is not supported in this browser.', { error: true });
        }
        return;
      }
      try {
        await navigator.share(shareData);
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        if (err && err.name === 'NotAllowedError') {
          showToast(`${label} is ready to share.`, {
            duration: 10000,
            action: {
              label: 'Share now',
              fn: () => {
                navigator.share(shareData).catch((retryErr) => {
                  if (!retryErr || retryErr.name !== 'AbortError') {
                    showToast(retryErr.message || `Could not share ${label}.`, { error: true });
                  }
                });
              }
            }
          });
          return;
        }
        throw err;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      showToast((err && err.message) || 'Could not share item.', { error: true });
    }
  }

  async function handleImportFile(file) {
    const mod = await loadXlsxIo();
    return mod.handleImportFile(file, xlsxContext());
  }

  /* ---------------- Events ---------------- */
  document.querySelectorAll('.nav-item').forEach((b) => b.addEventListener('click', () => switchPage(b.dataset.page)));
  $('#period-prev').addEventListener('click', () => setPeriod(addMonths(state.currentPeriod, -1)));
  $('#period-next').addEventListener('click', () => setPeriod(addMonths(state.currentPeriod, 1)));
  $('#period-today').addEventListener('click', () => setPeriod(thisMonthKey()));
  periodPicker.addEventListener('change', () => { if (/^\d{4}-\d{2}-\d{2}$/.test(periodPicker.value)) setPeriod(periodPicker.value); else periodPicker.value = state.currentPeriod; });
  $('#quick-add').addEventListener('click', () => openEntry());

  const SHAREABLE_SELECTOR = '[data-action="copy-summary"], [data-action="export-pdf"], [data-action="export-excel"], [data-action="export-backup"]';
  let suppressNextClickUntil = 0;
  let holdTimer = null;
  let holdTarget = null;
  let holdStartX = 0;
  let holdStartY = 0;
  let holdTriggered = false;

  function clearHoldState() {
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
    if (holdTarget) { holdTarget.classList.remove('is-holding'); holdTarget = null; }
    holdTriggered = false;
  }

  document.addEventListener('pointerdown', (ev) => {
    if (ev.pointerType === 'mouse' || ev.button !== 0) return;
    const b = ev.target.closest(SHAREABLE_SELECTOR);
    if (!b || b.disabled) return;
    clearHoldState();
    holdTarget = b;
    holdStartX = ev.clientX;
    holdStartY = ev.clientY;
    b.classList.add('is-holding');
    holdTimer = setTimeout(() => {
      holdTimer = null;
      if (!holdTarget || !holdTarget.isConnected) return;
      holdTriggered = true;
      if (navigator.vibrate) { try { navigator.vibrate(14); } catch (e) { /* ignore */ } }
    }, 450);
  }, { passive: true });

  document.addEventListener('pointermove', (ev) => {
    if (!holdTarget) return;
    if (Math.hypot(ev.clientX - holdStartX, ev.clientY - holdStartY) > 14) {
      clearHoldState();
    }
  }, { passive: true });

  document.addEventListener('pointerup', (ev) => {
    if (!holdTarget) return;
    const b = holdTarget;
    const shouldShare = holdTriggered && ev.pointerType !== 'mouse';
    clearHoldState();
    if (shouldShare) {
      suppressNextClickUntil = Date.now() + 700;
      shareAction(b.dataset.action);
    }
  });

  document.addEventListener('pointercancel', clearHoldState);

  document.addEventListener('contextmenu', (ev) => {
    const b = ev.target.closest(SHAREABLE_SELECTOR);
    if (!b || b.disabled) return;
    ev.preventDefault();
    clearHoldState();
    suppressNextClickUntil = Date.now() + 700;
    shareAction(b.dataset.action);
  });

  document.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-action]');
    if (!b) return;
    ev.preventDefault();
    if (Date.now() < suppressNextClickUntil && b.matches(SHAREABLE_SELECTOR)) {
      suppressNextClickUntil = 0;
      return;
    }
    const a = b.dataset.action;
    try {
      if (a === 'go-overview') switchPage('overview');
      else if (a === 'go-log') switchPage('log');
      else if (a === 'go-members') switchPage('members');
      else if (a === 'go-history') switchPage('history');
      else if (a === 'go-settings') switchPage('settings');
      else if (a === 'reset-history') applyHistoryFilter('all', { resetPerson: true });
      else if (a === 'clear-history') {
        const ok = await askConfirm({
          title: 'Clear activity history?',
          message: 'This clears the notification and activity timeline on this device. Your ledger figures and members will not be changed.',
          confirmLabel: 'Clear history',
          confirmIcon: 'trash',
          danger: true
        });
        if (ok) {
          clearHistory();
          renderCurrentPage();
          showToast('History timeline cleared.');
        }
      }
      else if (a === 'jump-today') {
        const today = todayKey();
        if (!periodDays().includes(today)) {
          state.currentPeriod = thisMonthKey();
          ensurePeriod(state.currentPeriod);
          saveState(true);
          logFilter = 'all';
          renderCurrentPage();
        } else if (logFilter !== 'all' && (!root.querySelector(`tr[data-row-date="${today}"]`) || root.querySelector(`tr[data-row-date="${today}"].is-row-leaving`))) {
          applyLogFilter('all', { smoothLeave: false });
        }
        requestAnimationFrame(() => scrollLogToToday(true));
      }
      else if (a === 'chart-today') {
        const today = todayKey();
        if (!periodDays().includes(today)) {
          activeChartDate = today;
          setPeriod(thisMonthKey());
        } else if (activeChartDate !== today) {
          focusChartBar(today);
        }
      }
      else if (a === 'quick-add') openEntry();
      else if (a === 'edit-day') openEntry(b.dataset.date);
      else if (a === 'open-balance-history') openBalanceHistory(b.dataset.bhTab || null);
      else if (a === 'add-member') openMemberDialog('add');
      else if (a === 'edit-member') openMemberDialog('edit', b.dataset.member);
      else if (a === 'remove-member') await removeMember(b.dataset.member);
      else if (a === 'export-backup') exportBackup();
      else if (a === 'download-recovery-copy') downloadRecoveryCopy();
      else if (a === 'import-backup') $('#backup-file').click();
      else if (a === 'import-file') { loadXlsxIo().catch(() => {}); $('#import-file').click(); }
      else if (a === 'export-excel') await exportExcel();
      else if (a === 'export-pdf') await exportPdf();
      else if (a === 'copy-summary') await copySummary();
      else if (a === 'print') window.print();
      else if (a === 'reset-all') {
        const cloudOn = !!(window.HLCloud && window.HLCloud.isConnected());
        const ok = await askConfirm({
          title: 'Erase all data?',
          message: 'This removes every member figure and period saved in this browser. It can’t be undone. Download a backup first if unsure.' + (cloudOn ? ' Cloud sync will be switched off on this device; the shared cloud copy is kept.' : ''),
          confirmLabel: 'Erase',
          confirmIcon: 'trash',
          iconOnlyConfirm: false,
          danger: true,
          confirmationText: 'Hostel Ledger',
          confirmationPrompt: 'Type Hostel Ledger to confirm starting over.',
          confirmationPromptHtml: 'Type <strong>Hostel Ledger</strong> to confirm starting over.',
          extraAction: { label: 'Download backup', icon: 'download', fn: exportBackup }
        });
        if (ok) {
          if (cloudOn) {
            if (window.HLPush) await window.HLPush.disable().catch(() => {});
            window.HLCloud.disconnect();
          }
          pushStatus = null;
          clearHistory();
          clearBalancePrev();
          historyFilter = 'all';
          historyPersonFilter = 'all';
          storageLoadError = false; rawSavedData = null; state = initialState(); ensurePeriod(state.currentPeriod); saveState();
          const prevPage = activePage;
          activePage = 'overview';
          if (prevPage !== 'overview') crossfadeRootRender(() => window.scrollTo({ top: 0 }));
          else renderCurrentPage();
          showToast(cloudOn ? 'All data erased on this device. The shared cloud copy was kept and other phones are unchanged.' : 'All data erased.', { duration: cloudOn ? 6000 : undefined });
        }
      }
      else if (a === 'supabase-disconnect') {
        const ok = await askConfirm({ title: 'Disconnect cloud sync?', message: 'This device keeps its local data and stops syncing. Nothing is deleted from the cloud.', confirmLabel: 'Disconnect' });
        if (ok) {
          if (window.HLPush) await window.HLPush.disable().catch(() => {});
          window.HLCloud.disconnect();
          pushStatus = null;
          renderCurrentPage();
          showToast('Disconnected from Supabase.');
        }
      }
      else if (a === 'supabase-sync') {
        b.disabled = true;
        b.innerHTML = `${icon('sync')}Syncing…`;
        try {
          await window.HLCloud.syncNow();
        } finally {
          if (b.isConnected) { b.disabled = false; b.innerHTML = `${icon('sync')}Sync now`; }
        }
        renderCurrentPage();
      }
      else if (a === 'push-enable') {
        if (!window.HLPush || pushBusy) return;
        pushBusy = true; renderCurrentPage();
        try {
          pushStatus = await window.HLPush.enable();
          showToast('Notifications enabled.');
        } catch (err) {
          await refreshPushStatus(false).catch(() => {});
          throw err;
        } finally {
          pushBusy = false; renderCurrentPage();
        }
      }
      else if (a === 'push-disable') {
        if (!window.HLPush || pushBusy) return;
        pushBusy = true; renderCurrentPage();
        try {
          pushStatus = await window.HLPush.disable();
          showToast('Notifications disabled.');
        } finally {
          pushBusy = false; renderCurrentPage();
        }
      }
    } catch (err) { showToast(err.message || 'Something went wrong.', { error: true }); }
  });

  document.addEventListener('submit', async (ev) => {
    if (ev.target && ev.target.id === 'supabase-form') {
      ev.preventDefault();
      const form = ev.target;
      const btn = $('#supabase-connect', form);
      const url = $('#sb-url', form).value.trim();
      const anonKey = $('#sb-key', form).value.trim();
      const email = $('#sb-email', form).value.trim();
      const pass = $('#sb-pass', form).value;
      const devName = $('#sb-name', form) ? $('#sb-name', form).value.trim() : '';
      if (!url || !anonKey || !email || !pass) {
        showToast('Please fill in all Supabase fields.', { error: true });
        return;
      }
      if (btn) { btn.disabled = true; btn.innerHTML = `${icon('sync')}Connecting…`; }
      try {
        showToast('Connecting to Supabase...');
        await window.HLCloud.signIn(url, anonKey, email, pass, devName);
        const synced = await window.HLCloud.attach(cloudAdapter);
        await refreshPushStatus(false);
        renderCurrentPage();
        if (synced) showToast('Connected to Supabase.');
        else showToast('Signed in, but the first sync did not finish. Check the status in Settings.', { error: true });
      } catch (err) {
        showToast(err.message || 'Failed to connect to Supabase.', { error: true });
      } finally {
        if (btn && btn.isConnected) { btn.disabled = false; btn.innerHTML = `${icon('link')}Connect &amp; Sync`; }
      }
    } else if (ev.target && ev.target.id === 'sb-name-form') {
      ev.preventDefault();
      const input = $('#sb-connected-name', ev.target);
      if (!input || !window.HLCloud || !window.HLCloud.setDeviceName) return;
      const savedName = window.HLCloud.setDeviceName(input.value);
      input.value = savedName;
      showToast(savedName ? `Notification name saved: ${savedName}.` : 'Notification name cleared.');
    }
  });

  function focusChartBar(date, preserveStep = 0) {
    if (!date) return;
    const s = calc();
    const idx = s.daily.findIndex((item) => item.date === date);
    if (idx < 0) return;
    const d = s.daily[idx];
    activeChartDate = date;
    root.querySelectorAll('.bars .col.is-active').forEach((el) => el.classList.remove('is-active'));
    const col = root.querySelector(`.bars .col[data-chart-date="${date}"]`);
    if (col) col.classList.add('is-active');
    const readout = $('#chart-readout');
    if (readout && (s.totalDeposits > 0 || s.totalExpense > 0 || s.totalCashTaken > 0)) {
      const dateEl = readout.querySelector('[data-chart-field="date"]');
      if (dateEl) {
        const isToday = d.date === todayKey();
        const setField = (name, nextText) => {
          const el = readout.querySelector(`[data-chart-field="${name}"]`);
          if (!el || el.textContent === nextText) return;
          el.textContent = nextText;
          if (!prefersReducedMotion()) {
            el.classList.remove('is-changed');
            requestAnimationFrame(() => {
              if (activeChartDate === date && el.isConnected) el.classList.add('is-changed');
            });
          }
        };
        setField('date', fmtDate(d.date, { weekday: 'short', day: 'numeric', month: 'short' }));
        setField('deposits', money(d.deposits));
        setField('expense', money(d.expense));
        setField('cashTaken', money(d.cashTaken));
        const balFieldEl = readout.querySelector('[data-chart-field="balance"]');
        if (balFieldEl) balFieldEl.className = d.balance < 0 ? 'neg' : '';
        setField('balance', money(d.balance));
        const prevBtn = readout.querySelector('[data-chart-step="-1"]');
        const nextBtn = readout.querySelector('[data-chart-step="1"]');
        const todayBtn = readout.querySelector('[data-action="chart-today"]');
        const editBtn = readout.querySelector('[data-action="edit-day"]');
        if (prevBtn) prevBtn.disabled = idx <= 0;
        if (nextBtn) nextBtn.disabled = idx >= s.daily.length - 1;
        if (todayBtn) {
          todayBtn.classList.toggle('is-active', isToday);
          todayBtn.setAttribute('aria-pressed', String(isToday));
        }
        if (editBtn) editBtn.dataset.date = d.date;
      } else {
        readout.innerHTML = chartReadoutHtml(d, idx, s.daily.length);
      }
      if (preserveStep) {
        const targetBtn = readout.querySelector(`[data-chart-step="${preserveStep}"]:not([disabled])`)
          || readout.querySelector('[data-chart-step]:not([disabled])');
        if (targetBtn && document.activeElement !== targetBtn) targetBtn.focus();
      }
    }
  }

  root.addEventListener('mouseover', (ev) => {
    const col = ev.target.closest('.bars .col[data-chart-date]');
    if (col && col.dataset.chartDate !== activeChartDate) focusChartBar(col.dataset.chartDate);
  });
  root.addEventListener('change', (ev) => {
    const personSel = ev.target.closest('#history-person-select');
    if (personSel) applyHistoryPersonFilter(personSel.value || 'all');
  });
  root.addEventListener('keydown', (ev) => {
    const inReadout = ev.target.closest('#chart-readout');
    if (inReadout && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight')) {
      ev.preventDefault();
      const s = calc();
      const delta = ev.key === 'ArrowRight' ? 1 : -1;
      const idx = s.daily.findIndex((d) => d.date === activeChartDate);
      const next = s.daily[Math.max(0, Math.min(s.daily.length - 1, (idx >= 0 ? idx : 0) + delta))];
      if (next) focusChartBar(next.date, delta);
    }
  });

  root.addEventListener('click', (ev) => {
    const stepBtn = ev.target.closest('[data-chart-step]');
    if (stepBtn && !stepBtn.disabled) {
      const s = calc();
      const idx = s.daily.findIndex((d) => d.date === activeChartDate);
      const delta = Number(stepBtn.dataset.chartStep) || 0;
      const next = s.daily[Math.max(0, Math.min(s.daily.length - 1, (idx >= 0 ? idx : 0) + delta))];
      if (next) focusChartBar(next.date, ev.detail === 0 ? delta : 0);
      return;
    }
    const colBar = ev.target.closest('.bars .col[data-chart-date]');
    if (colBar) {
      openEntry(colBar.dataset.chartDate);
      return;
    }
    const lf = ev.target.closest('[data-log-filter]');
    if (lf) {
      applyLogFilter(lf.dataset.logFilter);
      return;
    }
    const mf = ev.target.closest('[data-member-filter]');
    if (mf) {
      applyMemberFilter(mf.dataset.memberFilter);
      return;
    }
    const hf = ev.target.closest('[data-history-filter]');
    if (hf) {
      applyHistoryFilter(hf.dataset.historyFilter || 'all');
      return;
    }
    const prefBtn = ev.target.closest('[data-push-pref]');
    if (prefBtn) {
      if (!window.HLPush || pushBusy) return;
      const key = prefBtn.dataset.pushPref;
      const nextVal = prefBtn.getAttribute('aria-checked') !== 'true';
      pushBusy = true;
      prefBtn.disabled = true;
      window.HLPush.setPreference(key, nextVal)
        .then((st) => {
          pushStatus = st;
          showToast('Notification preference updated.');
        })
        .catch((err) => showToast(err.message || 'Could not update preference.', { error: true }))
        .finally(() => {
          pushBusy = false;
          if (activePage === 'settings') renderCurrentPage();
        });
      return;
    }
    const b = ev.target.closest('[data-theme-set]');
    if (!b) return;
    hlTheme.set(b.dataset.themeSet);
    b.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  });

  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'n' && ev.key !== 'N') return;
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (entryDialog.open || memberDialog.open || confirmDialog.open || (balanceHistoryDialog && balanceHistoryDialog.open)) return;
    if (ev.target && ev.target.closest('input, textarea, select, [contenteditable]')) return;
    ev.preventDefault();
    openEntry();
  });

  /* Click outside, Escape key, or dialog-form submit closes smoothly. */
  confirmDialog.querySelector('form')?.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const val = ev.submitter ? ev.submitter.value : 'cancel';
    closeDialogSmooth(confirmDialog, val);
  });
  [entryDialog, memberDialog, confirmDialog].forEach((d) => {
    d.addEventListener('click', (ev) => { if (ev.target === d) closeDialogSmooth(d, ''); });
    d.addEventListener('cancel', (ev) => { ev.preventDefault(); closeDialogSmooth(d, ''); });
  });

  $('#backup-file').addEventListener('change', async (ev) => {
    const file = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    if (!file) return;
    try {
      const next = normalizeState(JSON.parse(await file.text()));
      const cloudOn = !!(window.HLCloud && window.HLCloud.isConnected());
      const daysCount = Object.values(next.periods).reduce((n, p) => n + Object.keys(p.entries).length, 0);
      const ok = await askConfirm({ title: 'Restore this backup?', message: `It has ${next.members.length} ${next.members.length === 1 ? 'member' : 'members'} and ${daysCount} ${daysCount === 1 ? 'day' : 'days'} of records. This replaces everything currently saved in this browser.${cloudOn ? ' Cloud sync is on, so this also replaces the shared cloud copy for every device.' : ''}`, confirmLabel: 'Restore', danger: true });
      if (!ok) return;
      if (cloudOn) window.HLCloud.allowMassDelete();
      const prevBal = calc().balanceInHand;
      storageLoadError = false; rawSavedData = null; state = next; ensurePeriod(state.currentPeriod);
      const nextBal = calc().balanceInHand;
      recordPeriodBalanceChange(state.currentPeriod, prevBal, nextBal, {
        label: 'Before backup restore',
        title: `Restored backup (${file.name})`,
        actor: localActorName(),
        note: `${next.members.length} ${next.members.length === 1 ? 'member' : 'members'} · ${daysCount} ${daysCount === 1 ? 'day' : 'days'}`
      });
      saveState();
      recordHistoryItem({
        actor: localActorName(),
        category: 'backup',
        title: `Restored backup (${file.name})`,
        details: [`${next.members.length} ${next.members.length === 1 ? 'member' : 'members'} · ${daysCount} ${daysCount === 1 ? 'day' : 'days'} of records`],
        source: 'local'
      });
      renderCurrentPage();
      showToast(storageOK ? 'Backup restored.' : 'Backup loaded, but this browser could not save it.');
    } catch (err) { showToast(err instanceof SyntaxError ? 'That file isn’t a valid backup.' : err.message, { error: true }); }
  });
  $('#import-file').addEventListener('change', async (ev) => {
    const file = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    if (!file) return;
    try { await handleImportFile(file); } catch (err) { showToast(err.message || 'Could not import this file.', { error: true }); }
  });

  window.addEventListener('beforeunload', (ev) => {
    if (!storageOK && countEntries() > 0) { ev.preventDefault(); ev.returnValue = ''; }
  });

  window.hlToast = showToast;

  /* ---------------- Start ---------------- */
  function handleDeepLinkSearch(searchStr) {
    if (!searchStr) return;
    try {
      const q = new URLSearchParams(searchStr);
      const pg = q.get('page');
      if (pg && ['overview', 'log', 'members', 'history', 'settings'].includes(pg)) switchPage(pg);
      if (q.has('add')) setTimeout(() => openEntry(), 60);
      if (pg || q.has('add')) history.replaceState(null, '', location.pathname);
    } catch (e) { /* ignore */ }
  }

  function drainPushNotificationHistory() {
    withNotifStore('readwrite', (store) => {
      const allReq = store.getAll();
      allReq.onsuccess = () => {
        const items = allReq.result;
        if (Array.isArray(items) && items.length) {
          recordHistoryBatch(items);
          store.clear();
        }
      };
    });
  }

  if (navigator.serviceWorker) {
    navigator.serviceWorker.addEventListener('message', (ev) => {
      if (ev.data && ev.data.type === 'HL_NOTIFICATION_CLICK' && ev.data.url) {
        try {
          const parsed = new URL(ev.data.url, location.origin);
          handleDeepLinkSearch(parsed.search);
        } catch (e) { /* ignore */ }
      } else if (ev.data && ev.data.type === 'HL_PUSH_RECEIVED' && ev.data.item) {
        recordHistoryItem(ev.data.item);
        drainPushNotificationHistory();
      }
    });
  }

  function applyExternalStateRaw(rawVal) {
    if (!rawVal) return;
    try {
      const next = normalizeState(JSON.parse(rawVal));
      if (JSON.stringify(next) === JSON.stringify(state)) return;
      const prevBal = calc().balanceInHand;
      state = next;
      ensurePeriod(state.currentPeriod);
      const nextBal = calc().balanceInHand;
      recordPeriodBalanceChange(state.currentPeriod, prevBal, nextBal, {
        label: 'Before external update',
        title: 'Updated in another tab',
        actor: 'Another tab',
        note: 'Synced from another open window'
      });
      renderCurrentPage();
      if (balanceHistoryDialog && balanceHistoryDialog.open) renderBalanceHistoryDialog();
      showToast('Updated from another open window.');
    } catch (err) { console.warn('Could not sync from other tab', err); }
  }

  /* Defer non-critical persistence check, storage permission, and cross-tab listener off the boot path. */
  const scheduleIdle = window.requestIdleCallback
    ? (fn) => requestIdleCallback(fn, { timeout: 2000 })
    : (fn) => setTimeout(fn, 200);

  async function boot() {
    try {
      if (window.HLStorage && window.HLStorage.ready) {
        await window.HLStorage.ready();
      }
    } catch (e) { /* fall back to synchronous localStorage cache */ }

    state = loadState();
    ensurePeriod(state.currentPeriod);
    historyLog = loadHistory();
    balancePrevMap = loadBalancePrev();

    if (window.HLCloud) window.HLCloud.attach(cloudAdapter);

    renderCurrentPage();
    requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.remove('ui-boot')));

    /* App shortcuts (long-press the home-screen icon) and notification click deep links: ?add=1 and ?page=history */
    if (location.search) handleDeepLinkSearch(location.search);

    scheduleIdle(() => {
      saveState(true);
      drainPushNotificationHistory();
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') drainPushNotificationHistory();
      });
      try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) { /* ignore */ }
      if (window.HLStorage && window.HLStorage.onExternalChange) {
        window.HLStorage.onExternalChange((key, rawVal) => {
          if (key === STORAGE_KEY && rawVal) {
            applyExternalStateRaw(rawVal);
          } else if (key === HISTORY_KEY) {
            historyLog = loadHistory();
            if (activePage === 'history') renderCurrentPage();
            if (balanceHistoryDialog && balanceHistoryDialog.open) renderBalanceHistoryDialog();
          } else if (key === BALANCE_PREV_KEY) {
            balancePrevMap = loadBalancePrev();
            if (activePage === 'overview' || activePage === 'log') renderCurrentPage();
            if (balanceHistoryDialog && balanceHistoryDialog.open) renderBalanceHistoryDialog();
          } else if ((key === 'hostelLedgerCloud_v1' || key === 'hostelLedgerCloud_base_v2') && window.HLCloud && window.HLCloud.reloadFromStorage) {
            window.HLCloud.reloadFromStorage();
            if (activePage === 'settings') renderCurrentPage();
          }
        });
      }
      window.addEventListener('storage', (ev) => {
        if (ev.key === STORAGE_KEY && ev.newValue) applyExternalStateRaw(ev.newValue);
        else if (ev.key === HISTORY_KEY) {
          historyLog = loadHistory();
          if (activePage === 'history') renderCurrentPage();
          if (balanceHistoryDialog && balanceHistoryDialog.open) renderBalanceHistoryDialog();
        } else if (ev.key === BALANCE_PREV_KEY) {
          balancePrevMap = loadBalancePrev();
          if (activePage === 'overview' || activePage === 'log') renderCurrentPage();
          if (balanceHistoryDialog && balanceHistoryDialog.open) renderBalanceHistoryDialog();
        }
      });
    });
  }

  boot();
})();
