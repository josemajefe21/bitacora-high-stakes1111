import { randomId } from '../core/ids.js';
import { trackWrite } from '../core/session.js';
import { MEMBER_ACCESS, MEMBER_STATUS } from './constants.js';
import { lookupUsername } from '../identity/usernames.js';
import { createNotification } from '../notifications/service.js';

export async function inviteByUsername(db, firebaseNs, workspaceId, rawUsername, actor, {
  access = MEMBER_ACCESS.MEMBER
} = {}) {
  if (!actor?.uid) throw new Error('Se requiere administrador autenticado');
  const found = await lookupUsername(db, rawUsername);
  if (!found?.uid) throw new Error('No existe ese nombre de usuario.');
  if (found.uid === actor.uid) throw new Error('No podés invitarte a vos mismo.');

  const memberRef = db.collection('workspaces').doc(workspaceId).collection('members').doc(found.uid);
  const memberSnap = await memberRef.get();
  if (memberSnap.exists && memberSnap.data().status === 'active') {
    throw new Error('Esa persona ya es integrante activo.');
  }

  const invitationId = randomId('inv');
  const invRef = db.collection('workspaces').doc(workspaceId).collection('invitations').doc(invitationId);
  const batch = db.batch();
  batch.set(invRef, {
    id: invitationId,
    workspaceId,
    toUid: found.uid,
    toUsername: found.username,
    fromUid: actor.uid,
    access,
    status: 'pending',
    createdAt: firebaseNs.firestore.FieldValue.serverTimestamp()
  });
  // Pre-create membership as invited so the invitee can self-activate on accept
  batch.set(memberRef, {
    uid: found.uid,
    displayName: found.displayName || found.username,
    username: found.username,
    access,
    status: MEMBER_STATUS.INVITED,
    areas: [],
    invitationId,
    invitedAt: firebaseNs.firestore.FieldValue.serverTimestamp(),
    invitedBy: actor.uid
  }, { merge: true });
  await trackWrite(batch.commit());

  await createNotification(db, firebaseNs, found.uid, {
    type: 'invitation',
    title: 'Invitación a institución',
    body: `Te invitaron a unirte a ${workspaceId}`,
    workspaceId,
    invitationId,
    href: `#invitations`
  });

  return { invitationId, toUid: found.uid, toUsername: found.username };
}

export async function respondInvitation(db, firebaseNs, workspaceId, invitationId, uid, accept) {
  const invRef = db.collection('workspaces').doc(workspaceId).collection('invitations').doc(invitationId);
  const memberRef = db.collection('workspaces').doc(workspaceId).collection('members').doc(uid);

  await trackWrite(db.runTransaction(async (tx) => {
    const snap = await tx.get(invRef);
    if (!snap.exists) throw new Error('Invitación no encontrada');
    const data = snap.data();
    if (data.toUid !== uid) throw new Error('Esta invitación no es tuya');
    if (data.status !== 'pending') throw new Error('La invitación ya fue respondida');

    tx.update(invRef, {
      status: accept ? 'accepted' : 'rejected',
      respondedAt: firebaseNs.firestore.FieldValue.serverTimestamp()
    });

    if (accept) {
      tx.set(memberRef, {
        uid,
        displayName: data.toUsername || uid,
        username: data.toUsername || null,
        access: data.access || MEMBER_ACCESS.MEMBER,
        status: MEMBER_STATUS.ACTIVE,
        areas: [],
        joinedAt: firebaseNs.firestore.FieldValue.serverTimestamp(),
        invitationId
      }, { merge: true });
    } else {
      tx.set(memberRef, {
        status: MEMBER_STATUS.DISABLED,
        invitationId
      }, { merge: true });
    }
  }));
}

export async function listMyPendingInvitations(db, uid) {
  // Collection group alternative avoided — scan known workspaces via user memberships index
  // For MVP: query requires workspaceId; boot loads invitations from active + user mirror
  const snap = await db.collectionGroup('invitations')
    .where('toUid', '==', uid)
    .where('status', '==', 'pending')
    .get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function unlinkMember(db, firebaseNs, workspaceId, memberUid, actor) {
  const memberRef = db.collection('workspaces').doc(workspaceId).collection('members').doc(memberUid);
  await trackWrite(memberRef.set({
    status: MEMBER_STATUS.DISABLED,
    leftAt: firebaseNs.firestore.FieldValue.serverTimestamp(),
    unlinkedBy: actor.uid
  }, { merge: true }));

  // Open tickets assigned to them — flag for reassignment, do not delete
  const open = await db.collection('workspaces').doc(workspaceId).collection('tickets')
    .where('assigneeUid', '==', memberUid)
    .where('archived', '==', false)
    .get();

  const batch = db.batch();
  let n = 0;
  open.docs.forEach((doc) => {
    const st = doc.data().status;
    if (st === 'completado' || st === 'cancelado') return;
    batch.update(doc.ref, {
      needsReassignment: true,
      previousAssigneeUid: memberUid
    });
    n += 1;
  });
  if (n) await trackWrite(batch.commit());

  await createNotification(db, firebaseNs, memberUid, {
    type: 'membership',
    title: 'Acceso revocado',
    body: `Tu acceso a ${workspaceId} fue desvinculado. Tu autoría histórica se conserva.`,
    workspaceId
  });

  return { reassignmentFlags: n };
}
