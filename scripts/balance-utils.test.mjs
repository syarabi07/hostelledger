import test from 'node:test';
import assert from 'node:assert/strict';
import '../hostel-ledger-pwa/balance-utils.js';

const {
  normalizeSnapshotMap,
  recordBalanceSnapshot,
  resolvePreviousBalanceInfo,
  computeEntryBalancePreview,
  parseBalanceDetailLine,
  getPeriodBalanceChanges,
  buildDailyBalanceLedger,
  buildPeriodBalanceList
} = globalThis.HLBalanceUtils;

test('recordBalanceSnapshot records meaningful balance transitions, keeps an ordered trail, and ignores 0-delta meal-only edits', () => {
  const first = recordBalanceSnapshot({}, '2026-12-01', 0, 1000, {
    label: 'Before Mon 1 Dec update',
    title: 'Added Mon 1 Dec',
    note: 'Added ৳1,000 deposit for Rahim',
    actor: 'Demo User',
    date: '2026-12-01',
    ts: 1000
  });
  assert.equal(first.changed, true);
  assert.equal(first.map['2026-12-01'].prev, 0);
  assert.equal(first.map['2026-12-01'].next, 1000);
  assert.equal(first.map['2026-12-01'].delta, 1000);
  assert.equal(first.map['2026-12-01'].trail.length, 1);

  // Meal-only edit leaves Balance in hand at 1000 -> must NOT overwrite previous or pollute trail
  const mealOnly = recordBalanceSnapshot(first.map, '2026-12-01', 1000, 1000, {
    label: 'Before Tue 2 Dec update',
    date: '2026-12-02',
    ts: 2000
  });
  assert.equal(mealOnly.changed, false);
  assert.equal(mealOnly.map['2026-12-01'].prev, 0);
  assert.equal(mealOnly.map['2026-12-01'].next, 1000);
  assert.equal(mealOnly.map['2026-12-01'].trail.length, 1);

  // Subsequent expense reduces Balance in hand from 1000 -> 650, preserving older record in trail
  const second = recordBalanceSnapshot(mealOnly.map, '2026-12-01', 1000, 650, {
    label: 'Before Wed 3 Dec update',
    title: 'Added Wed 3 Dec',
    note: 'Kitchen expense ৳0 → ৳350',
    actor: 'Rahim',
    date: '2026-12-03',
    ts: 3000
  });
  assert.equal(second.changed, true);
  assert.equal(second.map['2026-12-01'].prev, 1000);
  assert.equal(second.map['2026-12-01'].next, 650);
  assert.equal(second.map['2026-12-01'].delta, -350);
  assert.equal(second.map['2026-12-01'].trail.length, 2);
  assert.equal(second.map['2026-12-01'].trail[0].delta, -350);
  assert.equal(second.map['2026-12-01'].trail[1].delta, 1000);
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
  const newDay = computeEntryBalancePreview({
    savedPeriodBalance: 800,
    savedDayEntry: { deposits: {}, extra: 0, expense: 0, withdrawals: [] },
    draftDayTotals: { dep: 500, extra: 0, expense: 50, cashTaken: 0 }
  });
  assert.equal(newDay.previousBalance, 800);
  assert.equal(newDay.projectedBalance, 1250);
  assert.equal(newDay.deltaFromSaved, 450);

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

test('normalizeSnapshotMap migrates legacy single-snapshot records into trail and strips invalid entries', () => {
  const cleaned = normalizeSnapshotMap({
    bad: { prev: 10, next: 20 },
    '2026-12-01': { prev: 100, next: 100, ts: 1 },
    '2026-11-01': { prev: 100, next: 250, label: 'Test', date: '2026-11-10', ts: 99 }
  });
  assert.deepEqual(Object.keys(cleaned), ['2026-11-01']);
  assert.equal(cleaned['2026-11-01'].delta, 150);
  assert.equal(cleaned['2026-11-01'].trail.length, 1);
  assert.equal(cleaned['2026-11-01'].trail[0].prev, 100);
  assert.equal(cleaned['2026-11-01'].trail[0].next, 250);
});

test('parseBalanceDetailLine and getPeriodBalanceChanges merge trail and legacy historyLog entries without duplicates', () => {
  assert.deepEqual(parseBalanceDetailLine('Balance in hand: ৳800 → ৳1,250 (+৳450)'), {
    prev: 800,
    next: 1250,
    delta: 450
  });
  assert.deepEqual(parseBalanceDetailLine('Balance in hand: −৳100 → ৳200 (+৳300)'), {
    prev: -100,
    next: 200,
    delta: 300
  });

  const { map } = recordBalanceSnapshot({}, '2026-12-01', 800, 1250, {
    title: 'Updated 2 Dec',
    note: 'Deposit +৳500 · Expense ৳50',
    actor: 'Demo User',
    date: '2026-12-02',
    ts: 20000
  });

  const historyLog = [
    // Duplicate of the snapshot above (within 15s window, same prev/next/date) -> deduped
    {
      id: 'h2',
      ts: 20500,
      actor: 'Demo User',
      title: 'Updated 2 Dec',
      date: '2026-12-02',
      details: ['Added ৳500 deposit', 'Balance in hand: ৳800 → ৳1,250 (+৳450)']
    },
    // Older record only in historyLog -> preserved!
    {
      id: 'h1',
      ts: 10000,
      actor: 'Rahim',
      title: 'Added 1 Dec',
      date: '2026-12-01',
      details: ['Added ৳800 deposit', 'Balance in hand: ৳0 → ৳800 (+৳800)']
    },
    // Different month -> excluded from Dec 2026 changes
    {
      id: 'h0',
      ts: 5000,
      actor: 'Rahim',
      title: 'Added 15 Nov',
      date: '2026-11-15',
      details: ['Balance in hand: ৳0 → ৳300 (+৳300)']
    }
  ];

  const changes = getPeriodBalanceChanges({
    periodKey: '2026-12-01',
    periodDays: ['2026-12-01', '2026-12-02', '2026-12-03'],
    snapshotMap: map,
    historyLog
  });

  assert.equal(changes.length, 2);
  assert.equal(changes[0].prev, 800);
  assert.equal(changes[0].next, 1250);
  assert.equal(changes[1].prev, 0);
  assert.equal(changes[1].next, 800);
  assert.equal(changes[1].actor, 'Rahim');
  assert.equal(changes[1].note, 'Added ৳800 deposit');
});

test('buildDailyBalanceLedger and buildPeriodBalanceList compute daily running balances and multi-period summaries', () => {
  const dailyRows = buildDailyBalanceLedger({
    daily: [
      { date: '2026-12-01', meals: 4, deposits: 1000, expense: 200, cashTaken: 0 },
      { date: '2026-12-02', meals: 4, deposits: 0, expense: 0, cashTaken: 0 }, // meals-only day skipped in cash ledger
      { date: '2026-12-03', meals: 4, deposits: 500, expense: 50, cashTaken: 100 }
    ]
  });
  assert.equal(dailyRows.length, 2);
  // Newest first
  assert.equal(dailyRows[0].date, '2026-12-03');
  assert.equal(dailyRows[0].opening, 800);
  assert.equal(dailyRows[0].dayNet, 350);
  assert.equal(dailyRows[0].closing, 1150);

  assert.equal(dailyRows[1].date, '2026-12-01');
  assert.equal(dailyRows[1].opening, 0);
  assert.equal(dailyRows[1].dayNet, 800);
  assert.equal(dailyRows[1].closing, 800);

  const periodList = buildPeriodBalanceList({
    currentPeriod: '2026-12-01',
    periods: {
      '2026-12-01': { entries: { '2026-12-01': { extra: 500 } } },
      '2026-11-01': { entries: { '2026-11-10': { extra: 300 } } },
      '2026-10-01': { entries: {} } // empty non-current period omitted
    },
    summarizePeriod: (key) => {
      if (key === '2026-12-01') return { totalDeposits: 500, totalExpense: 0, totalCashTaken: 0, totalMeals: 0, balanceInHand: 500, activeDays: 1, daily: [{ date: '2026-12-01', deposits: 500, expense: 0, cashTaken: 0 }] };
      if (key === '2026-11-01') return { totalDeposits: 300, totalExpense: 50, totalCashTaken: 0, totalMeals: 2, balanceInHand: 250, activeDays: 1, daily: [{ date: '2026-11-10', deposits: 300, expense: 50, cashTaken: 0 }] };
      return null;
    }
  });

  assert.equal(periodList.length, 2);
  assert.equal(periodList[0].periodKey, '2026-12-01');
  assert.equal(periodList[0].isCurrent, true);
  assert.equal(periodList[1].periodKey, '2026-11-01');
  assert.equal(periodList[1].balanceInHand, 250);
});
