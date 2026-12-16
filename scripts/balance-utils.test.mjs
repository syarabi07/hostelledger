import test from 'node:test';
import assert from 'node:assert/strict';
import '../hostel-ledger-pwa/balance-utils.js';

const {
  normalizeSnapshotMap,
  recordBalanceSnapshot,
  resolvePreviousBalanceInfo,
  computeEntryBalancePreview
} = globalThis.HLBalanceUtils;

test('recordBalanceSnapshot records meaningful balance transitions and ignores 0-delta meal-only edits', () => {
  const first = recordBalanceSnapshot({}, '2026-12-01', 0, 1000, {
    label: 'Before Mon 1 Dec update',
    date: '2026-12-01',
    ts: 1000
  });
  assert.equal(first.changed, true);
  assert.deepEqual(first.map['2026-12-01'], {
    prev: 0,
    next: 1000,
    delta: 1000,
    label: 'Before Mon 1 Dec update',
    date: '2026-12-01',
    ts: 1000
  });

  // Meal-only edit leaves Balance in hand at 1000 -> must NOT overwrite previous (0 -> 1000)
  const mealOnly = recordBalanceSnapshot(first.map, '2026-12-01', 1000, 1000, {
    label: 'Before Tue 2 Dec update',
    date: '2026-12-02',
    ts: 2000
  });
  assert.equal(mealOnly.changed, false);
  assert.equal(mealOnly.map['2026-12-01'].prev, 0);
  assert.equal(mealOnly.map['2026-12-01'].next, 1000);

  // Subsequent expense reduces Balance in hand from 1000 -> 650
  const second = recordBalanceSnapshot(mealOnly.map, '2026-12-01', 1000, 650, {
    label: 'Before Wed 3 Dec update',
    date: '2026-12-03',
    ts: 3000
  });
  assert.equal(second.changed, true);
  assert.deepEqual(second.map['2026-12-01'], {
    prev: 1000,
    next: 650,
    delta: -350,
    label: 'Before Wed 3 Dec update',
    date: '2026-12-03',
    ts: 3000
  });
});

test('resolvePreviousBalanceInfo prefers matching edit snapshot and falls back to prior active day otherwise', () => {
  const summary = {
    balanceInHand: 1250,
    daily: [
      { date: '2026-12-01', deposits: 1000, expense: 200, cashTaken: 0, balance: 800, hasActivity: true },
      { date: '2026-12-02', deposits: 500, expense: 50, cashTaken: 0, balance: 1250, hasActivity: true },
      { date: '2026-12-03', deposits: 0, expense: 0, cashTaken: 0, balance: 1250, hasActivity: false }
    ]
  };

  // Exact snapshot matches current balance (e.g. edited Dec 1 later, reducing 1450 -> 1250)
  const { map } = recordBalanceSnapshot({}, '2026-12-01', 1450, 1250, {
    label: 'Before Tue 1 Dec update',
    date: '2026-12-01',
    ts: 5000
  });
  const fromSnap = resolvePreviousBalanceInfo(summary, '2026-12-01', map);
  assert.equal(fromSnap.source, 'snapshot');
  assert.equal(fromSnap.previous, 1450);
  assert.equal(fromSnap.current, 1250);
  assert.equal(fromSnap.delta, -200);
  assert.equal(fromSnap.contextLabel, 'Before Tue 1 Dec update');

  // No snapshot (e.g. freshly imported Excel / restored backup) -> falls back to balance before last cash day
  const fromPrior = resolvePreviousBalanceInfo(summary, '2026-12-01', {}, {
    formatDate: (d) => d.slice(5)
  });
  assert.equal(fromPrior.source, 'prior-day');
  assert.equal(fromPrior.previous, 800);
  assert.equal(fromPrior.current, 1250);
  assert.equal(fromPrior.delta, 450);
  assert.equal(fromPrior.contextLabel, 'Before 12-02');
});

test('resolvePreviousBalanceInfo handles opening balance and empty periods', () => {
  const oneDay = resolvePreviousBalanceInfo({
    balanceInHand: 500,
    daily: [{ date: '2026-12-01', deposits: 500, expense: 0, cashTaken: 0, balance: 500, hasActivity: true }]
  }, '2026-12-01', {});
  assert.equal(oneDay.source, 'opening');
  assert.equal(oneDay.previous, 0);
  assert.equal(oneDay.delta, 500);

  const empty = resolvePreviousBalanceInfo({
    balanceInHand: 0,
    daily: [{ date: '2026-12-01', deposits: 0, expense: 0, cashTaken: 0, balance: 0, hasActivity: false }]
  }, '2026-12-01', {});
  assert.equal(empty.source, 'empty');
  assert.equal(empty.hasPrevious, false);
});

test('computeEntryBalancePreview computes live before -> projected balance for new and existing days', () => {
  // Adding a new day when period balance in hand is 800
  const newDay = computeEntryBalancePreview({
    savedPeriodBalance: 800,
    savedDayEntry: { deposits: {}, extra: 0, expense: 0, withdrawals: [] },
    draftDayTotals: { dep: 500, extra: 0, expense: 50, cashTaken: 0 }
  });
  assert.equal(newDay.previousBalance, 800);
  assert.equal(newDay.projectedBalance, 1250);
  assert.equal(newDay.deltaFromSaved, 450);

  // Editing an existing day that already contributed +450 (period balance 1250 -> increase expense by 150 -> 1100)
  const editDay = computeEntryBalancePreview({
    savedPeriodBalance: 1250,
    savedDayEntry: { deposits: { m1: 500 }, extra: 0, expense: 50, cashTaken: 0 },
    draftDayTotals: { dep: 500, extra: 0, expense: 200, cashTaken: 0 }
  });
  assert.equal(editDay.previousBalance, 1250);
  assert.equal(editDay.beforeThisDay, 800);
  assert.equal(editDay.projectedBalance, 1100);
  assert.equal(editDay.deltaFromSaved, -150);
});

test('normalizeSnapshotMap strips invalid keys and caps history', () => {
  const cleaned = normalizeSnapshotMap({
    bad: { prev: 10, next: 20 },
    '2026-12-01': { prev: 100, next: 100, ts: 1 }, // zero delta stripped
    '2026-11-01': { prev: 100, next: 250, label: 'Test', date: '2026-11-10', ts: 99 }
  });
  assert.deepEqual(Object.keys(cleaned), ['2026-11-01']);
  assert.equal(cleaned['2026-11-01'].delta, 150);
});
