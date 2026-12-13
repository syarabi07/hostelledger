/* Hostel Ledger - Web Push subscription & notification preference manager. */
(function () {
  'use strict';
  const PREFS_KEY = 'hostelLedgerPushPrefs_v1';
  const defaultPrefs = () => ({ notifyMealReminder: true, notifySyncUpdates: true });

  function readPrefs() {
    try {
      const raw = window.HLStorage ? window.HLStorage.getItem(PREFS_KEY) : localStorage.getItem(PREFS_KEY);
      return raw ? Object.assign(defaultPrefs(), JSON.parse(raw)) : defaultPrefs();
    } catch (e) {
      return defaultPrefs();
    }
  }
  function savePrefs(p) {
    try {
      const str = JSON.stringify(p);
      if (window.HLStorage) window.HLStorage.setItem(PREFS_KEY, str);
      else localStorage.setItem(PREFS_KEY, str);
    } catch (e) { /* ignore */ }
  }

  let prefs = readPrefs();
  if (window.HLStorage && window.HLStorage.ready) {
    window.HLStorage.ready().then(() => { prefs = readPrefs(); }).catch(() => {});
  }
  let cachedSub = null;
  let lastSyncedTz = '';

  const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent || '');
  const isSupported = () =>
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window &&
    /^https?:$/.test(location.protocol);

  function getTimezone() {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch (e) {
      return 'UTC';
    }
  }

  function urlBase64ToUint8Array(base64Url) {
    const padding = '='.repeat((4 - (base64Url.length % 4)) % 4);
    const base64 = (base64Url + padding).replace(/-/g, '+').replace(/_/g, '/');
    const raw = atob(base64);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  function encodeKey(buf) {
    if (!buf) return '';
    const bytes = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function serializeSubscription(sub) {
    if (!sub) return null;
    const json = typeof sub.toJSON === 'function' ? sub.toJSON() : null;
    const endpoint = sub.endpoint || (json && json.endpoint) || '';
    const p256dh = (json && json.keys && json.keys.p256dh) || encodeKey(sub.getKey && sub.getKey('p256dh'));
    const auth = (json && json.keys && json.keys.auth) || encodeKey(sub.getKey && sub.getKey('auth'));
    if (!endpoint || !p256dh || !auth) return null;
    return { endpoint, p256dh, auth };
  }

  async function getActiveSubscription() {
    if (!isSupported()) return null;
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg || !reg.pushManager) return null;
      cachedSub = await reg.pushManager.getSubscription();
      return cachedSub;
    } catch (e) {
      return null;
    }
  }

  async function ensureServiceWorkerReady() {
    if (!('serviceWorker' in navigator)) throw new Error('Service worker is not supported in this browser.');
    let reg = await navigator.serviceWorker.getRegistration();
    if (!reg) {
      reg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
    }
    return await navigator.serviceWorker.ready;
  }

  async function upsertSubscriptionRow(sub) {
    if (!window.HLCloud || !window.HLCloud.isConnected()) return;
    const keys = serializeSubscription(sub);
    if (!keys) throw new Error('Browser push subscription keys are incomplete.');
    const cfg = window.HLCloud.getConfig();
    const tz = getTimezone();
    const rows = await window.HLCloud.rest('/rest/v1/push_subscriptions?on_conflict=endpoint', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify({
        endpoint: keys.endpoint,
        p256dh: keys.p256dh,
        auth: keys.auth,
        device_name: (cfg && cfg.deviceName) || '',
        timezone: tz,
        notify_meal_reminder: !!prefs.notifyMealReminder,
        notify_sync_updates: !!prefs.notifySyncUpdates
      })
    });
    lastSyncedTz = tz;
    if (Array.isArray(rows) && rows[0]) {
      prefs = {
        notifyMealReminder: rows[0].notify_meal_reminder !== false,
        notifySyncUpdates: rows[0].notify_sync_updates !== false
      };
      savePrefs(prefs);
    }
  }

  async function syncSubscriptionMeta() {
    if (!window.HLCloud || !window.HLCloud.isConnected()) return;
    const sub = await getActiveSubscription();
    if (!sub) return;
    const keys = serializeSubscription(sub);
    if (!keys) return;
    const cfg = window.HLCloud.getConfig();
    const deviceName = (cfg && cfg.deviceName ? String(cfg.deviceName).trim() : '');
    const tz = getTimezone();
    try {
      const existing = await window.HLCloud.rest(
        '/rest/v1/push_subscriptions?endpoint=eq.' + encodeURIComponent(keys.endpoint) + '&select=endpoint,device_name,timezone,notify_meal_reminder,notify_sync_updates'
      );
      if (!Array.isArray(existing) || existing.length === 0) {
        await upsertSubscriptionRow(sub);
        return;
      }
      const row = existing[0];
      prefs = {
        notifyMealReminder: row.notify_meal_reminder !== false,
        notifySyncUpdates: row.notify_sync_updates !== false
      };
      savePrefs(prefs);
      const patch = {};
      if (row.timezone !== tz && lastSyncedTz !== tz) patch.timezone = tz;
      if ((row.device_name || '') !== deviceName) patch.device_name = deviceName;
      if (Object.keys(patch).length) {
        await window.HLCloud.rest('/rest/v1/push_subscriptions?endpoint=eq.' + encodeURIComponent(keys.endpoint), {
          method: 'PATCH',
          body: JSON.stringify(patch)
        });
        if (patch.timezone) lastSyncedTz = tz;
      }
    } catch (e) {
      /* ignore silent sync errors */
    }
  }

  async function enable() {
    if (!window.HLCloud || !window.HLCloud.isConnected()) {
      throw new Error('Connect Cloud sync in Settings first.');
    }
    if (!isSupported()) {
      if (isIOS() && !isStandalone()) {
        throw new Error('On iPhone/iPad, tap Share → Add to Home Screen first, then enable notifications inside the installed app.');
      }
      throw new Error('Web Push notifications are not supported in this browser.');
    }
    const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    if (perm !== 'granted') {
      throw new Error(perm === 'denied' ? 'Notification permission is blocked in your browser settings.' : 'Notification permission was not granted.');
    }

    const reg = await ensureServiceWorkerReady();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const vapid = await window.HLCloud.callFunction('push-notifications?action=vapid-key', { method: 'GET' });
      if (!vapid || !vapid.publicKey) {
        throw new Error('Edge Function did not return a VAPID public key.');
      }
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapid.publicKey)
      });
    }
    cachedSub = sub;
    await upsertSubscriptionRow(sub);
    return await getStatus();
  }

  async function disable() {
    const sub = await getActiveSubscription();
    if (sub) {
      const endpoint = sub.endpoint;
      if (window.HLCloud && window.HLCloud.isConnected() && endpoint) {
        try {
          await window.HLCloud.rest('/rest/v1/push_subscriptions?endpoint=eq.' + encodeURIComponent(endpoint), {
            method: 'DELETE'
          });
        } catch (e) { /* continue local unsubscribe */ }
      }
      try { await sub.unsubscribe(); } catch (e) { /* ignore */ }
    }
    cachedSub = null;
    return await getStatus();
  }

  async function setPreference(key, value) {
    const nextPrefs = Object.assign({}, prefs);
    if (key === 'notifyMealReminder') nextPrefs.notifyMealReminder = !!value;
    if (key === 'notifySyncUpdates') nextPrefs.notifySyncUpdates = !!value;

    const sub = await getActiveSubscription();
    if (sub && window.HLCloud && window.HLCloud.isConnected()) {
      await window.HLCloud.rest('/rest/v1/push_subscriptions?endpoint=eq.' + encodeURIComponent(sub.endpoint), {
        method: 'PATCH',
        body: JSON.stringify({
          notify_meal_reminder: !!nextPrefs.notifyMealReminder,
          notify_sync_updates: !!nextPrefs.notifySyncUpdates,
          timezone: getTimezone()
        })
      });
    }
    prefs = nextPrefs;
    savePrefs(prefs);
    return await getStatus();
  }

  async function sendTest() {
    if (!window.HLCloud || !window.HLCloud.isConnected()) {
      throw new Error('Connect Cloud sync first.');
    }
    const sub = await getActiveSubscription();
    if (!sub) {
      throw new Error('Enable notifications on this device first.');
    }
    return await window.HLCloud.callFunction('push-notifications', {
      method: 'POST',
      body: JSON.stringify({ action: 'test', endpoint: sub.endpoint })
    });
  }

  async function notifySync(summary, meta) {
    if (!window.HLCloud || !window.HLCloud.isConnected()) return;
    try {
      const sub = cachedSub || await getActiveSubscription();
      const cfg = window.HLCloud.getConfig();
      const actor = (cfg && cfg.deviceName && cfg.deviceName.trim()) || 'Hostel mate';
      const rawSummary = String(summary || 'Updated meals or ledger entries.').trim();
      const hasActorPrefix = /^(done by|updated by)\b/i.test(rawSummary);
      const formattedSummary = hasActorPrefix ? rawSummary : ('Done by ' + actor + ': ' + rawSummary);
      const info = meta && typeof meta === 'object' ? meta : {};
      await window.HLCloud.callFunction('push-notifications', {
        method: 'POST',
        body: JSON.stringify({
          action: 'notify-sync',
          senderEndpoint: sub ? sub.endpoint : '',
          deviceName: actor,
          actor,
          summary: formattedSummary,
          details: Array.isArray(info.details) ? info.details.slice(0, 6) : [],
          date: info.date || '',
          category: info.category || 'sync'
        })
      });
    } catch (e) {
      /* never fail sync if push broadcast fails */
    }
  }

  async function getStatus() {
    const supported = isSupported();
    const iosNeedsInstall = isIOS() && !isStandalone();
    const permission = typeof Notification !== 'undefined' ? Notification.permission : 'default';
    const sub = supported ? await getActiveSubscription() : null;
    return {
      supported,
      iosNeedsInstall,
      permission,
      subscribed: !!sub,
      endpoint: sub ? sub.endpoint : '',
      timezone: getTimezone(),
      prefs: Object.assign({}, prefs)
    };
  }

  window.HLPush = {
    getStatus,
    enable,
    disable,
    setPreference,
    sendTest,
    notifySync,
    syncSubscriptionMeta
  };
})();
