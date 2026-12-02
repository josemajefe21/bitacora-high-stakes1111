import { trackWrite } from '../core/session.js';

const USERNAME_RE = /^[a-z0-9_]{3,24}$/;

export function normalizeUsername(raw) {
  if (!raw) return '';
  return String(raw).trim().replace(/^@+/, '').toLowerCase();
}

export function formatUsername(normalized) {
  if (!normalized) return '';
  return `@${normalizeUsername(normalized)}`;
}

export function validateUsername(raw) {
  const n = normalizeUsername(raw);
  if (!USERNAME_RE.test(n)) {
    return { ok: false, error: 'Usá 3–24 caracteres: letras minúsculas, números o _.' };
  }
  return { ok: true, normalized: n };
}

/**
 * Atomic claim of a unique username.
 * Document id = normalized username; stores uid only (no email).
 */
export async function claimUsername(db, firebaseNs, uid, rawUsername) {
  const check = validateUsername(rawUsername);
  if (!check.ok) throw new Error(check.error);
  const { normalized } = check;
  const unameRef = db.collection('usernames').doc(normalized);
  const userRef = db.collection('users').doc(uid);

  await trackWrite(db.runTransaction(async (tx) => {
    const existing = await tx.get(unameRef);
    if (existing.exists && existing.data().uid !== uid) {
      throw new Error('Ese nombre de usuario ya está en uso.');
    }
    const userSnap = await tx.get(userRef);
    const profile = userSnap.exists ? userSnap.data() : {};
    const prev = profile.usernameNormalized || null;
    if (prev && prev !== normalized) {
      const oldRef = db.collection('usernames').doc(prev);
      const oldSnap = await tx.get(oldRef);
      if (oldSnap.exists && oldSnap.data().uid === uid) {
        tx.delete(oldRef);
      }
    }
    tx.set(unameRef, {
      uid,
      username: normalized,
      displayName: profile.displayName || profile.name || formatUsername(normalized),
      color: profile.color || null,
      avatarUrl: profile.avatarUrl || null,
      createdAt: firebaseNs.firestore.FieldValue.serverTimestamp()
    });
    tx.set(userRef, {
      username: formatUsername(normalized),
      usernameNormalized: normalized,
      updatedAt: firebaseNs.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
  }));

  return formatUsername(normalized);
}

/** Public lookup — reads only usernames/ (no email). */
export async function lookupUsername(db, rawUsername) {
  const n = normalizeUsername(rawUsername);
  if (!n) return null;
  const snap = await db.collection('usernames').doc(n).get();
  if (!snap.exists) return null;
  const d = snap.data();
  return {
    uid: d.uid,
    username: formatUsername(n),
    displayName: d.displayName || formatUsername(n),
    color: d.color || null,
    avatarUrl: d.avatarUrl || null
  };
}

export async function updateProfile(db, firebaseNs, uid, patch) {
  const allowed = {};
  if (patch.displayName != null) allowed.displayName = String(patch.displayName).trim().slice(0, 80);
  if (patch.color != null) allowed.color = String(patch.color);
  if (patch.avatarUrl != null) allowed.avatarUrl = String(patch.avatarUrl).slice(0, 500);
  allowed.updatedAt = firebaseNs.firestore.FieldValue.serverTimestamp();
  await trackWrite(db.collection('users').doc(uid).set(allowed, { merge: true }));

  const userSnap = await db.collection('users').doc(uid).get();
  const n = userSnap.exists ? userSnap.data().usernameNormalized : null;
  if (n) {
    await trackWrite(db.collection('usernames').doc(n).set({
      displayName: allowed.displayName || userSnap.data().displayName || null,
      color: allowed.color || userSnap.data().color || null,
      avatarUrl: allowed.avatarUrl || userSnap.data().avatarUrl || null
    }, { merge: true }));
  }
}

export const MEMBER_COLORS = [
  '#2E7D4F', '#0ea5e9', '#D97706', '#7C3AED', '#DB2777', '#0891B2', '#65A30D', '#C2410C'
];

export const COLLECTIVE_COLOR = '#103B2A';
