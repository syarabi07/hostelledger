import test from 'node:test';
import assert from 'node:assert/strict';
import '../hostel-ledger-pwa/cloud-bg.js';

const bgSync = globalThis.HLBackgroundSync;

function makeStore(initial = {}) {
  const data = Object.assign({}, initial);
  const writes = [];
  return {
    data,
    writes,
    async getMany(keys) {
      const out = {};
      for (const k of keys) {
        if (typeof data[k] === 'string') out[k] = data[k];
      }
      return out;
    },
    async setMany(entries) {
      writes.push(entries);
      for (const [k, v] of Object.entries(entries)) {
        data[k] = String(v);
      }
    }
  };
}

test('pushes offline edits from IndexedDB without an open app window and updates base & lastSyncAt', async () => {
  const store = makeStore({
    hostelLedgerCloud_v1: JSON.stringify({
      url: 'https://mock.supabase.co',
      anonKey: 'anon',
      email: 'mess@example.com',
      accessToken: 'tok-valid',
      refreshToken: 'ref-1',
      tokenExpiresAt: Date.now() + 3600_000,
      lastPull: '2026-12-01T00:00:00.000Z',
      lastSyncAt: 1000,
      firstSyncDone: true,
      deviceName: 'Rahim'
    }),
    hostelLedgerCloud_base_v2: JSON.stringify({
      members: { m1: 'Rahim' },
      entries: {},
      ver: {}
    }),
    hostelLedgerState_v1: JSON.stringify({
      currentPeriod: '2026-12-01',
      members: [{ id: 'm1', name: 'Rahim' }],
      periods: {
        '2026-12-01': {
          entries: {
            '2026-12-14': { meals: { m1: 2 }, deposits: {}, extra: 300, expense: 150, withdrawals: [] }
          }
        }
      }
    })
  });

  const requests = [];
  const fetchFn = async (url, opts) => {
    requests.push({ url, method: (opts && opts.method) || 'GET', body: opts && opts.body ? JSON.parse(opts.body) : null });
    if (url.includes('/rest/v1/members') || url.includes('/rest/v1/entries')) {
      return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.includes('/rest/v1/rpc/save_days')) {
      return new Response(JSON.stringify([{ ok: true, version: 5 }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.includes('/functions/v1/push-notifications')) {
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    throw new Error('Unexpected fetch: ' + url);
  };

  const res = await bgSync.sync({ store, fetchFn, withLock: (_, fn) => fn() });
  assert.equal(res.ok, true);
  assert.equal(res.pushedDays, 1);
  assert.equal(res.pushedMembers, 0);

  const savedBase = JSON.parse(store.data.hostelLedgerCloud_base_v2);
  assert.equal(savedBase.ver['2026-12-01::2026-12-14'], 5);
  assert.ok(savedBase.entries['2026-12-01::2026-12-14']);

  const savedCfg = JSON.parse(store.data.hostelLedgerCloud_v1);
  assert.ok(savedCfg.lastSyncAt > 1000);

  const notifyReq = requests.find((r) => r.url.includes('/functions/v1/push-notifications'));
  assert.ok(notifyReq);
  assert.equal(notifyReq.body.action, 'notify-sync');
  assert.equal(notifyReq.body.actor, 'Rahim');
});

test('merges non-clashing remote edits with local offline edits in background and records history', async () => {
  const baseEntry = { meals: { m1: 1 }, deposits: {}, extra: 0, expense: 0, withdrawals: [] };
  const localEntry = { meals: { m1: 2 }, deposits: {}, extra: 0, expense: 0, withdrawals: [] };
  const remoteEntry = { meals: { m1: 1 }, deposits: {}, extra: 500, expense: 0, withdrawals: [] };

  const store = makeStore({
    hostelLedgerCloud_v1: JSON.stringify({
      url: 'https://mock.supabase.co',
      anonKey: 'anon',
      accessToken: 'tok-valid',
      refreshToken: 'ref-1',
      tokenExpiresAt: Date.now() + 3600_000,
      lastPull: '2026-12-01T00:00:00.000Z',
      lastSyncAt: 1000,
      firstSyncDone: true,
      deviceName: 'Rahim'
    }),
    hostelLedgerCloud_base_v2: JSON.stringify({
      members: { m1: 'Rahim' },
      entries: { '2026-12-01::2026-12-14': bgSync.sj(baseEntry) },
      ver: { '2026-12-01::2026-12-14': 1 }
    }),
    hostelLedgerState_v1: JSON.stringify({
      currentPeriod: '2026-12-01',
      members: [{ id: 'm1', name: 'Rahim' }],
      periods: { '2026-12-01': { entries: { '2026-12-14': localEntry } } }
    })
  });

  const fetchFn = async (url, opts) => {
    if (url.includes('/rest/v1/members')) {
      return new Response('[]', { status: 200 });
    }
    if (url.includes('/rest/v1/entries')) {
      return new Response(JSON.stringify([{
        period: '2026-12-01',
        date: '2026-12-14',
        data: remoteEntry,
        deleted: false,
        version: 2,
        updated_at: '2026-12-14T10:00:00.000Z',
        updated_by: 'Karim'
      }]), { status: 200 });
    }
    if (url.includes('/rest/v1/rpc/save_days')) {
      const body = JSON.parse(opts.body);
      assert.equal(body.p_rows[0].data.meals.m1, 2);
      assert.equal(body.p_rows[0].data.extra, 500);
      assert.equal(body.p_rows[0].base_version, 2);
      return new Response(JSON.stringify([{ ok: true, version: 3 }]), { status: 200 });
    }
    if (url.includes('/functions/v1/push-notifications')) {
      return new Response('{}', { status: 200 });
    }
    throw new Error('Unexpected fetch: ' + url);
  };

  const res = await bgSync.sync({ store, fetchFn, withLock: (_, fn) => fn() });
  assert.equal(res.ok, true);
  assert.equal(res.remoteChanged, true);
  assert.equal(res.pushedDays, 1);

  const savedState = JSON.parse(store.data.hostelLedgerState_v1);
  assert.equal(savedState.periods['2026-12-01'].entries['2026-12-14'].meals.m1, 2);
  assert.equal(savedState.periods['2026-12-01'].entries['2026-12-14'].extra, 500);

  const history = JSON.parse(store.data.hostelLedgerHistory_v1);
  assert.equal(history.length, 1);
  assert.equal(history[0].actor, 'Karim');
});

test('re-throws transient network error so Background Sync schedules a retry, but stops cleanly on AUTH error', async () => {
  const baseStore = () => makeStore({
    hostelLedgerCloud_v1: JSON.stringify({
      url: 'https://mock.supabase.co',
      anonKey: 'anon',
      accessToken: '',
      refreshToken: 'ref-1',
      tokenExpiresAt: 0,
      lastPull: '2026-12-01T00:00:00.000Z',
      lastSyncAt: 1000,
      firstSyncDone: true,
      deviceName: 'Rahim'
    }),
    hostelLedgerCloud_base_v2: JSON.stringify({ members: {}, entries: {}, ver: {} }),
    hostelLedgerState_v1: JSON.stringify({ currentPeriod: '2026-12-01', members: [{ id: 'm1', name: 'Rahim' }], periods: {} })
  });

  await assert.rejects(
    bgSync.sync({
      store: baseStore(),
      fetchFn: async () => { throw new TypeError('Failed to fetch'); },
      withLock: (_, fn) => fn()
    }),
    (err) => err && err.code === 'NET'
  );

  const authRes = await bgSync.sync({
    store: baseStore(),
    fetchFn: async () => new Response('{"error":"invalid_grant"}', { status: 401 }),
    withLock: (_, fn) => fn()
  });
  assert.equal(authRes.ok, false);
  assert.equal(authRes.code, 'AUTH');
});

test('does not revert Demo User back to legacy remote User and upgrades remote to Demo User', async () => {
  const store = makeStore({
    hostelLedgerCloud_v1: JSON.stringify({
      url: 'https://mock.supabase.co',
      anonKey: 'anon',
      accessToken: 'tok-valid',
      refreshToken: 'ref-1',
      tokenExpiresAt: Date.now() + 3600_000,
      lastPull: '2026-12-01T00:00:00.000Z',
      lastSyncAt: 1000,
      firstSyncDone: true,
      deviceName: 'Rahim'
    }),
    hostelLedgerCloud_base_v2: JSON.stringify({
      members: { member_user: 'User' },
      entries: {},
      ver: {}
    }),
    hostelLedgerState_v1: JSON.stringify({
      currentPeriod: '2026-12-01',
      members: [{ id: 'member_user', name: 'Demo User' }],
      periods: {}
    })
  });

  let pushedMember = null;
  const fetchFn = async (url, opts) => {
    if (url.includes('/rest/v1/members') && (!opts || !opts.method || opts.method === 'GET')) {
      return new Response(JSON.stringify([{
        id: 'member_user',
        name: 'User',
        deleted: false,
        updated_at: '2026-12-14T10:00:00.000Z',
        updated_by: 'OtherPhone'
      }]), { status: 200 });
    }
    if (url.includes('/rest/v1/entries')) {
      return new Response('[]', { status: 200 });
    }
    if (url.includes('/rest/v1/members?on_conflict=id') && opts && opts.method === 'POST') {
      pushedMember = JSON.parse(opts.body);
      return new Response('[]', { status: 200 });
    }
    if (url.includes('/functions/v1/push-notifications')) {
      return new Response('{}', { status: 200 });
    }
    throw new Error('Unexpected fetch: ' + url);
  };

  const res = await bgSync.sync({ store, fetchFn, withLock: (_, fn) => fn() });
  assert.equal(res.ok, true);
  assert.equal(res.pushedMembers, 1);
  assert.ok(pushedMember && pushedMember[0].name === 'Demo User');
  const savedState = JSON.parse(store.data.hostelLedgerState_v1);
  assert.equal(savedState.members[0].name, 'Demo User');
});

