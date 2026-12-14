/* Hostel Ledger - Pure History filtering & people-extraction helpers (browser & unit tests). */
(function (root) {
  'use strict';

  const GENERIC_ACTORS = new Set(['you', 'hostel mate', 'notification']);

  function escapeRegExp(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function containsWholeName(text, name) {
    if (!text || !name) return false;
    const escaped = escapeRegExp(name);
    try {
      const re = new RegExp(`(^|[^\\p{L}\\p{N}_])${escaped}($|[^\\p{L}\\p{N}_])`, 'iu');
      return re.test(String(text));
    } catch (e) {
      const re = new RegExp(`(^|[^A-Za-z0-9_])${escaped}($|[^A-Za-z0-9_])`, 'i');
      return re.test(String(text));
    }
  }

  function collectPeopleOptions(historyLog, members) {
    const byKey = new Map();
    const addName = (raw) => {
      const label = String(raw || '').trim();
      if (!label) return;
      const key = label.toLowerCase();
      if (!byKey.has(key)) byKey.set(key, label);
    };

    const memberOptions = [];
    (members || []).forEach((m) => {
      const label = String((m && m.name) || '').trim();
      if (!label) return;
      const key = label.toLowerCase();
      if (!byKey.has(key)) {
        byKey.set(key, label);
        memberOptions.push({ value: label, label });
      }
    });

    const extraActors = [];
    (historyLog || []).forEach((item) => {
      const label = String((item && item.actor) || '').trim();
      if (!label) return;
      const key = label.toLowerCase();
      if (key === 'notification') return;
      if (!byKey.has(key)) {
        byKey.set(key, label);
        extraActors.push({ value: label, label });
      }
    });

    extraActors.sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
    return memberOptions.concat(extraActors);
  }

  function matchesHistoryPerson(item, personFilter) {
    const needleRaw = String(personFilter || '').trim();
    if (!needleRaw || needleRaw === 'all') return true;
    if (!item || typeof item !== 'object') return false;

    const needle = needleRaw.toLowerCase();
    const actor = String(item.actor || '').trim();
    if (actor.toLowerCase() === needle) return true;

    if (GENERIC_ACTORS.has(needle)) return false;

    if (containsWholeName(item.title, needleRaw)) return true;
    if (Array.isArray(item.details)) {
      for (let i = 0; i < item.details.length; i++) {
        if (containsWholeName(item.details[i], needleRaw)) return true;
      }
    }
    return false;
  }

  function matchesHistoryCategory(item, categoryFilter) {
    const cat = String(categoryFilter || 'all');
    if (cat === 'all') return true;
    if (!item || typeof item !== 'object') return false;
    if (cat === 'sync') {
      return item.category === 'sync' || item.category === 'reminder' || item.category === 'backup' || item.source === 'push';
    }
    return item.category === cat;
  }

  function filterHistoryItems(historyLog, categoryFilter, personFilter) {
    return (historyLog || []).filter(
      (item) => matchesHistoryCategory(item, categoryFilter) && matchesHistoryPerson(item, personFilter)
    );
  }

  root.HLHistoryUtils = {
    collectPeopleOptions,
    matchesHistoryPerson,
    matchesHistoryCategory,
    filterHistoryItems
  };
})(typeof window !== 'undefined' ? window : globalThis);
