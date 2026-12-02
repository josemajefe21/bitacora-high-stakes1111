import { formatTicketCode, ticketId, eventId } from '../core/ids.js';
import { calendarDate } from '../core/dates.js';
import { now } from '../core/clock.js';
import { trackWrite } from '../core/session.js';
import { PROGRESS_EVENTS, TICKET_TYPES, PRIORITIES } from './constants.js';
import {
  applyStatusSideEffects,
  eventTypeForTransition,
  validateTransition
} from './stateMachine.js';

function participantsOf(ticket) {
  const set = new Set([
    ticket.createdByUid,
    ticket.assigneeUid,
    ticket.closedByUid,
    ...(ticket.executorUids || []),
    ...(ticket.collaboratorUids || [])
  ].filter(Boolean));
  return [...set];
}

function ticketRef(db, workspaceId, id) {
  return db.collection('workspaces').doc(workspaceId).collection('tickets').doc(id);
}

function countersRef(db, workspaceId) {
  return db.collection('workspaces').doc(workspaceId).collection('settings').doc('counters');
}

export async function createTicket(db, firebaseNs, workspaceId, input, actor) {
  if (!actor?.uid) throw new Error('Se requiere usuario autenticado');
  if (!input?.title?.trim()) throw new Error('El título es obligatorio');
  const type = input.type || 'tarea';
  if (!TICKET_TYPES.includes(type)) throw new Error('Tipo de ticket inválido');
  const priority = input.priority || 'media';
  if (!PRIORITIES.includes(priority)) throw new Error('Prioridad inválida');

  const id = input.id || ticketId();
  const evtId = eventId();
  const clientNow = now().toISOString();
  const status = input.status || (type === 'actividad_realizada' ? 'completado' : 'pendiente');

  return trackWrite(db.runTransaction(async (tx) => {
    const cRef = countersRef(db, workspaceId);
    const cSnap = await tx.get(cRef);
    const seq = (cSnap.exists ? (cSnap.data().ticketSeq || 0) : 0) + 1;
    const code = formatTicketCode(input.codePrefix || 'CV', seq);

    let ticket = {
      id,
      code,
      title: input.title.trim(),
      description: (input.description || '').trim(),
      type,
      categoryId: input.categoryId || 'general',
      subcategory: input.subcategory || null,
      priority,
      status,
      workspaceId,
      bitacoraId: input.bitacoraId || null,
      entryId: input.entryId || null,
      sector: input.sector || null,
      createdByUid: actor.uid,
      assigneeUid: input.assigneeUid || null,
      executorUids: input.executorUids || [],
      collaboratorUids: input.collaboratorUids || [],
      closedByUid: null,
      createdAt: firebaseNs.firestore.FieldValue.serverTimestamp(),
      createdAtClient: clientNow,
      startedAt: status === 'en_proceso' || status === 'completado' ? clientNow : null,
      lastActivityAt: firebaseNs.firestore.FieldValue.serverTimestamp(),
      lastProgressAt: firebaseNs.firestore.FieldValue.serverTimestamp(),
      dueDate: input.dueDate || null,
      nextReviewAt: input.nextReviewAt || null,
      executionDate: input.executionDate || (type === 'actividad_realizada' ? (input.executionDate || calendarDate(now())) : null),
      resolvedAt: status === 'completado' ? clientNow : null,
      result: input.result || null,
      evidences: input.evidences || [],
      relatedTicketIds: input.relatedTicketIds || [],
      archived: false,
      rev: 1,
      lastEventId: evtId,
      legacy: input.legacy || null
    };

    if (status === 'completado') {
      const check = validateTransition({ status: 'pendiente', executorUids: ticket.executorUids }, 'completado', {
        result: ticket.result || ticket.description || 'Actividad registrada',
        executorUids: ticket.executorUids.length ? ticket.executorUids : [actor.uid]
      });
      if (!check.ok) throw new Error(check.error);
      ticket.executorUids = ticket.executorUids.length ? ticket.executorUids : [actor.uid];
      ticket.result = ticket.result || ticket.description || 'Actividad registrada';
      ticket.closedByUid = actor.uid;
    }

    ticket.participantUids = participantsOf(ticket);

    const tRef = ticketRef(db, workspaceId, id);
    tx.set(tRef, ticket);
    tx.set(tRef.collection('events').doc(evtId), {
      id: evtId,
      type: 'creacion',
      actorUid: actor.uid,
      at: firebaseNs.firestore.FieldValue.serverTimestamp(),
      atClient: clientNow,
      payload: { status, code, title: ticket.title }
    });
    tx.set(cRef, {
      ticketSeq: seq,
      updatedAt: firebaseNs.firestore.FieldValue.serverTimestamp()
    }, { merge: true });

    return { ...ticket, code, id };
  }));
}

