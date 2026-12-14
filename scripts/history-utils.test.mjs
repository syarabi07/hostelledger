import test from 'node:test';
import assert from 'node:assert/strict';
import '../hostel-ledger-pwa/history-utils.js';

const { collectPeopleOptions, matchesHistoryPerson, filterHistoryItems } = globalThis.HLHistoryUtils;

test('collectPeopleOptions combines current members and unique history actors without Notification', () => {
  const members = [
    { id: 'm1', name: 'Rahim' },
    { id: 'm2', name: 'Karim' }
  ];
  const history = [
    { actor: 'You', title: 'Added 1 Dec' },
    { actor: 'rahim', title: 'Synced update' },
    { actor: 'Notification', title: 'Reminder' },
    { actor: 'Hostel mate', title: 'Updated' }
  ];
  const opts = collectPeopleOptions(history, members);
  assert.deepEqual(opts.map((o) => o.label), ['Rahim', 'Karim', 'Hostel mate', 'You']);
});

test('matchesHistoryPerson matches actor or whole-name mention in title/details without partial-word false positives', () => {
  const itemAliMeals = {
    actor: 'You',
    category: 'entry',
    title: 'Updated 14 Dec',
    details: ['Meals: Added 2 meals for Ali, Added 1 meal for Alim']
  };
  const itemAlimOnly = {
    actor: 'Salim',
    category: 'entry',
    title: 'Updated 15 Dec',
    details: ['Meals: Added 1 meal for Alim']
  };
  const itemWithdrawal = {
    actor: 'You',
    category: 'entry',
    title: 'Updated 16 Dec',
    details: ['Withdrawals: Added ৳500 withdrawal (Rahim)']
  };

  assert.equal(matchesHistoryPerson(itemAliMeals, 'Ali'), true);
  assert.equal(matchesHistoryPerson(itemAlimOnly, 'Ali'), false);
  assert.equal(matchesHistoryPerson(itemAlimOnly, 'Salim'), true);
  assert.equal(matchesHistoryPerson(itemWithdrawal, 'Rahim'), true);
  assert.equal(matchesHistoryPerson({ actor: 'Rahim', title: 'You can sync anytime', details: [] }, 'You'), false);
  assert.equal(matchesHistoryPerson(itemAliMeals, 'You'), true);
});

test('filterHistoryItems combines category and person filters accurately', () => {
  const history = [
    { id: '1', actor: 'Rahim', category: 'entry', title: 'Added 14 Dec', details: ['Meals: Added 2 meals for Karim'], source: 'local' },
    { id: '2', actor: 'You', category: 'member', title: 'Added member Karim', details: ['Total members: 2'], source: 'local' },
    { id: '3', actor: 'Karim', category: 'sync', title: 'Cloud update', details: ['Synced 14 Dec'], source: 'cloud' }
  ];

  assert.deepEqual(filterHistoryItems(history, 'all', 'Karim').map((x) => x.id), ['1', '2', '3']);
  assert.deepEqual(filterHistoryItems(history, 'entry', 'Karim').map((x) => x.id), ['1']);
  assert.deepEqual(filterHistoryItems(history, 'member', 'Rahim').map((x) => x.id), []);
  assert.deepEqual(filterHistoryItems(history, 'sync', 'Karim').map((x) => x.id), ['3']);
});
