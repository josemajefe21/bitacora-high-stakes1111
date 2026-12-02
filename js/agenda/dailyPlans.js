import { trackWrite } from '../core/session.js';
import { calendarDate, addCalendarDays } from '../core/dates.js';
import { WORK_MODES } from './constants.js';

function planId(uid, date) {
  return `${uid}_${date}`;
}

function plansCol(db, workspaceId) {
  return db.collection('workspaces').doc(workspaceId).collection('dailyPlans');
}

/**
 * Daily plan = intention, not attendance punch clock.
 * Absence of a plan does NOT mean the member is inactive.
 */
export async function upsertDailyPlan(db, firebaseNs, workspaceId, uid, date, patch) {
  const id = planId(uid, date.slice(0, 10));
  const workMode = patch.workMode || 'presencial';
  if (!WORK_MODES.includes(workMode)) throw new Error('Modalidad inválida');
  await trackWrite(plansCol(db, workspaceId).doc(id).set({
    id,
    uid,
    date: date.slice(0, 10),
    plannedWork: patch.plannedWork !== false,
    workMode,
    activities: patch.activities || [],
    notes: patch.notes || '',
    physicalPresence: !!patch.physicalPresence,
    updatedAt: firebaseNs.firestore.FieldValue.serverTimestamp(),
    updatedByUid: uid
  }, { merge: true }));
  return id;
}

export async function planMultipleDays(db, firebaseNs, workspaceId, uid, dates, patch) {
  const ids = [];
  for (const date of dates) {
    ids.push(await upsertDailyPlan(db, firebaseNs, workspaceId, uid, date, patch));
  }
  return ids;
}

export async function planWholeWeek(db, firebaseNs, workspaceId, uid, weekStartIso, patch) {
  const dates = [];
  for (let i = 0; i < 7; i++) dates.push(addCalendarDays(weekStartIso, i));
  return planMultipleDays(db, firebaseNs, workspaceId, uid, dates, patch);
}

export async function copyWeekPlan(db, firebaseNs, workspaceId, uid, fromWeekStart, toWeekStart) {
  const fromDates = [];
  for (let i = 0; i < 7; i++) fromDates.push(addCalendarDays(fromWeekStart, i));
  const snaps = await Promise.all(
    fromDates.map((d) => plansCol(db, workspaceId).doc(planId(uid, d)).get())
  );
  const created = [];
  for (let i = 0; i < 7; i++) {
    if (!snaps[i].exists) continue;
    const src = snaps[i].data();
    const target = addCalendarDays(toWeekStart, i);
    created.push(await upsertDailyPlan(db, firebaseNs, workspaceId, uid, target, {
      plannedWork: src.plannedWork,
      workMode: src.workMode,
      activities: src.activities || [],
      notes: src.notes || '',
      physicalPresence: false
    }));
  }
  return created;
}

export async function listPlansInRange(db, workspaceId, from, to) {
  const snap = await plansCol(db, workspaceId).get();
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((p) => p.date >= from && p.date <= to);
}

export async function getDayOverview(db, workspaceId, date, {
  events = [],
  tickets = [],
  plans = [],
  members = []
} = {}) {
  const dayPlans = plans.filter((p) => p.date === date);
  const dayEvents = events.filter((e) => e.scheduledDate === date || e.executionDate === date);
  const dayTickets = tickets.filter((t) => {
    const created = (t.createdAtClient || '').slice(0, 10);
    const started = (t.startedAt || '').slice(0, 10);
    const resolved = (t.resolvedAt || '').slice(0, 10);
    return created === date || started === date || resolved === date;
  });

  return {
    date,
    membersWithPlan: dayPlans.filter((p) => p.plannedWork).map((p) => p.uid),
    physicalPresence: dayPlans.filter((p) => p.physicalPresence).map((p) => p.uid),
    remoteOrExternal: dayPlans.filter((p) => p.workMode === 'remoto' || p.workMode === 'externo').map((p) => p.uid),
    individualEvents: dayEvents.filter((e) => e.kind !== 'colectiva'),
    collectiveEvents: dayEvents.filter((e) => e.kind === 'colectiva'),
    ticketsCreated: dayTickets.filter((t) => (t.createdAtClient || '').slice(0, 10) === date),
    ticketsStarted: dayTickets.filter((t) => (t.startedAt || '').slice(0, 10) === date),
    ticketsResolved: dayTickets.filter((t) => (t.resolvedAt || '').slice(0, 10) === date),
    plannedNotDone: dayEvents.filter((e) => e.scheduledDate === date && e.status === 'planificado' && date < calendarDate()),
    // Explicit: no plan ≠ absent
    note: 'La ausencia de registros no implica inactividad ni ausencia.'
  };
}