export async function transitionTicket(db, firebaseNs, workspaceId, ticket, toStatus, payload, actor) {
  const check = validateTransition(ticket, toStatus, { ...payload, actorUid: actor.uid });
  if (!check.ok) throw new Error(check.error);

  const evtType = eventTypeForTransition(ticket.status, toStatus);
  const evtId = eventId();
  const clientNow = now().toISOString();
  const next = applyStatusSideEffects(ticket, toStatus, { ...payload, actorUid: actor.uid }, clientNow);
  next.rev = (ticket.rev || 1) + 1;
  next.lastEventId = evtId;
  next.lastActivityAt = firebaseNs.firestore.FieldValue.serverTimestamp();
  next.participantUids = participantsOf(next);
  if (PROGRESS_EVENTS.has(evtType)) {
    next.lastProgressAt = firebaseNs.firestore.FieldValue.serverTimestamp();
  }

  const tRef = ticketRef(db, workspaceId, ticket.id);
  const batch = db.batch();
  const { id, ...data } = next;
  batch.update(tRef, {
    ...data,
    updatedAt: firebaseNs.firestore.FieldValue.serverTimestamp()
  });
  batch.set(tRef.collection('events').doc(evtId), {
    id: evtId,
    type: evtType,
    actorUid: actor.uid,
    at: firebaseNs.firestore.FieldValue.serverTimestamp(),
    atClient: clientNow,
    payload: {
      from: ticket.status,
      to: toStatus,
      reason: payload.reason || null,
      result: payload.result || null
    }
  });
  await trackWrite(batch.commit());
  return next;
}

export async function updateTicketMeta(db, firebaseNs, workspaceId, ticket, patch, actor) {
  const evtId = eventId();
  const clientNow = now().toISOString();
  const tRef = ticketRef(db, workspaceId, ticket.id);
  const next = {
    ...ticket,
    ...patch,
    rev: (ticket.rev || 1) + 1,
    lastEventId: evtId,
    lastActivityAt: firebaseNs.firestore.FieldValue.serverTimestamp(),
    // Meta edits do NOT advance lastProgressAt
    participantUids: participantsOf({ ...ticket, ...patch })
  };
  const batch = db.batch();
  batch.update(tRef, {
    title: next.title,
    description: next.description,
    categoryId: next.categoryId,
    subcategory: next.subcategory || null,
    priority: next.priority,
    assigneeUid: next.assigneeUid || null,
    collaboratorUids: next.collaboratorUids || [],
    dueDate: next.dueDate || null,
    sector: next.sector || null,
    participantUids: next.participantUids,
    rev: next.rev,
    lastEventId: evtId,
    lastActivityAt: next.lastActivityAt,
    updatedAt: firebaseNs.firestore.FieldValue.serverTimestamp()
  });
  batch.set(tRef.collection('events').doc(evtId), {
    id: evtId,
    type: patch.assigneeUid && patch.assigneeUid !== ticket.assigneeUid ? 'reasignacion' : 'edicion_meta',
    actorUid: actor.uid,
    at: firebaseNs.firestore.FieldValue.serverTimestamp(),
    atClient: clientNow,
    payload: patch
  });
  await trackWrite(batch.commit());
  return next;
}

export async function addTicketComment(db, firebaseNs, workspaceId, ticket, text, actor, { countsAsProgress = false } = {}) {
  const evtId = eventId();
  const clientNow = now().toISOString();
  const tRef = ticketRef(db, workspaceId, ticket.id);
  const batch = db.batch();
  const update = {
    lastEventId: evtId,
    lastActivityAt: firebaseNs.firestore.FieldValue.serverTimestamp(),
    rev: (ticket.rev || 1) + 1,
    updatedAt: firebaseNs.firestore.FieldValue.serverTimestamp()
  };
  if (countsAsProgress) {
    update.lastProgressAt = firebaseNs.firestore.FieldValue.serverTimestamp();
  }
  batch.update(tRef, update);
  batch.set(tRef.collection('events').doc(evtId), {
    id: evtId,
    type: countsAsProgress ? 'avance' : 'comentario',
    actorUid: actor.uid,
    at: firebaseNs.firestore.FieldValue.serverTimestamp(),
    atClient: clientNow,
    payload: { text }
  });
  await trackWrite(batch.commit());
}

export async function listTickets(db, workspaceId, { archived = false, limit = 200 } = {}) {
  let q = db.collection('workspaces').doc(workspaceId).collection('tickets')
    .where('archived', '==', archived)
    .limit(limit);
  const snap = await q.get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function listTicketEvents(db, workspaceId, ticketIdValue) {
  const snap = await ticketRef(db, workspaceId, ticketIdValue)
    .collection('events')
    .orderBy('at', 'asc')
    .get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}
