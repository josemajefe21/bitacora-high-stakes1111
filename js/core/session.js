/**
 * Session hygiene: listeners, pending writes, scoped localStorage, Firestore cache.
 */

const listenerUnsubs = new Set();
const pendingWrites = new Set();

export function trackListener(unsub) {
  if (typeof unsub === 'function') listenerUnsubs.add(unsub);
  return unsub;
}

export function releaseListeners() {
  for (const unsub of [...listenerUnsubs]) {
    try { unsub(); } catch (_) { /* ignore */ }
    listenerUnsubs.delete(unsub);
  }
}

export function trackWrite(promise) {
  if (!promise || typeof promise.then !== 'function') return promise;
  pendingWrites.add(promise);
  const done = () => pendingWrites.delete(promise);
  promise.then(done, done);
  return promise;
}

export async function awaitPendingWrites(timeoutMs = 8000) {
  const pending = [...pendingWrites];
  if (!pending.length) return;
  await Promise.race([
    Promise.allSettled(pending),
    new Promise((resolve) => setTimeout(resolve, timeoutMs))
  ]);
}

export function scopedKey(uid, key) {
  return uid ? `bhs:${uid}:${key}` : `bhs:anon:${key}`;
}

export function setScopedItem(uid, key, value) {
  localStorage.setItem(scopedKey(uid, key), typeof value === 'string' ? value : JSON.stringify(value));
}

export function getScopedItem(uid, key, fallback = null) {
  const raw = localStorage.getItem(scopedKey(uid, key));
  if (raw == null) return fallback;
  try { return JSON.parse(raw); } catch { return raw; }
}

export function removeScopedItem(uid, key) {
  localStorage.removeItem(scopedKey(uid, key));
}

/** Legacy keys that must not auto-upload across accounts. */
export const LEGACY_LOCAL_KEYS = [
  'bitacoras',
  'emergency_backup_on_exit'
];

export function quarantineLegacyLocalData(uid) {
  for (const key of LEGACY_LOCAL_KEYS) {
    const raw = localStorage.getItem(key);
    if (raw == null) continue;
    localStorage.setItem(`quarantine:${uid || 'unknown'}:${key}:${Date.now()}`, raw);
    localStorage.removeItem(key);
  }
  const autoKeys = Object.keys(localStorage).filter((k) => k.startsWith('auto_save_') || k.startsWith('edit_backup_'));
  for (const key of autoKeys) {
    localStorage.setItem(`quarantine:${uid || 'unknown'}:${key}`, localStorage.getItem(key));
    localStorage.removeItem(key);
  }
}

export async function clearFirestoreCache(db) {
  if (!db) return;
  try {
    if (typeof db.terminate === 'function') await db.terminate();
  } catch (_) { /* ignore */ }
  try {
    if (typeof firebase !== 'undefined' && firebase.firestore?.clearPersistence) {
      await firebase.firestore().clearPersistence();
    }
  } catch (_) { /* ignore — may fail if other tabs open */ }
}

export async function endSession({ db, uid } = {}) {
  releaseListeners();
  await awaitPendingWrites();
  if (uid) quarantineLegacyLocalData(uid);
  // Do not clearPersistence aggressively if it would break multi-tab; best-effort.
  try {
    if (db && typeof db.disableNetwork === 'function') await db.disableNetwork();
  } catch (_) { /* ignore */ }
}
