/* Hostel Ledger - Background Cloud Sync Engine (runs inside Service Worker & unit tests).
   Reads/writes IndexedDB ('hostel-ledger-db' -> 'kv'), acquires Web Lock 'hl-cloud-sync-lock',
   reconciles local offline edits with Supabase via three-way merge, and broadcasts changes. */
(function (root) {
  'use strict';

  const DB_NAME = 'hostel-ledger-db';
  const DB_VERSION = 1;
  const STORE_NAME = 'kv';
  const CHANNEL_NAME = 'hostel-ledger-sync';
  const LOCK_NAME = 'hl-cloud-sync-lock';

  const STATE_KEY = 'hostelLedgerState_v1';
  const HISTORY_KEY = 'hostelLedgerHistory_v1';
  const CFG_KEY = 'hostelLedgerCloud_v1';
  const BASE_KEY = 'hostelLedgerCloud_base_v2';
  const EPOCH = '1970-01-01T00:00:00.000Z';
  const OVERLAP_MS = 5000;
  const PAGE = 1000;
  const MAX_HISTORY = 250;

  const blankCfg = () => ({
    url: '',
    anonKey: '',
    email: '',
    accessToken: '',
    refreshToken: '',
    tokenExpiresAt: 0,
    lastPull: EPOCH,
    lastSyncAt: 0,
    firstSyncDone: false,
    deviceName: ''
  });
  const blankBase = () => ({ members: {}, entries: {}, ver: {} });

  const fail = (code, message) => Object.assign(new Error(message), { code });
  const parseTs = (s) => Date.parse(String(s).replace(/(\.\d{3})\d+/, '$1'));

  function canon(v) {
    if (Array.isArray(v)) return v.map(canon);
    if (v && typeof v === 'object') {
      const o = {};
      Object.keys(v).sort().forEach((k) => { o[k] = canon(v[k]); });
      return o;
    }
    return v;
  }
  const sj = (v) => JSON.stringify(canon(v));

  function snapshot(state) {
    const members = {};
    ((state && state.members) || []).forEach((m) => {
      if (m && m.id) members[m.id] = m.name;
    });
    const entries = {};
    for (const [period, po] of Object.entries((state && state.periods) || {})) {
      for (const [date, e] of Object.entries((po && po.entries) || {})) {
        entries[period + '::' + date] = sj(e);
      }
    }
    return { members, entries };
  }

  function mergeDay(b, l, r) {
    const out = JSON.parse(JSON.stringify(r || {}));
    b = b || {};
    l = l || {};
    for (const bag of ['meals', 'deposits']) {
      const bb = b[bag] || {};
      const lb = l[bag] || {};
      out[bag] = Object.assign({}, (r && r[bag]) || {});
      new Set(Object.keys(bb).concat(Object.keys(lb))).forEach((k) => {
        if (sj(lb[k]) !== sj(bb[k])) {
          if (lb[k] === undefined) delete out[bag][k];
          else out[bag][k] = lb[k];
        }
      });
    }
    for (const f of ['extra', 'expense']) {
      if (sj(l[f]) !== sj(b[f])) out[f] = l[f];
    }
    if (sj(l.withdrawals) !== sj(b.withdrawals)) out.withdrawals = l.withdrawals;
    return out;
  }

  function diffConflicts(b, l, r, members) {
    const items = [];
    const nm = (id) => ((members || []).find((m) => m.id === id) || {}).name || 'member';
    b = b || {};
    l = l || {};
    r = r || {};
    const clash = (bv, lv, rv) => sj(lv) !== sj(bv) && sj(rv) !== sj(bv) && sj(lv) !== sj(rv);
    for (const bag of ['meals', 'deposits']) {
      const bb = b[bag] || {};
      const lb = l[bag] || {};
      const rb = r[bag] || {};
      new Set(Object.keys(bb).concat(Object.keys(lb), Object.keys(rb))).forEach((k) => {
        if (clash(bb[k], lb[k], rb[k])) {
          items.push({ bag, id: k, label: nm(k) + (bag === 'meals' ? ' meals' : ' deposit'), mine: lb[k] || 0, theirs: rb[k] || 0 });
        }
      });
    }
    for (const f of ['extra', 'expense']) {
      if (clash(b[f], l[f], r[f])) {
        items.push({ bag: f, label: f === 'extra' ? 'Extra deposit' : 'Kitchen expense', mine: l[f] || 0, theirs: r[f] || 0 });
      }
    }
    const sum = (w) => (w || []).reduce((n, x) => n + (Number(x.amount) || 0), 0);
    if (clash(b.withdrawals, l.withdrawals, r.withdrawals)) {
      items.push({ bag: 'withdrawals', label: 'Cash withdrawals', mine: sum(l.withdrawals), theirs: sum(r.withdrawals) });
    }
    return items;
  }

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

    const oldMeals = oldD.meals || {};
    const newMeals = newD.meals || {};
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

    const oldDeps = oldD.deposits || {};
    const newDeps = newD.deposits || {};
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

    const oldExtra = round3(oldD.extra || 0);
    const newExtra = round3(newD.extra || 0);
    if (Math.abs(oldExtra - newExtra) > 0.0005) {
      if (oldExtra === 0) details.push('Extra pool: Added ' + fmtTk(newExtra));
      else if (newExtra === 0) details.push('Extra pool: Deleted ' + fmtTk(oldExtra));
      else if (newExtra > oldExtra) details.push('Extra pool: Added +' + fmtTk(round3(newExtra - oldExtra)) + ' (' + fmtTk(oldExtra) + ' → ' + fmtTk(newExtra) + ')');
      else details.push('Extra pool: Removed −' + fmtTk(round3(oldExtra - newExtra)) + ' (' + fmtTk(oldExtra) + ' → ' + fmtTk(newExtra) + ')');
    }

    const oldExp = round3(oldD.expense || 0);
    const newExp = round3(newD.expense || 0);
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

  function createIdbKvStore() {
    function openDb() {
      return new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') {
          reject(fail('STORAGE', 'IndexedDB unavailable'));
          return;
        }
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const database = req.result;
          if (!database.objectStoreNames.contains(STORE_NAME)) {
            database.createObjectStore(STORE_NAME, { keyPath: 'key' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || fail('STORAGE', 'Failed to open IndexedDB'));
      });
    }

    let channel = null;
    function getChannel() {
      if (channel || typeof BroadcastChannel === 'undefined') return channel;
      try {
        channel = new BroadcastChannel(CHANNEL_NAME);
      } catch (e) {
        channel = null;
      }
      return channel;
    }

    function broadcast(key, value) {
      const ch = getChannel();
      if (!ch) return;
      try {
        ch.postMessage({ type: 'kv', key, value, sender: 'sw' });
      } catch (e) { /* ignore */ }
    }

    async function getMany(keys) {
      const db = await openDb();
      try {
        return await new Promise((resolve, reject) => {
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            resolve({});
            return;
          }
          const tx = db.transaction(STORE_NAME, 'readonly');
          const store = tx.objectStore(STORE_NAME);
          const out = {};
          let pending = keys.length;
          if (!pending) { resolve(out); return; }
          keys.forEach((key) => {
            const req = store.get(key);
            req.onsuccess = () => {
              if (req.result && typeof req.result.value === 'string') {
                out[key] = req.result.value;
              }
              pending -= 1;
              if (pending === 0) resolve(out);
            };
            req.onerror = () => {
              pending -= 1;
              if (pending === 0) resolve(out);
            };
          });
          tx.onerror = () => reject(tx.error || fail('STORAGE', 'Failed reading IndexedDB'));
        });
      } finally {
        try { db.close(); } catch (e) { /* ignore */ }
      }
    }

    async function setMany(entries) {
      const pairs = Object.entries(entries || {});
      if (!pairs.length) return;
      const db = await openDb();
      try {
        await new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          const store = tx.objectStore(STORE_NAME);
          const now = Date.now();
          pairs.forEach(([key, value]) => {
            store.put({ key, value: String(value), updatedAt: now });
          });
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error || fail('STORAGE', 'Failed writing IndexedDB'));
          tx.onabort = () => reject(tx.error || fail('STORAGE', 'IndexedDB write aborted'));
        });
      } finally {
        try { db.close(); } catch (e) { /* ignore */ }
      }
      pairs.forEach(([key, value]) => broadcast(key, String(value)));
    }

    return { getMany, setMany };
  }

  async function withLock(lockFn, fn) {
    if (typeof lockFn === 'function') {
      return lockFn(LOCK_NAME, fn);
    }
    if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') {
      return navigator.locks.request(LOCK_NAME, fn);
    }
    return fn();
  }

  function appendHistoryItems(existingRaw, items) {
    if (!items || !items.length) return null;
    let list = [];
    try {
      const parsed = existingRaw ? JSON.parse(existingRaw) : [];
      if (Array.isArray(parsed)) list = parsed;
    } catch (e) {
      list = [];
    }
    const byId = new Map();
    list.forEach((it) => { if (it && it.id) byId.set(it.id, it); });
    let changed = false;
    items.forEach((item) => {
      if (!item || !item.id || byId.has(item.id)) return;
      byId.set(item.id, item);
      changed = true;
    });
    if (!changed) return null;
    const next = Array.from(byId.values())
      .sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0))
      .slice(0, MAX_HISTORY);
    return JSON.stringify(next);
  }

  async function runBackgroundSync(opts) {
    const o = opts || {};
    const store = o.store || createIdbKvStore();
    const fetchFn = o.fetchFn || (typeof fetch === 'function' ? fetch.bind(root) : null);
    if (!fetchFn) throw fail('NET', 'fetch unavailable');

    return withLock(o.withLock, async () => {
      const raw = await store.getMany([CFG_KEY, BASE_KEY, STATE_KEY, HISTORY_KEY]);
      let config;
      let base;
      let state;
      try {
        config = raw[CFG_KEY] ? Object.assign(blankCfg(), JSON.parse(raw[CFG_KEY])) : blankCfg();
      } catch (e) {
        return { skipped: 'bad-config' };
      }
      if (!config.url || !config.anonKey || !config.refreshToken) {
        return { skipped: 'not-connected' };
      }
      if (!config.firstSyncDone) {
        return { skipped: 'first-sync-pending' };
      }
      try {
        base = raw[BASE_KEY] ? Object.assign(blankBase(), JSON.parse(raw[BASE_KEY])) : blankBase();
        base.members = base.members || {};
        base.entries = base.entries || {};
        base.ver = base.ver || {};
      } catch (e) {
        base = blankBase();
      }
      try {
        state = raw[STATE_KEY] ? JSON.parse(raw[STATE_KEY]) : null;
      } catch (e) {
        return { skipped: 'bad-state' };
      }
      if (!state || typeof state !== 'object' || !Array.isArray(state.members) || !state.periods || typeof state.periods !== 'object') {
        return { skipped: 'invalid-state' };
      }

      let configDirty = false;
      let baseDirty = false;
      let stateDirty = false;
      const pendingHistory = [];

      async function getAccessToken() {
        if (config.accessToken && config.tokenExpiresAt > Date.now() + 60000) return config.accessToken;
        let res;
        try {
          res = await fetchFn(config.url + '/auth/v1/token?grant_type=refresh_token', {
            method: 'POST',
            headers: { apikey: config.anonKey, 'Content-Type': 'application/json' },
            body: JSON.stringify({ refresh_token: config.refreshToken })
          });
        } catch (e) {
          throw fail('NET', 'Cloud unreachable');
        }
        if (res.status === 400 || res.status === 401 || res.status === 403) {
          throw fail('AUTH', 'Session expired');
        }
        if (!res.ok) throw fail('NET', 'Cloud error ' + res.status);
        const d = await res.json();
        if (!d || !d.access_token) throw fail('AUTH', 'Session expired');
        config.accessToken = d.access_token;
        if (d.refresh_token) config.refreshToken = d.refresh_token;
        config.tokenExpiresAt = Date.now() + (d.expires_in || 3600) * 1000;
        configDirty = true;
        return config.accessToken;
      }

      async function rest(path, options, retried) {
        const token = await getAccessToken();
        let res;
        try {
          res = await fetchFn(config.url + path, Object.assign({}, options, {
            headers: Object.assign(
              { apikey: config.anonKey, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
              (options && options.headers) || {}
            )
          }));
        } catch (e) {
          throw fail('NET', 'Cloud unreachable');
        }
        if (res.status === 401 && !retried) {
          config.tokenExpiresAt = 0;
          return rest(path, options, true);
        }
        if (!res.ok) {
          const msg = await res.text().catch(() => '');
          if (res.status === 401 || res.status === 403) throw fail('AUTH', 'Supabase auth error ' + res.status);
          if (res.status >= 500 || res.status === 429) throw fail('NET', 'Supabase error ' + res.status + ': ' + msg);
          throw fail('HTTP', 'Supabase error ' + res.status + ': ' + msg);
        }
        const text = await res.text();
        return text ? JSON.parse(text) : null;
      }

      async function callFunction(fnPath, options, retried) {
        const token = await getAccessToken();
        let res;
        try {
          res = await fetchFn(config.url + '/functions/v1/' + fnPath, Object.assign({}, options, {
            headers: Object.assign(
              { apikey: config.anonKey, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
              (options && options.headers) || {}
            )
          }));
        } catch (e) {
          throw fail('NET', 'Cloud unreachable');
        }
        if (res.status === 401 && !retried) {
          config.tokenExpiresAt = 0;
          return callFunction(fnPath, options, true);
        }
        if (!res.ok) throw fail('HTTP', 'Edge Function error ' + res.status);
        const text = await res.text();
        return text ? JSON.parse(text) : null;
      }

      async function fetchAll(table, sinceIso) {
        const rows = [];
        for (let offset = 0; ; offset += PAGE) {
          const page = await rest('/rest/v1/' + table + '?updated_at=gt.' + encodeURIComponent(sinceIso) + '&order=updated_at.asc&limit=' + PAGE + '&offset=' + offset);
          rows.push.apply(rows, page || []);
          if (!page || page.length < PAGE) return rows;
        }
      }

      function applyRemote(remoteMembers, remoteEntries) {
        const cur = snapshot(state);
        const next = JSON.parse(JSON.stringify(state));
        next.periods = next.periods || {};
        let changed = false;
        const touchedM = [];
        const touchedE = [];
        const verUpd = {};

        const byId = new Map((next.members || []).map((m) => [m.id, m]));
        for (const r of remoteMembers) {
          if (cur.members[r.id] !== base.members[r.id]) continue;
          const prev = byId.get(r.id);
          if (r.deleted) {
            if (byId.delete(r.id)) {
              changed = true;
              if (prev) {
                pendingHistory.push({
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
              changed = true;
              const msg = prev ? 'Renamed member ' + prev.name + ' → ' + targetName : 'Added member ' + targetName;
              pendingHistory.push({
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
          if (cur.entries[key] !== base.entries[key]) {
            const bdat = base.entries[key] ? JSON.parse(base.entries[key]) : {};
            const ldat = next.periods[r.period] && next.periods[r.period].entries && next.periods[r.period].entries[r.date];
            if (!r.deleted && sj(r.data) !== base.entries[key] && diffConflicts(bdat, ldat, r.data, next.members).length) {
              delete verUpd[key];
              continue;
            }
            if (!r.deleted && sj(r.data) !== base.entries[key]) {
              const m = mergeDay(bdat, ldat, r.data);
              if (!next.periods[r.period]) next.periods[r.period] = { entries: {} };
              if (!next.periods[r.period].entries) next.periods[r.period].entries = {};
              next.periods[r.period].entries[r.date] = m;
              changed = true;
              const diff = describeDayDiff(r.date, ldat, m, next.members, base.members);
              pendingHistory.push({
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
              const diff = describeDayDiff(r.date, prevDay, null, next.members, base.members);
              pendingHistory.push({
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
          } else if (cur.entries[key] !== sj(r.data)) {
            if (!next.periods[r.period]) next.periods[r.period] = { entries: {} };
            if (!next.periods[r.period].entries) next.periods[r.period].entries = {};
            const localDay = next.periods[r.period].entries[r.date];
            next.periods[r.period].entries[r.date] = r.data;
            const wasExisting = cur.entries[key] !== undefined;
            const diff = describeDayDiff(r.date, localDay, r.data, next.members, base.members);
            pendingHistory.push({
              id: 'cloud:entry:' + key + ':v' + (r.version || r.updated_at || ''),
              ts: parseTs(r.updated_at) || Date.now(),
              actor: r.updated_by || 'Hostel mate',
              category: 'entry',
              title: (wasExisting ? 'Updated ' : 'Added ') + diff.label,
              details: diff.details,
              date: r.date,
              source: 'cloud'
            });
            changed = true;
          }
          touchedE.push(key);
        }

        if (changed) {
          state = next;
          stateDirty = true;
        }
        const after = snapshot(state);
        if (Object.keys(verUpd).length || touchedM.length || touchedE.length) {
          Object.keys(verUpd).forEach((k) => { base.ver[k] = verUpd[k]; });
          touchedM.forEach((id) => {
            if (after.members[id] !== undefined) base.members[id] = after.members[id];
            else delete base.members[id];
          });
          touchedE.forEach((k) => {
            if (after.entries[k] !== undefined) base.entries[k] = after.entries[k];
            else delete base.entries[k];
          });
          baseDirty = true;
        }
        return { changed };
      }

      async function push(retry) {
        retry = retry || 0;
        const cur = snapshot(state);
        const actor = config.deviceName || 'Demo User';
        const mUp = [];
        for (const m of state.members || []) {
          if (base.members[m.id] !== m.name) mUp.push({ id: m.id, name: m.name, deleted: false, updated_by: actor });
        }
        for (const id of Object.keys(base.members)) {
          if (cur.members[id] === undefined) mUp.push({ id, name: base.members[id], deleted: true, updated_by: actor });
        }

        const eUp = [];
        for (const [period, po] of Object.entries(state.periods || {})) {
          for (const [date, e] of Object.entries((po && po.entries) || {})) {
            const key = period + '::' + date;
            if (base.entries[key] !== cur.entries[key]) {
              eUp.push({ period, date, data: JSON.parse(JSON.stringify(e)), deleted: false, sig: cur.entries[key] });
            }
          }
        }
        for (const key of Object.keys(base.entries)) {
          if (cur.entries[key] === undefined) {
            const parts = key.split('::');
            eUp.push({ period: parts[0], date: parts[1], data: {}, deleted: true });
          }
        }

        const deletes = eUp.filter((x) => x.deleted).length;
        const baseDays = Object.keys(base.entries).length;
        if (deletes > 0 && !Object.keys(cur.entries).length && baseDays > 3) {
          throw fail('PAUSED', 'Sync paused: local data looks empty');
        }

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
          const diff = describeDayDiff(x.date, prevData, x.deleted ? null : x.data, state.members, base.members);
          if (!pushDate) pushDate = x.date;
          if (eUp.length === 1 && mUp.length === 0) diff.details.forEach((d) => singleDayDetails.push(d));
          const hasFieldDiffs = !(diff.details.length === 1 && diff.details[0].indexOf('Cleared all entries') === 0);
          if (x.deleted) {
            pushLines.push(hasFieldDiffs ? ('Cleared ' + diff.label + ' — ' + diff.details.join(' · ')) : diff.details[0]);
          } else {
            pushLines.push(diff.label + ' — ' + diff.details.join(' · '));
          }
        });

        let pushedMembers = 0;
        let pushedDays = 0;
        if (mUp.length) {
          await rest('/rest/v1/members?on_conflict=id', {
            method: 'POST',
            headers: { Prefer: 'resolution=merge-duplicates' },
            body: JSON.stringify(mUp)
          });
          mUp.forEach((m) => {
            if (m.deleted) delete base.members[m.id];
            else base.members[m.id] = m.name;
          });
          baseDirty = true;
          pushedMembers = mUp.length;
        }

        const conflicts = [];
        for (let i = 0; i < eUp.length; i += 200) {
          const chunk = eUp.slice(i, i + 200);
          let out;
          try {
            out = await rest('/rest/v1/rpc/save_days', {
              method: 'POST',
              body: JSON.stringify({
                p_by: actor,
                p_rows: chunk.map((x) => ({
                  period: x.period,
                  date: x.date,
                  data: x.data,
                  deleted: x.deleted,
                  base_version: base.ver[x.period + '::' + x.date] == null ? null : base.ver[x.period + '::' + x.date]
                }))
              })
            });
          } catch (e) {
            if (e.code === 'HTTP' && /error 404/.test(e.message)) throw fail('SETUP', 'Schema missing');
            throw e;
          }
          chunk.forEach((x, n) => {
            const item = out && out[n];
            const k = x.period + '::' + x.date;
            if (item && item.ok) {
              if (x.deleted) delete base.entries[k];
              else base.entries[k] = x.sig;
              base.ver[k] = item.version;
              baseDirty = true;
              pushedDays++;
            } else if (item) {
              conflicts.push({ x, row: item.row });
            }
          });
        }

        let unresolvedConflicts = 0;
        if (conflicts.length) {
          let autoResolved = 0;
          for (const { x, row } of conflicts) {
            const k = x.period + '::' + x.date;
            if (x.deleted || row.deleted) {
              base.ver[k] = row.version;
              if (x.deleted && !row.deleted) {
                state.periods = state.periods || {};
                state.periods[x.period] = state.periods[x.period] || { entries: {} };
                state.periods[x.period].entries = state.periods[x.period].entries || {};
                state.periods[x.period].entries[x.date] = row.data;
                stateDirty = true;
                base.entries[k] = sj(row.data);
              }
              baseDirty = true;
              autoResolved++;
              continue;
            }
            const bd = base.entries[k] ? JSON.parse(base.entries[k]) : {};
            const clashItems = diffConflicts(bd, x.data, row.data, state.members);
            if (!clashItems.length) {
              const merged = mergeDay(bd, x.data, row.data);
              state.periods = state.periods || {};
              state.periods[x.period] = state.periods[x.period] || { entries: {} };
              state.periods[x.period].entries = state.periods[x.period].entries || {};
              state.periods[x.period].entries[x.date] = merged;
              stateDirty = true;
              base.ver[k] = row.version;
              baseDirty = true;
              autoResolved++;
            }
          }
          if (retry < 1 && autoResolved > 0) {
            const nextRes = await push(retry + 1);
            pushedMembers += nextRes.pushedMembers || 0;
            pushedDays += nextRes.pushedDays || 0;
            unresolvedConflicts = nextRes.unresolvedConflicts || 0;
          } else {
            unresolvedConflicts = conflicts.length - autoResolved;
          }
        }

        const pushSummary = pushLines.length
          ? (pushLines.length <= 2 ? pushLines.join(' · ') : pushLines.slice(0, 2).join(' · ') + ' (+' + (pushLines.length - 2) + ' more)')
          : '';
        const pushDetails = singleDayDetails.length ? singleDayDetails : pushLines;
        return { pushedMembers, pushedDays, pushSummary, pushDetails, pushDate, pushCategory: pushedDays > 0 ? 'entry' : 'member', unresolvedConflicts };
      }

      let syncError = null;
      let pushRes = { pushedMembers: 0, pushedDays: 0, unresolvedConflicts: 0 };
      let remotePullChanged = false;
      try {
        const lastTs = parseTs(config.lastPull);
        const since = (!Number.isFinite(lastTs) || config.lastPull === EPOCH)
          ? EPOCH
          : new Date(Math.max(0, lastTs - OVERLAP_MS)).toISOString();
        const remoteMembers = await fetchAll('members', since);
        const remoteEntries = await fetchAll('entries', since);
        const pullRes = applyRemote(remoteMembers, remoteEntries);
        remotePullChanged = !!pullRes.changed;
        let newest = (!Number.isFinite(lastTs) || config.lastPull === EPOCH) ? 0 : lastTs;
        remoteMembers.concat(remoteEntries).forEach((r) => {
          const t = parseTs(r.updated_at);
          if (Number.isFinite(t) && t > newest) newest = t;
        });
        if (newest) {
          config.lastPull = new Date(newest).toISOString();
          configDirty = true;
        }

        pushRes = await push(0);
        if (!pushRes.unresolvedConflicts) {
          config.lastSyncAt = Date.now();
          configDirty = true;
        }
      } catch (err) {
        syncError = err;
      }

      const toWrite = {};
      if (stateDirty) toWrite[STATE_KEY] = JSON.stringify(state);
      if (baseDirty) toWrite[BASE_KEY] = JSON.stringify(base);
      if (configDirty) toWrite[CFG_KEY] = JSON.stringify(config);
      if (pendingHistory.length) {
        const nextHistoryRaw = appendHistoryItems(raw[HISTORY_KEY], pendingHistory);
        if (nextHistoryRaw) toWrite[HISTORY_KEY] = nextHistoryRaw;
      }
      if (Object.keys(toWrite).length) {
        await store.setMany(toWrite);
      }

      if (syncError) {
        /* Transient network failures re-throw so SyncManager schedules native OS/browser retry;
           auth/setup/paused errors stop cleanly until the user opens the app. */
        if (syncError.code === 'NET') throw syncError;
        return {
          ok: false,
          code: syncError.code || 'ERR',
          pushedMembers: pushRes.pushedMembers,
          pushedDays: pushRes.pushedDays,
          remoteChanged: remotePullChanged
        };
      }

      if ((pushRes.pushedMembers > 0 || pushRes.pushedDays > 0) && !o.skipPushNotify) {
        try {
          let senderEndpoint = '';
          if (root.registration && root.registration.pushManager && typeof root.registration.pushManager.getSubscription === 'function') {
            const sub = await root.registration.pushManager.getSubscription().catch(() => null);
            if (sub && sub.endpoint) senderEndpoint = sub.endpoint;
          }
          const actor = (config.deviceName && String(config.deviceName).trim()) || 'Hostel mate';
          const fallbackParts = [];
          if (pushRes.pushedDays > 0) fallbackParts.push(pushRes.pushedDays + ' day' + (pushRes.pushedDays === 1 ? '' : 's'));
          if (pushRes.pushedMembers > 0) fallbackParts.push(pushRes.pushedMembers + ' member change' + (pushRes.pushedMembers === 1 ? '' : 's'));
          const rawSummary = String(pushRes.pushSummary || ('Updated ' + fallbackParts.join(' and ') + '.')).trim();
          const hasActorPrefix = /^(done by|updated by)\b/i.test(rawSummary);
          const formattedSummary = hasActorPrefix ? rawSummary : ('Done by ' + actor + ': ' + rawSummary);
          await callFunction('push-notifications', {
            method: 'POST',
            body: JSON.stringify({
              action: 'notify-sync',
              senderEndpoint,
              deviceName: actor,
              actor,
              summary: formattedSummary,
              details: Array.isArray(pushRes.pushDetails) ? pushRes.pushDetails.slice(0, 6) : [],
              date: pushRes.pushDate || '',
              category: pushRes.pushCategory || 'sync'
            })
          });
        } catch (e) {
          /* ignore push notification errors during background sync */
        }
      }

      return {
        ok: true,
        pushedMembers: pushRes.pushedMembers,
        pushedDays: pushRes.pushedDays,
        remoteChanged: remotePullChanged,
        unresolvedConflicts: pushRes.unresolvedConflicts
      };
    });
  }

  const api = {
    sync: runBackgroundSync,
    snapshot,
    mergeDay,
    diffConflicts,
    canon,
    sj
  };

  root.HLBackgroundSync = api;
})(typeof self !== 'undefined' ? self : globalThis);
