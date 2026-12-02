import { randomId, recurringOccurrenceId } from '../core/ids.js';
import { addCalendarDays, calendarDate } from '../core/dates.js';
import { trackWrite, trackListener } from '../core/session.js';
import { createNotification } from '../notifications/service.js';
import { EVENT_STATUSES } from './constants.js';

function eventsCol(db, workspaceId) {
  return db.collection('workspaces').doc(workspaceId).collection('events');
}

function historyCol(db, workspaceId, eventId) {
  return eventsCol(db, workspaceId).doc(eventId).collection('history');
}

function responsesCol(db, workspaceId, eventId) {
  return eventsCol(db, workspaceId).doc(eventId).collection('responses');
}

async function appendHistory(db, firebaseNs, workspaceId, eventId, actorUid, type, payload) {
  const id = randomId('hist');
  await trackWrite(historyCol(db, workspaceId, eventId).doc(id).set({
    id,
    type,
    actorUid,
    at: firebaseNs.firestore.FieldValue.serverTimestamp(),
    payload: payload || {}
  }));
}

export async function createAgendaEvent(db, firebaseNs, workspaceId, input, actor) {
  if (!actor?.uid) throw new Error('Se requiere usuario autenticado');
  if (!input?.title?.trim()) throw new Error('El título es obligatorio');
  if (!input?.scheduledDate) throw new Error('La fecha programada es obligatoria');

  const id = input.id || randomId('evt');
  const invited = [...new Set(input.invitedUids || [])];
  const data = {
    id,
    title: input.title.trim(),
    description: (input.description || '').trim(),
    categoryId: input.categoryId || 'general',
    kind: input.kind || (invited.length ? 'colectiva' : 'individual'),
    workMode: input.workMode || 'presencial',
    createdByUid: actor.uid,
    organizerUid: input.organizerUid || actor.uid,
    invitedUids: invited,
    confirmedUids: [],
    actualParticipantUids: [],
    scheduledDate: input.scheduledDate.slice(0, 10),
    scheduledTime: input.scheduledTime || null,
    location: input.location || null,
    status: input.status || 'planificado',
    recurrenceId: input.recurrenceId || null,
    reminders: input.reminders || ['day'],
    result: null,
    ticketId: input.ticketId || null,
    bitacoraId: input.bitacoraId || null,
    executionDate: input.executionDate || null,
    allDay: input.allDay !== false && !input.scheduledTime,
    colorOverride: input.colorOverride || null,
    archived: false,
    rev: 1,
    createdAt: firebaseNs.firestore.FieldValue.serverTimestamp(),
    updatedAt: firebaseNs.firestore.FieldValue.serverTimestamp()
  };

  const batch = db.batch();
  batch.set(eventsCol(db, workspaceId).doc(id), data);
  for (const uid of invited) {
    batch.set(responsesCol(db, workspaceId, id).doc(uid), {
      uid,
      status: 'pending',
      updatedAt: firebaseNs.firestore.FieldValue.serverTimestamp()
    });
  }
  await trackWrite(batch.commit());
  await appendHistory(db, firebaseNs, workspaceId, id, actor.uid, 'creacion', {
    scheduledDate: data.scheduledDate,
    invited
  });

  for (const uid of invited) {
    if (uid === actor.uid) continue;
    await createNotification(db, firebaseNs, uid, {
      type: 'agenda_invite',
      title: 'Invitación a actividad',
      body: data.title,
      workspaceId,
      eventId: id
    });
  }

  return data;
}

