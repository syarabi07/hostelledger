/* Hostel Ledger - Pure previous-balance tracking & preview helpers (browser & unit tests). */
(function (root) {
  'use strict';

  const MAX_SNAPSHOT_PERIODS = 36;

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

  function normalizeSnapshotMap(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const entries = [];
    Object.entries(raw).forEach(([key, val]) => {
      if (!validPeriodKey(key) || !val || typeof val !== 'object') return;
      const prev = round2(val.prev);
      const next = round2(val.next);
      const delta = round2(next - prev);
      if (Math.abs(delta) < 0.01) return;
      entries.push([
        key,
        {
          prev,
          next,
          delta,
          label: String(val.label || '').trim().slice(0, 64),
          date: validPeriodKey(val.date) ? val.date : null,
          ts: Number(val.ts) || 0
        }
      ]);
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
    const nextMap = Object.assign({}, clean);
    nextMap[periodKey] = {
      prev,
      next,
      delta,
      label: String(opts.label || '').trim().slice(0, 64),
      date: validPeriodKey(opts.date) ? opts.date : null,
      ts: Number(opts.ts) || Date.now()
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

  root.HLBalanceUtils = {
    round2,
    normalizeSnapshotMap,
    recordBalanceSnapshot,
    resolvePreviousBalanceInfo,
    computeEntryBalancePreview
  };
})(typeof window !== 'undefined' ? window : globalThis);
