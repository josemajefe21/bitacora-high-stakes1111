import { INITIAL_CATEGORIES, DEFAULT_AGING } from '../tickets/constants.js';
import { WORKSPACE_ID_CANNAVITAL, MEMBER_ACCESS, MEMBER_STATUS } from './constants.js';
import { trackWrite } from '../core/session.js';

export async function ensureWorkspace(db, firebaseNs, {
  workspaceId = WORKSPACE_ID_CANNAVITAL,
  name = 'CannaVital',
  actor
} = {}) {
  if (!db || !actor?.uid) throw new Error('Workspace requiere usuario autenticado');
  const ref = db.collection('workspaces').doc(workspaceId);
  const snap = await ref.get();
  if (snap.exists) return { id: workspaceId, ...snap.data(), created: false };

  const batch = db.batch();
  batch.set(ref, {
    id: workspaceId,
    name,
    createdAt: firebaseNs.firestore.FieldValue.serverTimestamp(),
    createdBy: actor.uid,
    codePrefix: 'CV'
  });

  const memberRef = ref.collection('members').doc(actor.uid);
  batch.set(memberRef, {
    uid: actor.uid,
    displayName: actor.displayName || actor.email?.split('@')[0] || actor.uid,
    email: (actor.email || '').toLowerCase(),
    access: MEMBER_ACCESS.ADMIN,
    status: MEMBER_STATUS.ACTIVE,
    areas: [],
    joinedAt: firebaseNs.firestore.FieldValue.serverTimestamp()
  });

  batch.set(ref.collection('settings').doc('counters'), {
    ticketSeq: 0,
    updatedAt: firebaseNs.firestore.FieldValue.serverTimestamp()
  });

  batch.set(ref.collection('settings').doc('aging'), {
    ...DEFAULT_AGING,
    updatedAt: firebaseNs.firestore.FieldValue.serverTimestamp()
  });

  batch.set(ref.collection('settings').doc('general'), {
    timezone: 'America/Argentina/Buenos_Aires',
    updatedAt: firebaseNs.firestore.FieldValue.serverTimestamp()
  });

  for (const cat of INITIAL_CATEGORIES) {
    batch.set(ref.collection('categories').doc(cat.id), {
      ...cat,
      active: true,
      createdAt: firebaseNs.firestore.FieldValue.serverTimestamp()
    });
  }

  await trackWrite(batch.commit());
  return { id: workspaceId, name, created: true };
}

export async function addMember(db, firebaseNs, workspaceId, member, actor) {
  const ref = db.collection('workspaces').doc(workspaceId).collection('members').doc(member.uid);
  await trackWrite(ref.set({
    uid: member.uid,
    displayName: member.displayName || member.email?.split('@')[0] || member.uid,
    email: (member.email || '').toLowerCase(),
    access: member.access || MEMBER_ACCESS.MEMBER,
    status: MEMBER_STATUS.ACTIVE,
    areas: member.areas || [],
    joinedAt: firebaseNs.firestore.FieldValue.serverTimestamp(),
    addedBy: actor.uid
  }, { merge: true }));
}

export async function listMembers(db, workspaceId) {
  const snap = await db.collection('workspaces').doc(workspaceId).collection('members').get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function getMembership(db, workspaceId, uid) {
  const snap = await db.collection('workspaces').doc(workspaceId).collection('members').doc(uid).get();
  return snap.exists ? { id: snap.id, ...snap.data() } : null;
}
