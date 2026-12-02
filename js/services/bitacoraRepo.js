import { entryId } from '../core/ids.js';
import { trackWrite } from '../core/session.js';

/**
 * Personal bitácoras keep the legacy single-document shape.
 * Workspace bitácoras use metadata doc + entries subcollection.
 */

export function isWorkspaceBitacora(bitacora) {
  return bitacora?.source === 'workspace' || !!bitacora?.workspaceId;
}

export async function savePersonalBitacora(db, uid, bitacora, firebaseNs) {
  const ref = db.collection('users').doc(uid).collection('bitacoras').doc(bitacora.id);
  await trackWrite(ref.set({
    ...bitacora,
    updatedAt: firebaseNs.firestore.FieldValue.serverTimestamp()
  }));
}

export async function saveWorkspaceEntry(db, firebaseNs, workspaceId, bitacoraId, entry) {
  const id = entry.id || entryId();
  const ref = db.collection('workspaces').doc(workspaceId)
    .collection('bitacoras').doc(bitacoraId)
    .collection('entries').doc(id);
  await trackWrite(ref.set({
    ...entry,
    id,
    updatedAt: firebaseNs.firestore.FieldValue.serverTimestamp()
  }, { merge: true }));
  return id;
}

export async function listWorkspaceEntries(db, workspaceId, bitacoraId, { stage } = {}) {
  let q = db.collection('workspaces').doc(workspaceId)
    .collection('bitacoras').doc(bitacoraId)
    .collection('entries');
  if (stage) q = q.where('stage', '==', stage);
  const snap = await q.get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/**
 * Normalize personal save: ensure each entry has an id; preserve createdAt on edit.
 */
export function ensureEntryIds(bitacora) {
  const next = { ...bitacora, entries: { ...(bitacora.entries || {}) } };
  for (const stage of ['vege', 'flora', 'general']) {
    const arr = Array.isArray(next.entries[stage]) ? next.entries[stage] : [];
    next.entries[stage] = arr.map((e) => (e.id ? e : { ...e, id: entryId() }));
  }
  return next;
}

export function upsertEntryInStage(entries, entry, { mode = 'ask' } = {}) {
  const list = Array.isArray(entries) ? [...entries] : [];
  const sameDate = list.filter((e) => e.date === entry.date);
  if (!sameDate.length) {
    list.push(entry);
    return { entries: list, action: 'created' };
  }
  if (mode === 'replace') {
    const targetId = entry.id || sameDate[0].id;
    const without = list.filter((e) => e.date !== entry.date || (targetId && e.id && e.id !== targetId));
    // Keep other same-day entries if replacing a specific id; if no id, replace all same date with one.
    if (entry.id) {
      const kept = list.filter((e) => e.id !== entry.id && e.date === entry.date);
      return {
        entries: [...list.filter((e) => e.date !== entry.date), ...kept, { ...sameDate.find((e) => e.id === entry.id), ...entry, createdAt: sameDate.find((e) => e.id === entry.id)?.createdAt || entry.createdAt }],
        action: 'replaced'
      };
    }
    const preservedCreated = sameDate[0].createdAt || entry.createdAt;
    return {
      entries: [...list.filter((e) => e.date !== entry.date), { ...entry, createdAt: preservedCreated }],
      action: 'replaced'
    };
  }
  if (mode === 'add') {
    list.push(entry);
    return { entries: list, action: 'added' };
  }
  return { entries: list, action: 'needs_choice', existingCount: sameDate.length };
}

export function countRegisteredDays(entries) {
  return new Set((entries || []).map((e) => e.date).filter(Boolean)).size;
}

export function countRecords(entries) {
  return (entries || []).length;
}
