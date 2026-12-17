/* Hostel Ledger - Pure previous-balance tracking, history trail & preview helpers (browser & unit tests). */
(function (root) {
  'use strict';

  const MAX_SNAPSHOT_PERIODS = 36;
  const MAX_TRAIL_PER_PERIOD = 120;

  function round2(v) {
    const n = Math.round((Number(v || 0) + Number.EPSILON) * 100) / 100;
    return Math.abs(n) < 0.005 ? 0 : n;
  }

  function validPeriodKey(k) {
    return typeof k === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k);
  }

  function sumDepositsFromEntry(entry) {
    if (!entry || typeof entry !== 'object') return 0;
    let total = Number(entry.extra || 0) || 0;
    if (entry.deposits && typeof entry.deposits === 'object') {
      Object.values(entry.deposits).forEach((v) => {
        const n = Number(v || 0);
        if (Number.isFinite(n) && n > 0) total += n;
      });
    }
    return round2(total);
  }

  function sumCashTakenFromEntry(entry) {
    if (!entry || typeof entry !== 'object') return 0;
    if (typeof entry.cashTaken === 'number' && Number.isFinite(entry.cashTaken)) {
      return round2(Math.max(0, entry.cashTaken));
    }
    if (Array.isArray(entry.withdrawals)) {
      return round2(entry.withdrawals.reduce((sum, w) => {
        const n = Number(w && (w.amount ?? w.value));
        return sum + (Number.isFinite(n) && n > 0 ? n : 0);
      }, 0));
    }
    return 0;
  }

  function normalizeTrailItem(raw, fallbackDate) {
    if (!raw || typeof raw !== 'object') return null;
    const prev = round2(raw.prev);
    const next = round2(raw.next);
    const delta = round2(next - prev);
    if (Math.abs(delta) < 0.01) return null;
    const ts = Number(raw.ts) || 0;
    const date = validPeriodKey(raw.date) ? raw.date : (validPeriodKey(fallbackDate) ? fallbackDate : null);
    const label = String(raw.label || '').trim().slice(0, 72);
    const title = String(raw.title || '').trim().slice(0, 72);
    const note = String(raw.note || '').trim().slice(0, 180);
    const actor = String(raw.actor || '').trim().slice(0, 48);
    const id = String(raw.id || `b_${ts || 0}_${prev}_${next}_${date || ''}`).slice(0, 80);
    return { id, prev, next, delta, label, title, note, actor, date, ts };
  }

  function normalizeTrailList(rawTrail, fallbackSnap) {
    const out = [];
    const seen = new Set();
    const list = Array.isArray(rawTrail) ? rawTrail : (fallbackSnap ? [fallbackSnap] : []);
    list.forEach((item) => {
      const norm = normalizeTrailItem(item, fallbackSnap && fallbackSnap.date);
      if (!norm) return;
      const dedupKey = `${norm.ts}:${norm.prev}:${norm.next}:${norm.date || ''}`;
      if (seen.has(dedupKey)) return;
      seen.add(dedupKey);
      out.push(norm);
    });
    out.sort((a, b) => (b.ts || 0) - (a.ts || 0));
    return out.slice(0, MAX_TRAIL_PER_PERIOD);
  }

  function normalizeSnapshotMap(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const entries = [];
    Object.entries(raw).forEach(([key, val]) => {
      if (!validPeriodKey(key) || !val || typeof val !== 'object') return;
      const prev = round2(val.prev);
      const next = round2(val.next);
      const delta = round2(next - prev);
      const trail = normalizeTrailList(val.trail, Math.abs(delta) >= 0.01 ? val : null);
      if (Math.abs(delta) < 0.01 && !trail.length) return;
      const effective = Math.abs(delta) >= 0.01
        ? {
            prev,
            next,
            delta,
            label: String(val.label || '').trim().slice(0, 72),
            title: String(val.title || '').trim().slice(0, 72),
            note: String(val.note || '').trim().slice(0, 180),
            actor: String(val.actor || '').trim().slice(0, 48),
            date: validPeriodKey(val.date) ? val.date : null,
            ts: Number(val.ts) || 0,
            trail
          }
        : {
            prev: trail[0].prev,
            next: trail[0].next,
            delta: trail[0].delta,
            label: trail[0].label,
            title: trail[0].title,
            note: trail[0].note,
            actor: trail[0].actor,
            date: trail[0].date,
            ts: trail[0].ts,
            trail
          };
      entries.push([key, effective]);
    });
    entries.sort((a, b) => (b[1].ts || 0) - (a[1].ts || 0));
    return Object.fromEntries(entries.slice(0, MAX_SNAPSHOT_PERIODS));
  }

  function recordBalanceSnapshot(map, periodKey, prevBalance, nextBalance, meta) {
    const clean = normalizeSnapshotMap(map);
    if (!validPeriodKey(periodKey)) return { map: clean, changed: false };
    const prev = round2(prevBalance);
    const next = round2(nextBalance);
    const delta = round2(next - prev);
    if (Math.abs(delta) < 0.01) {
      return { map: clean, changed: false };
    }
    const opts = meta && typeof meta === 'object' ? meta : {};
    const existing = clean[periodKey];
    const ts = Number(opts.ts) || Date.now();
    const record = normalizeTrailItem({
      id: opts.id || `b_${ts}_${Math.random().toString(36).slice(2, 7)}`,
      prev,
      next,
      delta,
      label: opts.label || '',
      title: opts.title || '',
      note: opts.note || '',
      actor: opts.actor || '',
      date: opts.date || null,
      ts
    });
    const prevTrail = existing && Array.isArray(existing.trail) ? existing.trail : [];
    const trail = normalizeTrailList([record, ...prevTrail]);
    const nextMap = Object.assign({}, clean);
    nextMap[periodKey] = {
      prev,
      next,
      delta,
      label: record.label,
      title: record.title,
      note: record.note,
      actor: record.actor,
      date: record.date,
      ts: record.ts,
      trail
    };
    return { map: normalizeSnapshotMap(nextMap), changed: true };
  }

  function resolvePreviousBalanceInfo(summary, periodKey, snapshotMap, opts) {
    const options = opts && typeof opts === 'object' ? opts : {};
    const formatDate = typeof options.formatDate === 'function' ? options.formatDate : (d) => d;
    const current = round2(summary && summary.balanceInHand);
    const snap = snapshotMap && validPeriodKey(periodKey) ? snapshotMap[periodKey] : null;

    if (snap && Math.abs(round2(snap.next) - current) < 0.01 && Math.abs(round2(snap.prev) - current) >= 0.01) {
      const prev = round2(snap.prev);
      return {
        hasPrevious: true,
        previous: prev,
        current,
        delta: round2(current - prev),
        contextLabel: snap.label || (snap.date ? `Before ${formatDate(snap.date)} update` : 'Before last change'),
        date: snap.date || null,
        source: 'snapshot'
      };
    }

    const daily = Array.isArray(summary && summary.daily) ? summary.daily : [];
    const cashDays = [];
    daily.forEach((d, idx) => {
      if (!d) return;
      const hasCash = (Number(d.deposits) || 0) > 0 || (Number(d.expense) || 0) > 0 || (Number(d.cashTaken) || 0) > 0;
      if (hasCash) cashDays.push({ d, idx });
    });

    if (cashDays.length >= 2) {
      const last = cashDays[cashDays.length - 1];
      const prev = last.idx > 0 ? round2(daily[last.idx - 1].balance) : 0;
      return {
        hasPrevious: true,
        previous: prev,
        current,
        delta: round2(current - prev),
        contextLabel: `Before ${formatDate(last.d.date)}`,
        date: last.d.date,
        source: 'prior-day'
      };
    }

    if (cashDays.length === 1) {
      return {
        hasPrevious: true,
        previous: 0,
        current,
        delta: current,
        contextLabel: 'Opening balance',
        date: cashDays[0].d.date,
        source: 'opening'
      };
    }

    return {
      hasPrevious: false,
      previous: 0,
      current,
      delta: 0,
      contextLabel: 'No cash entries yet',
      date: null,
      source: 'empty'
    };
  }

  function computeEntryBalancePreview(params) {
    const p = params && typeof params === 'object' ? params : {};
    const previousBalance = round2(p.savedPeriodBalance);
    const saved = p.savedDayEntry || {};
    const draft = p.draftDayTotals || {};

    const savedDep = sumDepositsFromEntry(saved);
    const savedExpense = round2(Math.max(0, Number(saved.expense || 0) || 0));
    const savedCashTaken = sumCashTakenFromEntry(saved);
    const savedDayNet = round2(savedDep - savedExpense - savedCashTaken);

    const beforeThisDay = round2(previousBalance - savedDayNet);

    const draftDep = round2(Math.max(0, Number(draft.dep || 0) || 0) + Math.max(0, Number(draft.extra || 0) || 0));
    const draftExpense = round2(Math.max(0, Number(draft.expense || 0) || 0));
    const draftCashTaken = round2(Math.max(0, Number(draft.cashTaken || 0) || 0));
    const draftDayNet = round2(draftDep - draftExpense - draftCashTaken);

    const projectedBalance = round2(beforeThisDay + draftDayNet);
    const deltaFromSaved = round2(projectedBalance - previousBalance);

    return {
      previousBalance,
      beforeThisDay,
      savedDayNet,
      draftDayNet,
      projectedBalance,
      deltaFromSaved
    };
  }

  function parseAmountToken(token) {
    const normalized = String(token || '')
      .replace(/\u2212/g, '-')
      .replace(/[৳,\s+]/g, '');
    const n = Number(normalized);
    return Number.isFinite(n) ? round2(n) : null;
  }

  function parseBalanceDetailLine(line) {
    if (typeof line !== 'string') return null;
    const m = line.match(/Balance in hand:\s*([^\u2192]+)\u2192\s*([^(]+?)(?:\(([^)]+)\))?\s*$/i);
    if (!m) return null;
    const prev = parseAmountToken(m[1]);
    const next = parseAmountToken(m[2]);
    if (prev === null || next === null) return null;
    const delta = round2(next - prev);
    if (Math.abs(delta) < 0.01) return null;
    return { prev, next, delta };
  }

  function getPeriodBalanceChanges(params) {
    const p = params && typeof params === 'object' ? params : {};
    const periodKey = p.periodKey;
    const periodDays = Array.isArray(p.periodDays) ? p.periodDays : [];
    const daySet = new Set(periodDays);
    const snapshotMap = p.snapshotMap && typeof p.snapshotMap === 'object' ? p.snapshotMap : {};
    const historyLog = Array.isArray(p.historyLog) ? p.historyLog : [];

    const snap = validPeriodKey(periodKey) ? snapshotMap[periodKey] : null;
    const trail = snap && Array.isArray(snap.trail)
      ? snap.trail.map((item) => Object.assign({}, item, { source: 'snapshot' }))
      : [];

    const records = trail.slice();
    historyLog.forEach((h) => {
      if (!h || typeof h !== 'object') return;
      const details = Array.isArray(h.details) ? h.details : [];
      const balLine = details.find((d) => /^Balance in hand:/i.test(String(d || '')));
      if (!balLine) return;
      if (h.date && daySet.size && !daySet.has(h.date)) return;
      if (!h.date && daySet.size) return;
      const parsed = parseBalanceDetailLine(String(balLine));
      if (!parsed) return;
      const ts = Number(h.ts) || 0;
      const alreadyExists = records.some((r) =>
        Math.abs((r.ts || 0) - ts) <= 15000 &&
        Math.abs(r.prev - parsed.prev) < 0.01 &&
        Math.abs(r.next - parsed.next) < 0.01 &&
        (!r.date || !h.date || r.date === h.date)
      );
      if (alreadyExists) return;
      const noteLines = details.filter((d) => d !== balLine).slice(0, 3);
      records.push({
        id: String(h.id || `hist_${ts}_${parsed.prev}_${parsed.next}`),
        prev: parsed.prev,
        next: parsed.next,
        delta: parsed.delta,
        label: '',
        title: String(h.title || '').trim(),
        note: noteLines.join(' · ').slice(0, 180),
        actor: String(h.actor || '').trim(),
        date: validPeriodKey(h.date) ? h.date : null,
        ts,
        source: 'history'
      });
    });

    records.sort((a, b) => (b.ts || 0) - (a.ts || 0));
    return records;
  }

  function buildDailyBalanceLedger(summary) {
    const daily = Array.isArray(summary && summary.daily) ? summary.daily : [];
    const rows = [];
    let running = 0;
    daily.forEach((d) => {
      if (!d) return;
      const deposits = round2(d.deposits || 0);
      const expense = round2(d.expense || 0);
      const cashTaken = round2(d.cashTaken || 0);
      const meals = round2(d.meals || 0);
      const dayNet = round2(deposits - expense - cashTaken);
      const opening = round2(running);
      const closing = round2(opening + dayNet);
      running = closing;
      if (deposits > 0 || expense > 0 || cashTaken > 0) {
        rows.push({
          date: d.date,
          opening,
          deposits,
          expense,
          cashTaken,
          outflow: round2(expense + cashTaken),
          dayNet,
          closing,
          meals
        });
      }
    });
    rows.reverse();
    return rows;
  }

  function buildPeriodBalanceList(params) {
    const p = params && typeof params === 'object' ? params : {};
    const periods = p.periods && typeof p.periods === 'object' ? p.periods : {};
    const currentPeriod = validPeriodKey(p.currentPeriod) ? p.currentPeriod : null;
    const summarizePeriod = typeof p.summarizePeriod === 'function' ? p.summarizePeriod : null;
    if (!summarizePeriod) return [];

    const keys = new Set(Object.keys(periods).filter(validPeriodKey));
    if (currentPeriod) keys.add(currentPeriod);
    if (p.snapshotMap && typeof p.snapshotMap === 'object') {
      Object.keys(p.snapshotMap).filter(validPeriodKey).forEach((k) => keys.add(k));
    }

    const out = [];
    Array.from(keys).sort((a, b) => b.localeCompare(a)).forEach((key) => {
      const pObj = periods[key];
      const hasRawEntries = pObj && pObj.entries && Object.keys(pObj.entries).length > 0;
      const hasSnap = !!(p.snapshotMap && p.snapshotMap[key]);
      if (!hasRawEntries && !hasSnap && key !== currentPeriod) return;
      const s = summarizePeriod(key);
      if (!s) return;
      let lastCashDate = null;
      (s.daily || []).forEach((d) => {
        if (d && ((Number(d.deposits) || 0) > 0 || (Number(d.expense) || 0) > 0 || (Number(d.cashTaken) || 0) > 0)) {
          lastCashDate = d.date;
        }
      });
      out.push({
        periodKey: key,
        isCurrent: key === currentPeriod,
        deposits: round2(s.totalDeposits),
        expense: round2(s.totalExpense),
        cashTaken: round2(s.totalCashTaken),
        meals: round2(s.totalMeals),
        balanceInHand: round2(s.balanceInHand),
        activeDays: Number(s.activeDays) || 0,
        lastCashDate
      });
    });

    return out;
  }

  root.HLBalanceUtils = {
    round2,
    normalizeSnapshotMap,
    recordBalanceSnapshot,
    resolvePreviousBalanceInfo,
    computeEntryBalancePreview,
    parseBalanceDetailLine,
    getPeriodBalanceChanges,
    buildDailyBalanceLedger,
    buildPeriodBalanceList
  };
})(typeof window !== 'undefined' ? window : globalThis);
