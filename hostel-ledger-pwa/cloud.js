/* Hostel Ledger - Supabase cloud sync (plain fetch client, offline-first).
   Local data stays the source of truth; this module mirrors it to Supabase.
   Rules:
   - "Newest" is decided only by the SERVER's updated_at, never by this device's clock.
   - The pull cursor is the newest server timestamp seen, minus a 5 s safety overlap.
   - base = what this device last confirmed in sync (per member / per day). Push = current vs base.
   - Pulled rows never overwrite a day or member that has an unpushed local edit.
   - Entries are compared by canonical JSON, so Postgres jsonb key re-ordering can't cause re-uploads. */
(function () {
  'use strict';
  const CFG_KEY = 'hostelLedgerCloud_v1';
  const BASE_KEY = 'hostelLedgerCloud_base_v2';
  const PREMERGE_KEY = 'hostelLedgerCloud_premerge_v1';
  const EPOCH = '1970-01-01T00:00:00.000Z';
  const OVERLAP_MS = 5000;
  const PAGE = 1000;

  const blankCfg = () => ({ url: '', anonKey: '', email: '', accessToken: '', refreshToken: '', tokenExpiresAt: 0, lastPull: EPOCH, lastSyncAt: 0, firstSyncDone: false, deviceName: '' });
  const blankBase = () => ({ members: {}, entries: {}, ver: {} });
  const readRaw = (k) => (window.HLStorage ? window.HLStorage.getItem(k) : localStorage.getItem(k));
  const writeRaw = (k, s) => {
    if (window.HLStorage) window.HLStorage.setItem(k, s);
    else localStorage.setItem(k, s);
  };
  const removeRaw = (k) => {
    if (window.HLStorage) window.HLStorage.removeItem(k);
    else localStorage.removeItem(k);
  };
  const read = (k, fallback) => { try { const raw = readRaw(k); return raw ? Object.assign(fallback(), JSON.parse(raw)) : fallback(); } catch (e) { return fallback(); } };
  const write = (k, v) => { try { writeRaw(k, JSON.stringify(v)); } catch (e) { /* storage full or blocked: sync still works in memory */ } };

  const LOCK_NAME = 'hl-cloud-sync-lock';
  const BG_SYNC_TAG = 'hl-cloud-sync';
  let config = read(CFG_KEY, blankCfg);
  let base = read(BASE_KEY, blankBase);
  function reloadFromStorage() {
    if (current) return;
    config = read(CFG_KEY, blankCfg);
    base = read(BASE_KEY, blankBase);
    if (adapter) {
      if (isConnected()) {
        const offlineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
        if (!offlineNow && pendingCount() === 0 && config.lastSyncAt) {
          setStatus(formatRelativeSync(config.lastSyncAt), 'online');
        } else if (offlineNow) {
          setStatus(offlineStatusText(), 'offline');
        }
      } else {
        setStatus('Saved on this device', 'offline');
      }
    }
  }
  let adapter = null;
  let syncTimer = null;
  let retryTimer = null;
  let retryAttempts = 0;
  let statusTimer = null;
  let statusMode = 'offline';
  let statusText = 'Saved on this device';
  let current = null;          /* promise of the sync in flight */
  let again = false;           /* a change arrived while syncing */
  let applying = false;        /* true while we hand remote rows to the app (suppresses echo) */
  let allowMassDelete = false;
  let hiddenAt = 0;

  /* Realtime WebSocket state */
  let rtSocket = null;
  let rtHeartbeat = null;
  let rtReconnectTimer = null;
  let rtSyncTimer = null;
  let rtRef = 0;
  let rtRetries = 0;
  let rtJoined = false;
  let rtPendingEvents = [];
  const RT_TOPIC = 'realtime:hl-ledger';

  const saveConfig = () => write(CFG_KEY, config);
  const saveBase = () => write(BASE_KEY, base);
  const isConnected = () => !!(config.url && config.anonKey && config.refreshToken);
  const fail = (code, message) => Object.assign(new Error(message), { code });

  function formatRelativeSync(ts) {
    if (!ts || !Number.isFinite(ts)) return 'Connected';
    const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (sec < 10) return 'Synced just now';
    if (sec < 60) return 'Synced a few seconds ago';
    const min = Math.floor(sec / 60);
    if (min < 5) return 'Synced a few minutes ago';
    if (min < 60) return 'Synced ' + min + ' minutes ago';
    const hr = Math.floor(min / 60);
    if (hr < 4) return 'Synced a few hours ago';
    if (hr < 24) return 'Synced ' + hr + ' hours ago';
    const days = Math.floor(hr / 24);
    if (days === 1) return 'Synced yesterday';
    if (days < 7) return 'Synced ' + days + ' days ago';
    const weeks = Math.floor(days / 7);
    return weeks === 1 ? 'Synced a week ago' : 'Synced ' + weeks + ' weeks ago';
  }

  function scheduleStatusTick() {
    clearTimeout(statusTimer); statusTimer = null;
    if (!isConnected() || statusMode !== 'online' || !config.lastSyncAt) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const age = Date.now() - config.lastSyncAt;
    const delay = age < 60000 ? 5000 : 30000;
    statusTimer = setTimeout(() => {
      if (statusMode === 'online' && isConnected()) {
        setStatus(formatRelativeSync(config.lastSyncAt), 'online');
      }
    }, delay);
  }

  const setStatus = (text, cls) => {
    statusMode = cls || 'offline';
    statusText = text || '';
    if (adapter && adapter.onStatus) adapter.onStatus(statusText, statusMode);
    scheduleStatusTick();
  };

  function offlineStatusText() {
    if (!config.lastSyncAt) return 'Offline — will sync';
    return 'Offline — ' + formatRelativeSync(config.lastSyncAt).replace(/^Synced /, 'synced ');
  }

  /* ---- canonical form: same data => same string, whatever the key order ---- */
  function canon(v) {
    if (Array.isArray(v)) return v.map(canon);
    if (v && typeof v === 'object') { const o = {}; Object.keys(v).sort().forEach((k) => { o[k] = canon(v[k]); }); return o; }
    return v;
  }
  const sj = (v) => JSON.stringify(canon(v));

  function snapshot(state) {
    const members = {};
    (state.members || []).forEach((m) => { members[m.id] = m.name; });
    const entries = {};
    for (const [period, po] of Object.entries(state.periods || {})) {
      for (const [date, e] of Object.entries((po && po.entries) || {})) entries[period + '::' + date] = sj(e);
    }
    return { members, entries };
  }

  /* Supabase returns e.g. 2026-12-12T10:00:01.123456+00:00 - keep 3 decimals so every browser can parse it. */
  const parseTs = (s) => Date.parse(String(s).replace(/(\.\d{3})\d+/, '$1'));

  /* ---- auth + REST ---- */
  let tokenRefreshPromise = null;
  async function getAccessToken() {
    if (!config.refreshToken || !config.url || !config.anonKey) throw fail('AUTH', 'Not authenticated');
    if (config.accessToken && config.tokenExpiresAt > Date.now() + 60000) return config.accessToken;
    if (tokenRefreshPromise) return tokenRefreshPromise;
    tokenRefreshPromise = (async () => {
      let res;
      try {
        res = await fetch(config.url + '/auth/v1/token?grant_type=refresh_token', {
          method: 'POST', headers: { apikey: config.anonKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh_token: config.refreshToken })
        });
      } catch (e) { throw fail('NET', 'Cloud unreachable'); }
      if (res.status === 400 || res.status === 401 || res.status === 403) throw fail('AUTH', 'Session expired. Please reconnect in Settings.');
      if (!res.ok) throw fail('NET', 'Cloud error ' + res.status);
      const d = await res.json();
      if (!d || !d.access_token) throw fail('AUTH', 'Session expired. Please reconnect in Settings.');
      config.accessToken = d.access_token;
      if (d.refresh_token) config.refreshToken = d.refresh_token;
      config.tokenExpiresAt = Date.now() + (d.expires_in || 3600) * 1000;
      saveConfig();
      if (rtSocket && rtSocket.readyState === 1 && rtJoined) {
        sendRt(RT_TOPIC, 'access_token', { access_token: config.accessToken });
      }
      return config.accessToken;
    })().finally(() => { tokenRefreshPromise = null; });
    return tokenRefreshPromise;
  }

  async function rest(path, options, retried) {
    const token = await getAccessToken();
    let res;
    try {
      res = await fetch(config.url + path, Object.assign({}, options, {
        headers: Object.assign({ apikey: config.anonKey, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, (options && options.headers) || {})
      }));
    } catch (e) { throw fail('NET', 'Cloud unreachable'); }
    if (res.status === 401 && !retried) { config.tokenExpiresAt = 0; return rest(path, options, true); }
    if (!res.ok) throw fail(res.status === 401 ? 'AUTH' : 'HTTP', 'Supabase error ' + res.status + ': ' + (await res.text().catch(() => '')));
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }

  async function callFunction(fnPath, options, retried) {
    const token = await getAccessToken();
    let res;
    try {
      res = await fetch(config.url + '/functions/v1/' + fnPath, Object.assign({}, options, {
        headers: Object.assign({ apikey: config.anonKey, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, (options && options.headers) || {})
      }));
    } catch (e) { throw fail('NET', 'Cloud unreachable'); }
    if (res.status === 401 && !retried) { config.tokenExpiresAt = 0; return callFunction(fnPath, options, true); }
    const text = await res.text().catch(() => '');
    let parsed = null;
    try { parsed = text ? JSON.parse(text) : null; } catch (e) { parsed = null; }
    if (!res.ok) throw fail(res.status === 401 ? 'AUTH' : 'HTTP', (parsed && parsed.error) || ('Edge Function error ' + res.status));
    return parsed;
  }

  async function signIn(url, anonKey, email, password, name) {
    let clean = '';
    try {
      const parsed = new URL(String(url).trim());
      const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
      if (parsed.protocol !== 'https:' && !(isLocal && parsed.protocol === 'http:')) {
        throw new Error('Supabase URL must start with https://');
      }
      clean = parsed.origin;
    } catch (e) {
      throw fail('NET', e && e.message && e.message.includes('https://') ? e.message : 'Enter a valid Supabase Project URL (e.g. https://xyz.supabase.co).');
    }
    const cleanKey = String(anonKey || '').trim();
    const cleanEmail = String(email || '').trim();
    const rawPassword = String(password || '');
    let res;
    try {
      res = await fetch(clean + '/auth/v1/token?grant_type=password', {
        method: 'POST', headers: { apikey: cleanKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: cleanEmail, password: rawPassword })
      });
    } catch (e) { throw fail('NET', 'Could not reach that Supabase URL.'); }
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw fail('AUTH', err.error_description || err.msg || 'Authentication failed');
    }
    const d = await res.json();
    config = Object.assign(blankCfg(), { url: clean, anonKey: cleanKey, email: cleanEmail, deviceName: String(name || '').trim().slice(0, 32), accessToken: d.access_token, refreshToken: d.refresh_token, tokenExpiresAt: Date.now() + (d.expires_in || 3600) * 1000 });
    base = blankBase();
    saveConfig(); saveBase();
    return true;
  }

  function disconnect() {
    clearTimeout(syncTimer); clearTimeout(retryTimer); clearTimeout(statusTimer);
    syncTimer = retryTimer = statusTimer = null;
    retryAttempts = 0;
    closeRealtime();
    config = blankCfg(); base = blankBase();
    try { removeRaw(CFG_KEY); removeRaw(BASE_KEY); removeRaw(PREMERGE_KEY); } catch (e) { /* ignore */ }
    setStatus('Saved on this device', 'offline');
  }

  /* ---- Supabase Realtime (event-driven sync when database changes) ---- */
  function sendRt(topic, event, payload) {
    if (!rtSocket || rtSocket.readyState !== 1) return;
    rtRef += 1;
    try {
      rtSocket.send(JSON.stringify({ topic, event, payload: payload || {}, ref: String(rtRef) }));
    } catch (e) { /* ignore send failure */ }
  }

  function closeRealtime() {
    clearInterval(rtHeartbeat); rtHeartbeat = null;
    clearTimeout(rtReconnectTimer); rtReconnectTimer = null;
    clearTimeout(rtSyncTimer); rtSyncTimer = null;
    rtPendingEvents = [];
    rtJoined = false;
    if (rtSocket) {
      const sock = rtSocket;
      rtSocket = null;
      try { sock.onopen = sock.onmessage = sock.onerror = sock.onclose = null; sock.close(); } catch (e) { /* ignore */ }
    }
  }

  function isChangeAlreadyInBase(ev) {
    if (!ev || !ev.record || typeof ev.record !== 'object') return false;
    const rec = ev.record;
    if (ev.table === 'entries') {
      if (!rec.period || !rec.date || rec.version == null) return false;
      const key = rec.period + '::' + rec.date;
      if (rec.deleted) return base.entries[key] === undefined && base.ver[key] === rec.version;
      return base.ver[key] === rec.version;
    }
    if (ev.table === 'members') {
      if (!rec.id) return false;
      const st = adapter && adapter.getState ? adapter.getState() : null;
      const hasLocal = !!(st && (st.members || []).some((m) => m.id === rec.id));
      if (rec.deleted) return base.members[rec.id] === undefined && !hasLocal;
      return base.members[rec.id] === rec.name;
    }
    return false;
  }

  function flushRealtimeSync() {
    rtSyncTimer = null;
    if (!rtPendingEvents.length) return;
    if (current) {
      rtSyncTimer = setTimeout(flushRealtimeSync, 300);
      return;
    }
    const events = rtPendingEvents.splice(0);
    if (events.some((ev) => !isChangeAlreadyInBase(ev))) {
      syncNow();
    }
  }

  function scheduleRealtimeSync(data) {
    rtPendingEvents.push(data);
    clearTimeout(rtSyncTimer);
    rtSyncTimer = setTimeout(flushRealtimeSync, 300);
  }

  function scheduleRealtimeReconnect() {
    clearTimeout(rtReconnectTimer);
    if (!isConnected() || !adapter) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const delay = Math.min(30000, 2000 * Math.pow(2, rtRetries));
    rtRetries = Math.min(rtRetries + 1, 5);
    rtReconnectTimer = setTimeout(() => { connectRealtime(); }, delay);
  }

  async function connectRealtime() {
    if (!isConnected() || !adapter || typeof WebSocket === 'undefined') return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (rtSocket && (rtSocket.readyState === 0 || rtSocket.readyState === 1)) return;
    clearTimeout(rtReconnectTimer); rtReconnectTimer = null;
    let token;
    try {
      token = await getAccessToken();
    } catch (e) {
      if (e && e.code !== 'AUTH') scheduleRealtimeReconnect();
      return;
    }
    if (!isConnected() || (rtSocket && (rtSocket.readyState === 0 || rtSocket.readyState === 1))) return;
    const wsUrl = config.url.replace(/^http/i, 'ws') + '/realtime/v1/websocket?apikey=' + encodeURIComponent(config.anonKey) + '&vsn=1.0.0';
    let sock;
    try {
      sock = new WebSocket(wsUrl);
    } catch (e) {
      scheduleRealtimeReconnect();
      return;
    }
    rtSocket = sock;
    rtJoined = false;

    sock.onopen = () => {
      if (rtSocket !== sock) return;
      sendRt(RT_TOPIC, 'phx_join', {
        config: {
          broadcast: { ack: false, self: false },
          presence: { key: '' },
          postgres_changes: [
            { event: '*', schema: 'public', table: 'members' },
            { event: '*', schema: 'public', table: 'entries' }
          ]
        },
        access_token: token
      });
      clearInterval(rtHeartbeat);
      rtHeartbeat = setInterval(() => {
        if (rtSocket !== sock || sock.readyState !== 1) return;
        if (config.tokenExpiresAt && config.tokenExpiresAt <= Date.now() + 60000) {
          getAccessToken().catch(() => {});
        }
        sendRt('phoenix', 'heartbeat', {});
      }, 25000);
    };

    sock.onmessage = (ev) => {
      if (rtSocket !== sock) return;
      let msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (!msg) return;
      if (msg.event === 'phx_reply' && msg.topic === RT_TOPIC) {
        if (msg.payload && msg.payload.status === 'ok') {
          rtJoined = true;
          rtRetries = 0;
        }
      } else if (msg.event === 'postgres_changes' && msg.payload && msg.payload.data) {
        scheduleRealtimeSync(msg.payload.data);
      }
    };

    sock.onerror = () => {
      /* onclose handles cleanup & reconnect */
    };

    sock.onclose = () => {
      if (rtSocket !== sock) return;
      clearInterval(rtHeartbeat); rtHeartbeat = null;
      rtSocket = null;
      rtJoined = false;
      scheduleRealtimeReconnect();
    };
  }

  /* ---- pull ---- */
  async function fetchAll(table, sinceIso) {
    const rows = [];
    for (let offset = 0; ; offset += PAGE) {
      const page = await rest('/rest/v1/' + table + '?updated_at=gt.' + encodeURIComponent(sinceIso) + '&order=updated_at.asc&limit=' + PAGE + '&offset=' + offset);
      rows.push.apply(rows, page || []);
      if (!page || page.length < PAGE) return rows;
    }
  }

  async function pull(first) {
    if (adapter.isBusy && adapter.isBusy()) return { skipped: true };
    const lastTs = parseTs(config.lastPull);
    const since = (!Number.isFinite(lastTs) || config.lastPull === EPOCH)
      ? EPOCH
      : new Date(Math.max(0, lastTs - OVERLAP_MS)).toISOString();
    const members = await fetchAll('members', since);
    const entries = await fetchAll('entries', since);
    let choice = 'theirs';
    if (first) {
      const days = firstClashes(entries);
      if (days.length) {
        const a = adapter.resolveFirstConnect ? await adapter.resolveFirstConnect({ days }) : 'theirs';
        if (a !== 'mine' && a !== 'theirs') return { skipped: true, declined: true };     /* no answer: change nothing, ask again on the next sync */
        choice = a;
      }
    }
    const res = applyRemote(members, entries, first, choice);
    let newest = (!Number.isFinite(lastTs) || config.lastPull === EPOCH) ? 0 : lastTs;
    members.concat(entries).forEach((r) => { const t = parseTs(r.updated_at); if (Number.isFinite(t) && t > newest) newest = t; });
    if (newest) { config.lastPull = new Date(newest).toISOString(); saveConfig(); }
    return res;
  }

  /* Three-way merge of one day: base = last synced, local = this device, remote = cloud.
     A field this device changed keeps the local value; every other field takes the cloud value. */
  function mergeDay(b, l, r) {
    const out = JSON.parse(JSON.stringify(r || {}));
    b = b || {}; l = l || {};
    for (const bag of ['meals', 'deposits']) {
      const bb = b[bag] || {}, lb = l[bag] || {}; out[bag] = Object.assign({}, (r && r[bag]) || {});
      new Set(Object.keys(bb).concat(Object.keys(lb))).forEach((k) => {
        if (sj(lb[k]) !== sj(bb[k])) { if (lb[k] === undefined) delete out[bag][k]; else out[bag][k] = lb[k]; }
      });
    }
    for (const f of ['extra', 'expense']) if (sj(l[f]) !== sj(b[f])) out[f] = l[f];
    if (sj(l.withdrawals) !== sj(b.withdrawals)) out.withdrawals = l.withdrawals;
    return out;
  }

  /* Fields where this device AND the cloud both changed the same thing to different values. */
  function diffConflicts(b, l, r, members) {
    const items = [], nm = (id) => ((members || []).find((m) => m.id === id) || {}).name || 'member';
    b = b || {}; l = l || {}; r = r || {};
    const clash = (bv, lv, rv) => sj(lv) !== sj(bv) && sj(rv) !== sj(bv) && sj(lv) !== sj(rv);
    for (const bag of ['meals', 'deposits']) {
      const bb = b[bag] || {}, lb = l[bag] || {}, rb = r[bag] || {};
      new Set(Object.keys(bb).concat(Object.keys(lb), Object.keys(rb))).forEach((k) => {
        if (clash(bb[k], lb[k], rb[k])) items.push({ bag, id: k, label: nm(k) + (bag === 'meals' ? ' meals' : ' deposit'), mine: lb[k] || 0, theirs: rb[k] || 0 });
      });
    }
    for (const f of ['extra', 'expense']) if (clash(b[f], l[f], r[f])) items.push({ bag: f, label: f === 'extra' ? 'Extra deposit' : 'Kitchen expense', mine: l[f] || 0, theirs: r[f] || 0 });
    const sum = (w) => (w || []).reduce((n, x) => n + (Number(x.amount) || 0), 0);
    if (clash(b.withdrawals, l.withdrawals, r.withdrawals)) items.push({ bag: 'withdrawals', label: 'Cash withdrawals', mine: sum(l.withdrawals), theirs: sum(r.withdrawals) });
    return items;
  }
  function takeTheirs(local, remote, items) {
    const out = JSON.parse(JSON.stringify(local));
    items.forEach((i) => {
      if (i.bag === 'meals' || i.bag === 'deposits') { out[i.bag] = out[i.bag] || {}; const v = (remote[i.bag] || {})[i.id]; if (v === undefined) delete out[i.bag][i.id]; else out[i.bag][i.id] = v; }
      else out[i.bag] = remote[i.bag];
    });
    return out;
  }
  function applyDay(period, date, data) {
    const next = JSON.parse(JSON.stringify(adapter.getState()));
    next.periods = next.periods || {}; if (!next.periods[period]) next.periods[period] = { entries: {} };
    next.periods[period].entries = next.periods[period].entries || {};
    next.periods[period].entries[date] = data;
    applying = true; try { adapter.applyRemote(next); } finally { applying = false; }
  }
  const who = () => config.deviceName || 'Demo User';

  function shortDateLabel(dateStr) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ''))) return String(dateStr || '');
    const parts = dateStr.split('-').map(Number);
    const dt = new Date(parts[0], parts[1] - 1, parts[2]);
    return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  }

  function nameLookup(members, baseMembers) {
    const map = new Map();
    if (baseMembers && typeof baseMembers === 'object') {
      Object.entries(baseMembers).forEach(([id, nm]) => map.set(id, nm));
    }
    (members || []).forEach((m) => { if (m && m.id) map.set(m.id, m.name); });
    return (id) => map.get(id) || 'Member';
  }

  function fmtVal(n) {
    const v = Math.round((Number(n) || 0) * 1000) / 1000;
    return v.toLocaleString('en-IN', { maximumFractionDigits: 3 });
  }

  function fmtTk(n) {
    const v = Math.round((Number(n) || 0) * 100) / 100;
    const abs = Math.abs(v).toLocaleString('en-IN', { maximumFractionDigits: 2 });
    return (v < -0.005 ? '−৳' : '৳') + abs;
  }

  function mealWord(n) {
    const v = Math.round((Number(n) || 0) * 1000) / 1000;
    return fmtVal(v) + (Math.abs(v - 1) < 0.0005 ? ' meal' : ' meals');
  }

  function describeDayDiff(date, oldData, newData, members, baseMembers, opts) {
    const label = shortDateLabel(date);
    const oldD = oldData || {};
    const newD = newData || {};
    const nm = nameLookup(members, baseMembers);
    const details = [];
    const round3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;
    const includeFallback = !opts || opts.includeFallback !== false;

    const oldMeals = oldD.meals || {}, newMeals = newD.meals || {};
    const mealParts = [];
    new Set(Object.keys(oldMeals).concat(Object.keys(newMeals))).forEach((id) => {
      const ov = round3(oldMeals[id] || 0);
      const nv = round3(newMeals[id] || 0);
      if (Math.abs(ov - nv) <= 0.0005) return;
      const whoName = nm(id);
      if (ov === 0) mealParts.push('Added ' + mealWord(nv) + ' for ' + whoName);
      else if (nv === 0) mealParts.push('Deleted ' + mealWord(ov) + ' for ' + whoName);
      else if (nv > ov) mealParts.push('Added +' + mealWord(round3(nv - ov)) + ' for ' + whoName + ' (' + fmtVal(ov) + ' → ' + fmtVal(nv) + ')');
      else mealParts.push('Removed −' + mealWord(round3(ov - nv)) + ' for ' + whoName + ' (' + fmtVal(ov) + ' → ' + fmtVal(nv) + ')');
    });
    if (mealParts.length) details.push('Meals: ' + mealParts.join(', '));

    const oldDeps = oldD.deposits || {}, newDeps = newD.deposits || {};
    const depParts = [];
    new Set(Object.keys(oldDeps).concat(Object.keys(newDeps))).forEach((id) => {
      const ov = round3(oldDeps[id] || 0);
      const nv = round3(newDeps[id] || 0);
      if (Math.abs(ov - nv) <= 0.0005) return;
      const whoName = nm(id);
      if (ov === 0) depParts.push('Added ' + fmtTk(nv) + ' deposit for ' + whoName);
      else if (nv === 0) depParts.push('Deleted ' + fmtTk(ov) + ' deposit for ' + whoName);
      else if (nv > ov) depParts.push('Added +' + fmtTk(round3(nv - ov)) + ' deposit for ' + whoName + ' (' + fmtTk(ov) + ' → ' + fmtTk(nv) + ')');
      else depParts.push('Removed −' + fmtTk(round3(ov - nv)) + ' deposit for ' + whoName + ' (' + fmtTk(ov) + ' → ' + fmtTk(nv) + ')');
    });
    if (depParts.length) details.push('Deposits: ' + depParts.join(', '));

    const oldExtra = round3(oldD.extra || 0), newExtra = round3(newD.extra || 0);
    if (Math.abs(oldExtra - newExtra) > 0.0005) {
      if (oldExtra === 0) details.push('Extra pool: Added ' + fmtTk(newExtra));
      else if (newExtra === 0) details.push('Extra pool: Deleted ' + fmtTk(oldExtra));
      else if (newExtra > oldExtra) details.push('Extra pool: Added +' + fmtTk(round3(newExtra - oldExtra)) + ' (' + fmtTk(oldExtra) + ' → ' + fmtTk(newExtra) + ')');
      else details.push('Extra pool: Removed −' + fmtTk(round3(oldExtra - newExtra)) + ' (' + fmtTk(oldExtra) + ' → ' + fmtTk(newExtra) + ')');
    }

    const oldExp = round3(oldD.expense || 0), newExp = round3(newD.expense || 0);
    if (Math.abs(oldExp - newExp) > 0.0005) {
      if (oldExp === 0) details.push('Kitchen expense: Added ' + fmtTk(newExp));
      else if (newExp === 0) details.push('Kitchen expense: Deleted ' + fmtTk(oldExp));
      else if (newExp > oldExp) details.push('Kitchen expense: Added +' + fmtTk(round3(newExp - oldExp)) + ' (' + fmtTk(oldExp) + ' → ' + fmtTk(newExp) + ')');
      else details.push('Kitchen expense: Removed −' + fmtTk(round3(oldExp - newExp)) + ' (' + fmtTk(oldExp) + ' → ' + fmtTk(newExp) + ')');
    }

    const takerLabel = (w) => (w && w.takenBy ? nm(w.takenBy) : 'Shared / other');
    const oldW = Array.isArray(oldD.withdrawals) ? oldD.withdrawals : [];
    const newW = Array.isArray(newD.withdrawals) ? newD.withdrawals : [];
    if (sj(oldW) !== sj(newW)) {
      const wdParts = [];
      const oldById = new Map(oldW.filter((w) => w && w.id).map((w) => [w.id, w]));
      const newById = new Map(newW.filter((w) => w && w.id).map((w) => [w.id, w]));
      if (oldW.length > 0 && newW.length === 0) {
        if (oldW.length === 1) {
          wdParts.push('Deleted ' + fmtTk(oldW[0].amount) + ' withdrawal (' + takerLabel(oldW[0]) + ')');
        } else {
          wdParts.push('Deleted ' + oldW.length + ' withdrawals (' + oldW.map((w) => fmtTk(w.amount) + ' ' + takerLabel(w)).join(', ') + ')');
        }
      } else if (oldById.size === oldW.length && newById.size === newW.length) {
        newW.forEach((nw) => {
          const ow = oldById.get(nw.id);
          if (!ow) {
            wdParts.push('Added ' + fmtTk(nw.amount) + ' withdrawal (' + takerLabel(nw) + ')');
          } else {
            const oa = round3(ow.amount || 0);
            const na = round3(nw.amount || 0);
            const ot = ow.takenBy || '';
            const nt = nw.takenBy || '';
            if (Math.abs(oa - na) > 0.0005 && ot === nt) {
              wdParts.push('Changed ' + takerLabel(nw) + ' withdrawal (' + fmtTk(oa) + ' → ' + fmtTk(na) + ')');
            } else if (Math.abs(oa - na) > 0.0005 || ot !== nt) {
              wdParts.push('Changed withdrawal ' + fmtTk(oa) + ' (' + takerLabel(ow) + ') → ' + fmtTk(na) + ' (' + takerLabel(nw) + ')');
            }
          }
        });
        oldW.forEach((ow) => {
          if (!newById.has(ow.id)) {
            wdParts.push('Deleted ' + fmtTk(ow.amount) + ' withdrawal (' + takerLabel(ow) + ')');
          }
        });
      } else {
        wdParts.push(oldW.length
          ? 'Changed from ' + oldW.map((w) => fmtTk(w.amount) + ' (' + takerLabel(w) + ')').join(', ') + ' → ' + newW.map((w) => fmtTk(w.amount) + ' (' + takerLabel(w) + ')').join(', ')
          : 'Added ' + newW.map((w) => fmtTk(w.amount) + ' (' + takerLabel(w) + ')').join(', '));
      }
      if (wdParts.length) details.push('Withdrawals: ' + wdParts.join(', '));
    }

    if (includeFallback && !details.length) details.push(!newData ? 'Cleared all entries for ' + label : 'Updated ' + label);
    return { label, details };
  }

  /* A push was refused because the cloud has a newer version of the day: merge, ask only when the same figure clashes. */
  async function resolveConflicts(list) {
    let resolved = 0; const others = new Set();
    const historyItems = [];
    const stMembers = (adapter.getState && adapter.getState().members) || [];
    for (const { x, row } of list) {
      const k = x.period + '::' + x.date;
      if (x.deleted || row.deleted) {                                        /* delete vs edit: the edit survives */
        base.ver[k] = row.version;
        if (x.deleted && !row.deleted) {
          applyDay(x.period, x.date, row.data);
          base.entries[k] = sj(row.data);
          const diff = describeDayDiff(x.date, null, row.data, stMembers, base.members);
          historyItems.push({
            id: 'cloud:conflict:' + k + ':v' + (row.version || Date.now()),
            ts: parseTs(row.updated_at) || Date.now(),
            actor: row.updated_by || 'Hostel mate',
            category: 'sync',
            title: 'Restored ' + diff.label + ' from cloud',
            details: diff.details,
            date: x.date,
            source: 'cloud'
          });
        }
        resolved++; continue;
      }
      const bd = base.entries[k] ? JSON.parse(base.entries[k]) : {};
      const items = diffConflicts(bd, x.data, row.data, adapter.getState().members);
      let local = x.data;
      if (items.length) {
        const keepMine = adapter.resolveConflict ? await adapter.resolveConflict({ period: x.period, date: x.date, by: row.updated_by || 'someone else', items }) : false;
        if (keepMine === null || keepMine === undefined) continue;           /* not now (a dialog is open): ask again next sync */
        if (!keepMine) local = takeTheirs(local, row.data, items);
      }
      const merged = mergeDay(bd, local, row.data);
      applyDay(x.period, x.date, merged);
      base.ver[k] = row.version; resolved++;
      if (row.updated_by) others.add(row.updated_by);
      const diff = describeDayDiff(x.date, bd, merged, stMembers, base.members);
      historyItems.push({
        id: 'cloud:merge:' + k + ':v' + (row.version || Date.now()),
        ts: parseTs(row.updated_at) || Date.now(),
        actor: row.updated_by || 'Hostel mate',
        category: 'sync',
        title: 'Merged ' + diff.label + ' with ' + (row.updated_by || 'cloud'),
        details: diff.details,
        date: x.date,
        source: 'cloud'
      });
    }
    saveBase();
    if (historyItems.length && adapter.onHistory) adapter.onHistory(historyItems);
    if (resolved && adapter.onSyncedToast) adapter.onSyncedToast('Your edit was combined with changes from ' + (others.size ? Array.from(others).join(', ') : 'another phone') + ' (' + resolved + ' day' + (resolved === 1 ? '' : 's') + ')');
    return resolved;
  }

  /* First connect: days that exist on this phone AND in the cloud with a different figure for the same thing. */
  function firstClashes(remoteEntries) {
    const st = adapter.getState(), out = [];
    for (const r of remoteEntries) {
      if (r.deleted) continue;
      const l = st.periods && st.periods[r.period] && st.periods[r.period].entries && st.periods[r.period].entries[r.date];
      if (!l || sj(l) === sj(r.data)) continue;
      const items = diffConflicts({}, l, r.data, st.members);
      if (items.length) out.push({ period: r.period, date: r.date, items });
    }
    return out;
  }

  function applyRemote(remoteMembers, remoteEntries, first, choice) {
    const st = adapter.getState();
    const cur = snapshot(st);
    const next = JSON.parse(JSON.stringify(st));
    next.periods = next.periods || {};
    let changed = false, conflicts = 0, added = 0, updated = 0, deleted = 0, membersChanged = 0, merged = 0;
    const whoSet = new Set(), memberNotes = [], entryNotes = [], historyItems = [];
    const noteWho = (r) => { if (r.updated_by) whoSet.add(r.updated_by); };
    const touchedM = [], touchedE = [], verUpd = {};

    const byId = new Map((next.members || []).map((m) => [m.id, m]));
    if (first && !Object.keys(cur.entries).length) {
      const liveRemote = new Set(remoteMembers.filter((r) => !r.deleted).map((r) => r.id));
      if (liveRemote.size) {
        const placeholder = byId.get('member_user');
        if (placeholder && (placeholder.name === 'Demo User' || placeholder.name === 'User') && !liveRemote.has('member_user')) {
          byId.delete('member_user');
          changed = true;
          membersChanged++;
        }
      }
    }
    for (const r of remoteMembers) {
      if (!first && cur.members[r.id] !== base.members[r.id]) continue;      /* unpushed local change wins */
      const prev = byId.get(r.id);
      if (r.deleted) {
        if (byId.delete(r.id)) {
          changed = true; membersChanged++; noteWho(r);
          if (prev) {
            memberNotes.push('Removed member ' + prev.name);
            if (!first) historyItems.push({
              id: 'cloud:member:del:' + r.id + ':' + (r.updated_at || ''),
              ts: parseTs(r.updated_at) || Date.now(),
              actor: r.updated_by || 'Hostel mate',
              category: 'member',
              title: 'Removed member ' + prev.name,
              details: [prev.name + ' was removed from the mess'],
              date: null,
              source: 'cloud'
            });
          }
        }
      } else {
        if (r.id === 'member_user' && r.name === 'User' && prev && prev.name === 'Demo User') continue;
        const targetName = (r.id === 'member_user' && r.name === 'User') ? 'Demo User' : r.name;
        if (!prev || prev.name !== targetName) {
          byId.set(r.id, { id: r.id, name: targetName });
          changed = true; membersChanged++; noteWho(r);
          const msg = prev ? 'Renamed member ' + prev.name + ' → ' + targetName : 'Added member ' + targetName;
          memberNotes.push(msg);
          if (!first) historyItems.push({
            id: 'cloud:member:' + r.id + ':' + (r.updated_at || ''),
            ts: parseTs(r.updated_at) || Date.now(),
            actor: r.updated_by || 'Hostel mate',
            category: 'member',
            title: msg,
            details: [prev ? 'Previous name: ' + prev.name : 'Joined the mess ledger'],
            date: null,
            source: 'cloud'
          });
        }
      }
      touchedM.push(r.id);
    }
    if (byId.size) next.members = Array.from(byId.values());

    for (const r of remoteEntries) {
      const key = r.period + '::' + r.date;
      if (r.version != null) verUpd[key] = r.version;
      if (!first && cur.entries[key] !== base.entries[key]) {                 /* this device has an unpushed edit: merge field by field */
        const bdat = base.entries[key] ? JSON.parse(base.entries[key]) : {};
        const ldat = next.periods[r.period] && next.periods[r.period].entries && next.periods[r.period].entries[r.date];
        if (!r.deleted && sj(r.data) !== base.entries[key] && diffConflicts(bdat, ldat, r.data, next.members).length) { delete verUpd[key]; continue; }   /* same figure changed on both sides: ask at push */
        if (!r.deleted && sj(r.data) !== base.entries[key]) {
          const m = mergeDay(bdat, ldat, r.data);
          if (!next.periods[r.period]) next.periods[r.period] = { entries: {} };
          if (!next.periods[r.period].entries) next.periods[r.period].entries = {};
          next.periods[r.period].entries[r.date] = m; merged++; changed = true; noteWho(r);
          const diff = describeDayDiff(r.date, ldat, m, next.members, base.members);
          entryNotes.push(diff.label + ' — ' + diff.details.join(' · '));
          historyItems.push({
            id: 'cloud:entry:' + key + ':v' + (r.version || r.updated_at || ''),
            ts: parseTs(r.updated_at) || Date.now(),
            actor: r.updated_by || 'Hostel mate',
            category: 'entry',
            title: 'Merged ' + diff.label,
            details: diff.details,
            date: r.date,
            source: 'cloud'
          });
        }
        continue;
      }
      if (r.deleted) {
        if (cur.entries[key] !== undefined && next.periods[r.period] && next.periods[r.period].entries) {
          const prevDay = next.periods[r.period].entries[r.date];
          delete next.periods[r.period].entries[r.date];
          changed = true;
          deleted++; noteWho(r);
          if (!first) {
            const diff = describeDayDiff(r.date, prevDay, null, next.members, base.members);
            const hasFieldDiffs = !(diff.details.length === 1 && diff.details[0].indexOf('Cleared all entries') === 0);
            entryNotes.push(hasFieldDiffs ? ('Cleared ' + diff.label + ' — ' + diff.details.join(' · ')) : diff.details[0]);
            historyItems.push({
              id: 'cloud:entry:del:' + key + ':v' + (r.version || r.updated_at || ''),
              ts: parseTs(r.updated_at) || Date.now(),
              actor: r.updated_by || 'Hostel mate',
              category: 'entry',
              title: 'Cleared ' + diff.label,
              details: diff.details,
              date: r.date,
              source: 'cloud'
            });
          }
        }
      } else if (cur.entries[key] !== sj(r.data)) {
        if (!next.periods[r.period]) next.periods[r.period] = { entries: {} };
        if (!next.periods[r.period].entries) next.periods[r.period].entries = {};
        let put = r.data, pending = false;
        const localDay = next.periods[r.period].entries[r.date];
        if (first && localDay) {                                              /* combine both sides; where a figure clashes, use the person's choice */
          const items = diffConflicts({}, localDay, r.data, next.members);
          put = mergeDay({}, choice === 'mine' ? localDay : takeTheirs(localDay, r.data, items), r.data);
          pending = sj(put) !== sj(r.data);                                   /* has figures the cloud lacks: still needs uploading */
          if (items.length) conflicts++;
        }
        next.periods[r.period].entries[r.date] = put;
        const wasExisting = cur.entries[key] !== undefined;
        if (wasExisting) { if (!first) { updated++; noteWho(r); } } else { added++; if (!first) noteWho(r); }
        if (!first) {
          const diff = describeDayDiff(r.date, localDay, put, next.members, base.members);
          entryNotes.push(diff.label + ' — ' + diff.details.join(' · '));
          historyItems.push({
            id: 'cloud:entry:' + key + ':v' + (r.version || r.updated_at || ''),
            ts: parseTs(r.updated_at) || Date.now(),
            actor: r.updated_by || 'Hostel mate',
            category: 'entry',
            title: (wasExisting ? 'Updated ' : 'Added ') + diff.label,
            details: diff.details,
            date: r.date,
            source: 'cloud'
          });
        }
        changed = true;
        if (pending) continue;
      }
      touchedE.push(key);
    }

    const dupNames = [];
    {
      const keep = new Map(), drop = new Map();
      (next.members || []).forEach((m) => {
        const k = String(m.name).trim().toLowerCase(), cur0 = keep.get(k);
        if (!cur0) keep.set(k, m);
        else { const a = cur0.id <= m.id ? cur0 : m, b = a === cur0 ? m : cur0; keep.set(k, a); drop.set(b.id, a.id); dupNames.push(a.name); }
      });
      if (drop.size) {
        next.members = next.members.filter((m) => !drop.has(m.id));
        for (const po of Object.values(next.periods)) for (const e of Object.values((po && po.entries) || {})) {
          for (const bag of ['meals', 'deposits']) for (const [from, to] of drop) {
            if (e[bag] && e[bag][from] !== undefined) { if (e[bag][to] === undefined) e[bag][to] = e[bag][from]; delete e[bag][from]; }
          }
          (e.withdrawals || []).forEach((w) => { if (drop.has(w.takenBy)) w.takenBy = drop.get(w.takenBy); });
        }
        changed = true; membersChanged++;
      }
    }
    if (changed) {
      if (first) write(PREMERGE_KEY, st);                                    /* rollback copy of this device before the first merge */
      applying = true;
      try { adapter.applyRemote(next); } finally { applying = false; }
    }
    /* Record as "in sync" only the keys we just reconciled, using what the app really holds now (after its own normalising). */
    const after = snapshot(adapter.getState());
    Object.keys(verUpd).forEach((k) => { base.ver[k] = verUpd[k]; });
    touchedM.forEach((id) => { if (after.members[id] !== undefined) base.members[id] = after.members[id]; else delete base.members[id]; });
    touchedE.forEach((k) => { if (after.entries[k] !== undefined) base.entries[k] = after.entries[k]; else delete base.entries[k]; });
    saveBase();
    if (first && changed) {
      const fDetails = [];
      if (added) fDetails.push(added + ' day' + (added === 1 ? '' : 's') + ' synced from cloud');
      if (membersChanged) fDetails.push(membersChanged + ' member' + (membersChanged === 1 ? '' : 's') + ' synced');
      if (conflicts) fDetails.push(conflicts + ' clashing day' + (conflicts === 1 ? '' : 's') + ' resolved');
      historyItems.push({
        id: 'cloud:first:' + Date.now(),
        ts: Date.now(),
        actor: 'Cloud sync',
        category: 'sync',
        title: 'Connected and merged with cloud',
        details: fDetails.length ? fDetails : ['Ledger synced with shared cloud copy'],
        date: null,
        source: 'cloud'
      });
    }
    return { changed, conflicts, added, updated, deleted, membersChanged, merged, dupNames, who: Array.from(whoSet), memberNotes, entryNotes, historyItems };
  }

  /* ---- push ---- */
  async function push(retry) {
    retry = retry || 0;
    const st = adapter.getState();
    const cur = snapshot(st);
    const actor = who();
    const mUp = [];
    for (const m of st.members || []) if (base.members[m.id] !== m.name) mUp.push({ id: m.id, name: m.name, deleted: false, updated_by: actor });
    for (const id of Object.keys(base.members)) if (cur.members[id] === undefined) mUp.push({ id, name: base.members[id], deleted: true, updated_by: actor });

    const eUp = [];
    for (const [period, po] of Object.entries(st.periods || {})) {
      for (const [date, e] of Object.entries((po && po.entries) || {})) {
        const key = period + '::' + date;
        /* deep copy + signature taken NOW, so an edit typed while the request is in flight can't be marked as sent */
        if (base.entries[key] !== cur.entries[key]) eUp.push({ period, date, data: JSON.parse(JSON.stringify(e)), deleted: false, sig: cur.entries[key] });
      }
    }
    for (const key of Object.keys(base.entries)) {
      if (cur.entries[key] === undefined) { const [period, date] = key.split('::'); eUp.push({ period, date, data: {}, deleted: true }); }
    }

    const deletes = eUp.filter((x) => x.deleted).length;
    const baseDays = Object.keys(base.entries).length;
    if (deletes > 0 && !allowMassDelete && !Object.keys(cur.entries).length && baseDays > 3) throw fail('PAUSED', 'Sync paused: this device has no days but the cloud has ' + baseDays);

    /* Capture human-readable diff details before mutating base */
    const pushLines = [];
    const singleDayDetails = [];
    let pushDate = null;
    mUp.forEach((m) => {
      const prevName = base.members[m.id];
      if (m.deleted) pushLines.push('Removed member ' + (prevName || m.name));
      else if (prevName) pushLines.push('Renamed member ' + prevName + ' → ' + m.name);
      else pushLines.push('Added member ' + m.name);
    });
    eUp.forEach((x) => {
      const k = x.period + '::' + x.date;
      const prevData = base.entries[k] ? JSON.parse(base.entries[k]) : null;
      const diff = describeDayDiff(x.date, prevData, x.deleted ? null : x.data, st.members, base.members);
      if (!pushDate) pushDate = x.date;
      if (eUp.length === 1 && mUp.length === 0) diff.details.forEach((d) => singleDayDetails.push(d));
      const hasFieldDiffs = !(diff.details.length === 1 && diff.details[0].indexOf('Cleared all entries') === 0);
      if (x.deleted) {
        pushLines.push(hasFieldDiffs ? ('Cleared ' + diff.label + ' — ' + diff.details.join(' · ')) : diff.details[0]);
      } else {
        pushLines.push(diff.label + ' — ' + diff.details.join(' · '));
      }
    });

    let pushedMembers = 0, pushedDays = 0;
    if (mUp.length) {
      await rest('/rest/v1/members?on_conflict=id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify(mUp) });
      mUp.forEach((m) => { if (m.deleted) delete base.members[m.id]; else base.members[m.id] = m.name; });
      saveBase();
      pushedMembers = mUp.length;
    }
    const conflicts = [];
    for (let i = 0; i < eUp.length; i += 200) {
      const chunk = eUp.slice(i, i + 200);
      let out;
      try {
        out = await rest('/rest/v1/rpc/save_days', { method: 'POST', body: JSON.stringify({ p_by: actor, p_rows: chunk.map((x) => ({ period: x.period, date: x.date, data: x.data, deleted: x.deleted, base_version: base.ver[x.period + '::' + x.date] == null ? null : base.ver[x.period + '::' + x.date] })) }) });
      } catch (e) { if (e.code === 'HTTP' && /error 404/.test(e.message)) throw fail('SETUP', 'Run supabase/schema.sql'); throw e; }
      chunk.forEach((x, n) => {
        const o = out[n], k = x.period + '::' + x.date;
        if (o && o.ok) { if (x.deleted) delete base.entries[k]; else base.entries[k] = x.sig; base.ver[k] = o.version; pushedDays++; }
        else if (o) conflicts.push({ x, row: o.row });
      });
      saveBase();                                                            /* only what was actually accepted is marked synced */
    }
    let unresolvedConflicts = 0;
    if (conflicts.length) {
      if (retry < 2 && (await resolveConflicts(conflicts)) > 0) {
        const nextRes = await push(retry + 1);
        return {
          pushedMembers: pushedMembers + (nextRes.pushedMembers || 0),
          pushedDays: pushedDays + (nextRes.pushedDays || 0),
          pushSummary: nextRes.pushSummary || (pushLines.length <= 2 ? pushLines.join(' · ') : pushLines.slice(0, 2).join(' · ') + ' (+' + (pushLines.length - 2) + ' more)'),
          pushDetails: nextRes.pushDetails && nextRes.pushDetails.length ? nextRes.pushDetails : (singleDayDetails.length ? singleDayDetails : pushLines),
          pushDate: nextRes.pushDate || pushDate,
          pushCategory: pushedDays > 0 || (nextRes.pushedDays || 0) > 0 ? 'entry' : 'member',
          unresolvedConflicts: nextRes.unresolvedConflicts || 0
        };
      }
      unresolvedConflicts = conflicts.length;
    }
    allowMassDelete = false;
    const pushSummary = pushLines.length
      ? (pushLines.length <= 2 ? pushLines.join(' · ') : pushLines.slice(0, 2).join(' · ') + ' (+' + (pushLines.length - 2) + ' more)')
      : '';
    const pushDetails = singleDayDetails.length ? singleDayDetails : pushLines;
    return { pushedMembers, pushedDays, pushSummary, pushDetails, pushDate, pushCategory: pushedDays > 0 ? 'entry' : 'member', unresolvedConflicts };
  }

  function pendingCount() {
    if (!adapter || !isConnected()) return 0;
    const cur = snapshot(adapter.getState()); let n = 0;
    Object.keys(cur.entries).forEach((k) => { if (base.entries[k] !== cur.entries[k]) n++; });
    Object.keys(base.entries).forEach((k) => { if (cur.entries[k] === undefined) n++; });
    Object.keys(cur.members).forEach((k) => { if (base.members[k] !== cur.members[k]) n++; });
    Object.keys(base.members).forEach((k) => { if (cur.members[k] === undefined) n++; });
    return n;
  }

  function formatSyncSummary(r) {
    if (r.dupNames && r.dupNames.length) return r.dupNames.join(', ') + ' is already added. The duplicate was merged.';
    const details = [];
    if (r.memberNotes && r.memberNotes.length) details.push(r.memberNotes.slice(0, 2).join('; ') + (r.memberNotes.length > 2 ? ' …+' + (r.memberNotes.length - 2) : ''));
    if (r.entryNotes && r.entryNotes.length) details.push(r.entryNotes.slice(0, 2).join(' · ') + (r.entryNotes.length > 2 ? ' (+' + (r.entryNotes.length - 2) + ' more)' : ''));
    const whoLabel = r.who && r.who.length ? r.who.join(', ') : '';
    if (details.length) {
      return (whoLabel ? 'Done by ' + whoLabel + ': ' : 'Cloud update: ') + details.join(' · ');
    }
    const parts = [];
    if (r.added) parts.push(r.added + ' day' + (r.added === 1 ? '' : 's') + ' added');
    if (r.updated) parts.push(r.updated + ' day' + (r.updated === 1 ? '' : 's') + ' edited');
    if (r.deleted) parts.push(r.deleted + ' day' + (r.deleted === 1 ? '' : 's') + ' deleted');
    if (r.merged) parts.push(r.merged + ' day' + (r.merged === 1 ? '' : 's') + ' merged with your edits');
    else if (r.membersChanged) parts.push('members updated');
    const prefix = whoLabel ? 'Done by ' + whoLabel + ': ' : 'Cloud update: ';
    return parts.length ? prefix + parts.join(', ') : (whoLabel ? 'Updated by ' + whoLabel : 'Updated from cloud');
  }

  /* ---- orchestration ---- */
  const RETRY_DELAYS = [1500, 3000, 6000, 15000, 30000, 60000];
  let bgSyncPromise = null;
  function registerBackgroundSync() {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return Promise.resolve(false);
    if (!isConnected()) return Promise.resolve(false);
    if (bgSyncPromise) return bgSyncPromise;
    bgSyncPromise = (async () => {
      try {
        if (window.HLStorage && window.HLStorage.flush) {
          await window.HLStorage.flush();
        }
        const reg = await navigator.serviceWorker.ready;
        if (reg && 'sync' in reg && reg.sync && typeof reg.sync.register === 'function') {
          await reg.sync.register(BG_SYNC_TAG);
          return true;
        }
      } catch (e) {
        /* Background Sync API unavailable or blocked; foreground catch-up handles it on next open */
      } finally {
        bgSyncPromise = null;
      }
      return false;
    })();
    return bgSyncPromise;
  }

  function withSyncLock(fn) {
    if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') {
      return navigator.locks.request(LOCK_NAME, fn);
    }
    return fn();
  }

  function clearRetry() {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  function scheduleRetry(customDelay) {
    clearRetry();
    if (!isConnected() || !adapter) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const delay = typeof customDelay === 'number'
      ? customDelay
      : RETRY_DELAYS[Math.min(retryAttempts, RETRY_DELAYS.length - 1)];
    if (typeof customDelay !== 'number') retryAttempts = Math.min(retryAttempts + 1, RETRY_DELAYS.length);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (!isConnected() || !adapter) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      syncNow();
    }, delay);
  }

  function syncNow() {
    if (!isConnected() || !adapter) return Promise.resolve(false);
    if (current) { again = true; return current; }
    if (adapter.canSync && !adapter.canSync()) { clearRetry(); setStatus('Saved data needs recovery', 'error'); return Promise.resolve(false); }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      clearRetry();
      setStatus(offlineStatusText(), 'offline');
      if (pendingCount() > 0) registerBackgroundSync();
      return Promise.resolve(false);
    }
    clearRetry();
    setStatus('Syncing…', 'syncing');
    current = (async () => {
      let ok = false;
      try {
        await withSyncLock(async () => {
          config = read(CFG_KEY, blankCfg);
          base = read(BASE_KEY, blankBase);
          if (!isConnected()) return;
          const first = !config.firstSyncDone;
          const r = await pull(first);
          if (r.declined) { setStatus('Choose how to merge — tap Sync now', 'error'); ok = false; return; }
          if (r.skipped && first) {
            setStatus(config.lastSyncAt ? formatRelativeSync(config.lastSyncAt) : 'Connected', 'online');
            scheduleRetry(2000);
            registerBackgroundSync();
            ok = false;
            return;   /* never push before the first pull */
          }
          if (r.changed) {
            if (r.historyItems && r.historyItems.length && adapter.onHistory) adapter.onHistory(r.historyItems);
            if (adapter.onSyncedToast) adapter.onSyncedToast(first ? (r.conflicts ? 'Merged with cloud — ' + r.conflicts + ' day(s) combined' : 'Merged with cloud') : formatSyncSummary(r));
          }
          const pushRes = await push();
          if (first) { config.firstSyncDone = true; }
          if (!pushRes || !pushRes.unresolvedConflicts) {
            config.lastSyncAt = Date.now();
          }
          saveConfig();
          if (pushRes && (pushRes.pushedMembers > 0 || pushRes.pushedDays > 0) && window.HLPush) {
            const fallbackParts = [];
            if (pushRes.pushedDays > 0) fallbackParts.push(pushRes.pushedDays + ' day' + (pushRes.pushedDays === 1 ? '' : 's'));
            if (pushRes.pushedMembers > 0) fallbackParts.push(pushRes.pushedMembers + ' member change' + (pushRes.pushedMembers === 1 ? '' : 's'));
            window.HLPush.notifySync(pushRes.pushSummary || ('Updated ' + fallbackParts.join(' and ') + '.'), {
              details: pushRes.pushDetails,
              date: pushRes.pushDate,
              category: pushRes.pushCategory
            });
          }
          if (pushRes && pushRes.unresolvedConflicts > 0) {
            setStatus('Conflict pending — tap Sync now', 'error');
            ok = false;
          } else {
            retryAttempts = 0;
            setStatus(formatRelativeSync(config.lastSyncAt), 'online');
            if (r.skipped) {
              scheduleRetry(2000);
              if (pendingCount() > 0) registerBackgroundSync();
            }
            ok = true;
          }
        });
      } catch (err) {
        if (err && (err.code === 'NET' || err.code === 'PAUSED')) {
          if (typeof console !== 'undefined' && console.warn) console.warn('Sync notice:', err.message);
        } else if (typeof console !== 'undefined') {
          console.error('Sync error:', err);
        }
        if (err.code === 'AUTH') setStatus('Session expired — reconnect', 'error');
        else if (err.code === 'SETUP') setStatus('Cloud needs the SQL schema update', 'error');
        else if (err.code === 'PAUSED') setStatus('Sync paused — local data looks empty', 'error');
        else if (err.code === 'NET') {
          registerBackgroundSync();
          const isOnlineNow = typeof navigator === 'undefined' || navigator.onLine !== false;
          if (isOnlineNow && retryAttempts < 3) {
            setStatus('Syncing…', 'syncing');
            scheduleRetry();
          } else {
            setStatus(offlineStatusText(), 'offline');
            if (isOnlineNow) scheduleRetry();
          }
        } else {
          registerBackgroundSync();
          setStatus('Cloud error — will retry', 'error');
          if (typeof navigator === 'undefined' || navigator.onLine !== false) scheduleRetry();
        }
      }
      return ok;
    })().finally(() => {
      current = null;
      if (again) { again = false; notifyChanged(); }
    });
    return current;
  }

  function notifyChanged() {
    if (applying || !isConnected()) return;
    retryAttempts = 0;
    clearRetry();
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      registerBackgroundSync();
    }
    clearTimeout(syncTimer);
    syncTimer = setTimeout(syncNow, 100);   /* push right after an edit; the short delay only merges edits made in the same moment */
  }

  window.HLCloud = {
    attach(opt) {
      adapter = opt;
      reloadFromStorage();
      closeRealtime();
      clearRetry();
      retryAttempts = 0;
      clearTimeout(statusTimer); statusTimer = null;
      if (isConnected()) {
        const offlineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
        setStatus(offlineNow ? offlineStatusText() : (config.lastSyncAt ? formatRelativeSync(config.lastSyncAt) : 'Connected'), offlineNow ? 'offline' : 'online');
        if (offlineNow && pendingCount() > 0) registerBackgroundSync();
        const p = syncNow();
        connectRealtime();
        if (window.HLPush) window.HLPush.syncSubscriptionMeta();
        return p;
      }
      setStatus('Saved on this device', 'offline');
      return Promise.resolve(false);
    },
    reloadFromStorage,
    setDeviceName(name) {
      config.deviceName = String(name || '').trim().slice(0, 32);
      saveConfig();
      if (isConnected() && window.HLPush) window.HLPush.syncSubscriptionMeta();
      return config.deviceName;
    },
    notifyChanged, signIn, disconnect, syncNow, pendingCount, rest, callFunction,
    describeDayDiff, registerBackgroundSync,
    allowMassDelete() { allowMassDelete = true; },
    getConfig() { return config; },
    isConnected
  };
  window.addEventListener('offline', () => {
    clearRetry();
    closeRealtime();
    if (isConnected()) {
      setStatus(offlineStatusText(), 'offline');
      if (pendingCount() > 0) registerBackgroundSync();
    }
  });
  window.addEventListener('online', () => {
    if (!isConnected()) return;
    retryAttempts = 0;
    clearRetry();
    connectRealtime();
    syncNow();
  });
  window.addEventListener('focus', () => {
    if (!isConnected() || !adapter || current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (pendingCount() > 0 || statusMode !== 'online') {
      retryAttempts = 0;
      clearRetry();
      connectRealtime();
      syncNow();
    }
  });
  window.addEventListener('pagehide', () => {
    if (!isConnected() || !adapter) return;
    if (syncTimer || pendingCount() > 0 || statusMode !== 'online') {
      registerBackgroundSync();
    }
    if (!current && (syncTimer || pendingCount() > 0)) {
      clearTimeout(syncTimer);
      syncTimer = null;
      syncNow();
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (!isConnected()) return;
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      clearTimeout(statusTimer); statusTimer = null;
      clearRetry();
      return;
    }
    const wasAwayLong = hiddenAt && (Date.now() - hiddenAt > 30000);
    hiddenAt = 0;
    const isOnlineNow = typeof navigator === 'undefined' || navigator.onLine !== false;
    const needCatchup = !rtJoined || wasAwayLong || pendingCount() > 0 || statusMode !== 'online';
    if (statusMode === 'online' && config.lastSyncAt) {
      setStatus(formatRelativeSync(config.lastSyncAt), 'online');
    } else if (statusMode === 'offline' && (!isOnlineNow || !needCatchup)) {
      setStatus(offlineStatusText(), 'offline');
    }
    connectRealtime();
    if (needCatchup) {
      retryAttempts = 0;
      clearRetry();
      syncNow();
    }
  });
})();
