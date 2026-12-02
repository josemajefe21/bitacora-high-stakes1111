import { trackWrite, trackListener } from '../core/session.js';
import { entryId } from '../core/ids.js';
import { migrateBitacoraToWorkspace } from '../migrations/personalToWorkspace.js';

/**
 * Institutional bitácoras live ONLY under workspaces/{wid}/bitacoras/{id}.
 * There is a single shared source of truth — not per-user copies.
 *
 * Incorporating a personal bitácora:
 * - Default mode = COPY (institutional clone) keeping personal original intact.
 * - TRANSFER mode requires explicit owner authorization and marks personal as transferred.
 */

export async function createInstitutionalBitacora(db, firebaseNs, workspaceId, meta, actor) {
  const id = meta.id || `wsb_${Date.now().toString(36)}`;
  await trackWrite(
    db.collection('workspaces').doc(workspaceId).collection('bitacoras').doc(id).set({
      id,
      name: meta.name,
      color: meta.color || '#2E7D4F',
      source: 'workspace',
      workspaceId,
      createdByUid: actor.uid,
      createdAt: firebaseNs.firestore.FieldValue.serverTimestamp(),
      floraStart: meta.floraStart || null,
      meta: meta.meta || {}
    }, { merge: true })
  );
  return id;
}

export async function incorporatePersonalBitacora(db, firebaseNs, {
  workspaceId,
  personalBitacora,
  actor,
  mode = 'copy', // 'copy' | 'transfer'
  dryRun = false
} = {}) {
  if (mode === 'transfer' && personalBitacora.userId && personalBitacora.userId !== actor.uid) {
    throw new Error('Solo el propietario puede transferir la propiedad institucional.');
  }

  const result = await migrateBitacoraToWorkspace(db, firebaseNs, {
    workspaceId,
    personalBitacora,
    actor,
    dryRun
  });

  if (!dryRun && mode === 'transfer') {
    await trackWrite(
      db.collection('users').doc(actor.uid).collection('bitacoras').doc(personalBitacora.id).set({
        institutionalTransfer: {
          workspaceId,
          transferredAt: new Date().toISOString(),
          runId: result.runId
        },
        archivedPersonal: true
      }, { merge: true })
    );
  }

  return { ...result, mode };
}

export async function saveInstitutionalEntry(db, firebaseNs, workspaceId, bitacoraId, entry, actor) {
  const id = entry.id || entryId();
  const ref = db.collection('workspaces').doc(workspaceId)
    .collection('bitacoras').doc(bitacoraId)
    .collection('entries').doc(id);

  const existing = await ref.get();
  const createdAt = existing.exists
    ? (existing.data().createdAt || entry.createdAt || null)
    : (entry.createdAt || firebaseNs.firestore.FieldValue.serverTimestamp());
  const createdByUid = existing.exists
    ? (existing.data().createdByUid || null)
    : (entry.createdByUid || actor.uid);

  await trackWrite(ref.set({
    ...entry,
    id,
    createdAt,
    createdByUid,
    executedByUid: entry.executedByUid || actor.uid,
    lastModifiedByUid: actor.uid,
    updatedAt: firebaseNs.firestore.FieldValue.serverTimestamp()
  }, { merge: true }));

  return id;
}

export function listenInstitutionalEntries(db, workspaceId, bitacoraId, onChange) {
  const unsub = db.collection('workspaces').doc(workspaceId)
    .collection('bitacoras').doc(bitacoraId)
    .collection('entries')
    .onSnapshot((snap) => {
      onChange(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    }, (err) => console.error('entries listener', err));
  return trackListener(unsub);
}

export async function listInstitutionalBitacoras(db, workspaceId) {
  const snap = await db.collection('workspaces').doc(workspaceId).collection('bitacoras').get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data(), source: 'workspace', workspaceId }));
}