export async function respondToEvent(db, firebaseNs, workspaceId, eventId, uid, status) {
  if (!['accepted', 'declined', 'maybe'].includes(status)) throw new Error('Respuesta inválida');
  const evRef = eventsCol(db, workspaceId).doc(eventId);
  await trackWrite(db.runTransaction(async (tx) => {
    const snap = await tx.get(evRef);
    if (!snap.exists) throw new Error('Evento no encontrado');
    const ev = snap.data();
    const confirmed = new Set(ev.confirmedUids || []);
    if (status === 'accepted') confirmed.add(uid);
    else confirmed.delete(uid);
    tx.update(evRef, {
      confirmedUids: [...confirmed],
      updatedAt: firebaseNs.firestore.FieldValue.serverTimestamp(),
      rev: (ev.rev || 1) + 1
    });
    tx.set(responsesCol(db, workspaceId, eventId).doc(uid), {
      uid,
      status,
      updatedAt: firebaseNs.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
  }));
  await appendHistory(db, firebaseNs, workspaceId, eventId, uid, 'respuesta', { status });
}

export async function completeEvent(db, firebaseNs, workspaceId, eventId, actor, {
  actualParticipantUids,
  result,
  executionDate
} = {}) {
  const ref = eventsCol(db, workspaceId).doc(eventId);
  await trackWrite(ref.update({
    status: 'realizado',
    actualParticipantUids: actualParticipantUids || [],
    result: result || '',
    executionDate: executionDate || calendarDate(),
    updatedAt: firebaseNs.firestore.FieldValue.serverTimestamp()
  }));
  await appendHistory(db, firebaseNs, workspaceId, eventId, actor.uid, 'completado', {
    actualParticipantUids,
    result,
    executionDate
  });
}

export async function rescheduleEvent(db, firebaseNs, workspaceId, eventId, actor, {
  scheduledDate,
  scheduledTime,
  reason
} = {}) {
  const ref = eventsCol(db, workspaceId).doc(eventId);
  const snap = await ref.get();
  if (!snap.exists) throw new Error('Evento no encontrado');
  const prev = snap.data();
  await trackWrite(ref.update({
    scheduledDate,
    scheduledTime: scheduledTime || null,
    status: 'reprogramado',
    updatedAt: firebaseNs.firestore.FieldValue.serverTimestamp(),
    rev: (prev.rev || 1) + 1
  }));
  await appendHistory(db, firebaseNs, workspaceId, eventId, actor.uid, 'reprogramacion', {
    from: { date: prev.scheduledDate, time: prev.scheduledTime },
    to: { date: scheduledDate, time: scheduledTime || null },
    reason: reason || null
  });

  // Notify invitees — does NOT touch linked ticket lastProgressAt / age
  for (const uid of (prev.invitedUids || [])) {
    if (uid === actor.uid) continue;
    await createNotification(db, firebaseNs, uid, {
      type: 'agenda_reschedule',
      title: 'Actividad reprogramada',
      body: `${prev.title} → ${scheduledDate}`,
      workspaceId,
      eventId
    });
  }
}

export async function cancelEvent(db, firebaseNs, workspaceId, eventId, actor, reason) {
  const ref = eventsCol(db, workspaceId).doc(eventId);
  const snap = await ref.get();
  if (!snap.exists) throw new Error('Evento no encontrado');
  const prev = snap.data();
  await trackWrite(ref.update({
    status: 'cancelado',
    cancelReason: reason || '',
    updatedAt: firebaseNs.firestore.FieldValue.serverTimestamp()
  }));
  await appendHistory(db, firebaseNs, workspaceId, eventId, actor.uid, 'cancelacion', { reason });
  for (const uid of (prev.invitedUids || [])) {
    if (uid === actor.uid) continue;
    await createNotification(db, firebaseNs, uid, {
      type: 'agenda_cancel',
      title: 'Actividad cancelada',
      body: prev.title,
      workspaceId,
      eventId
    });
  }
}

export async function listEvents(db, workspaceId, { from, to, limit = 300 } = {}) {
  let q = eventsCol(db, workspaceId).where('archived', '==', false).limit(limit);
  const snap = await q.get();
  let list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  if (from) list = list.filter((e) => (e.scheduledDate || '') >= from);
  if (to) list = list.filter((e) => (e.scheduledDate || '') <= to);
  return list.sort((a, b) => String(a.scheduledDate).localeCompare(String(b.scheduledDate)));
}

export function listenEvents(db, workspaceId, onChange) {
  const unsub = eventsCol(db, workspaceId)
    .where('archived', '==', false)
    .onSnapshot((snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      onChange(list);
    }, (err) => console.error('events listener', err));
  return trackListener(unsub);
}

export async function generateRecurringOccurrences(db, firebaseNs, workspaceId, recurrence, actor, {
  today = calendarDate(),
  maxCatchUp = 4
} = {}) {
  const created = [];
  let cursor = (recurrence.nextRunDate || today).slice(0, 10);
  let guard = 0;
  const step = recurrence.frequency === 'daily' ? 1
    : recurrence.frequency === 'weekly' ? 7
      : recurrence.frequency === 'biweekly' ? 14
        : recurrence.frequency === 'monthly' ? 30
          : 7;

  while (cursor <= today && guard < maxCatchUp) {
    if (Array.isArray(recurrence.selectedWeekdays) && recurrence.selectedWeekdays.length) {
      const dow = new Date(`${cursor}T12:00:00`).getDay();
      if (!recurrence.selectedWeekdays.includes(dow)) {
        cursor = addCalendarDays(cursor, 1);
        guard += 1;
        continue;
      }
    }
    const occId = recurringOccurrenceId(recurrence.id, cursor);
    const existing = await eventsCol(db, workspaceId).doc(occId).get();
    if (!existing.exists) {
      await createAgendaEvent(db, firebaseNs, workspaceId, {
        id: occId,
        title: recurrence.title,
        description: recurrence.description || '',
        categoryId: recurrence.categoryId || 'general',
        kind: 'colectiva',
        invitedUids: recurrence.invitedUids || [],
        scheduledDate: cursor,
        scheduledTime: recurrence.scheduledTime || null,
        reminders: recurrence.reminders || ['day'],
        recurrenceId: recurrence.id,
        ticketId: recurrence.ticketId || null
      }, actor);
      created.push(occId);
    }
    cursor = addCalendarDays(cursor, recurrence.frequency === 'selected_days' ? 1 : step);
    guard += 1;
  }

  await trackWrite(
    db.collection('workspaces').doc(workspaceId)
      .collection('recurrences').doc(recurrence.id)
      .set({ nextRunDate: cursor, updatedAt: firebaseNs.firestore.FieldValue.serverTimestamp() }, { merge: true })
  );
  return created;
}

export function isValidStatus(status) {
  return EVENT_STATUSES.includes(status);
}

/**
 * Collective activity counts as one activity; participation remains per-uid.
 * Never mark planned as done just because the date passed.
 */
export function classifyDayEvents(events, dateIso) {
  const day = (events || []).filter((e) => e.scheduledDate === dateIso || e.executionDate === dateIso);
  return {
    planned: day.filter((e) => e.scheduledDate === dateIso && e.status === 'planificado'),
    done: day.filter((e) => e.status === 'realizado'),
    cancelled: day.filter((e) => e.status === 'cancelado'),
    rescheduled: day.filter((e) => e.status === 'reprogramado'),
    overduePlanned: day.filter((e) => e.scheduledDate === dateIso && e.status === 'planificado' && dateIso < calendarDate()),
    collective: day.filter((e) => e.kind === 'colectiva'),
    individual: day.filter((e) => e.kind !== 'colectiva')
  };
}
