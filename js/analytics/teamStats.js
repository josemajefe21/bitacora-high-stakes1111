import { calendarDaysBetween } from '../core/dates.js';
import { isClosedStatus } from '../tickets/stateMachine.js';

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function toDate(value) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate();
  return value instanceof Date ? value : new Date(value);
}

export function computeTeamStats(tickets, members = []) {
  const list = Array.isArray(tickets) ? tickets.filter((t) => !t.archived) : [];
  const byUid = {};
  for (const m of members) {
    byUid[m.uid] = {
      uid: m.uid,
      displayName: m.displayName || m.email || m.uid,
      created: 0,
      executed: 0,
      completed: 0,
      assigned: 0,
      collaborations: 0,
      problemsDetected: 0,
      problemsResolved: 0,
      controls: 0,
      ownInitiatives: 0,
      pendingAssigned: 0,
      categories: {},
      resolutionDays: []
    };
  }

  const ensure = (uid) => {
    if (!uid) return null;
    if (!byUid[uid]) {
      byUid[uid] = {
        uid,
        displayName: uid,
        created: 0,
        executed: 0,
        completed: 0,
        assigned: 0,
        collaborations: 0,
        problemsDetected: 0,
        problemsResolved: 0,
        controls: 0,
        ownInitiatives: 0,
        pendingAssigned: 0,
        categories: {},
        resolutionDays: []
      };
    }
    return byUid[uid];
  };

  // Collective totals: each ticket counted once
  const collective = {
    ticketsTotal: list.length,
    ticketsOpen: list.filter((t) => !isClosedStatus(t.status)).length,
    ticketsCompleted: list.filter((t) => t.status === 'completado').length,
    ticketsPending: list.filter((t) => t.status === 'pendiente').length,
    ticketsInProgress: list.filter((t) => t.status === 'en_proceso').length,
    ticketsBlocked: list.filter((t) => t.status === 'bloqueado').length,
    byCategory: {},
    resolutionDays: []
  };

  for (const t of list) {
    collective.byCategory[t.categoryId || 'general'] = (collective.byCategory[t.categoryId || 'general'] || 0) + 1;

    const creator = ensure(t.createdByUid);
    if (creator) {
      creator.created += 1;
      if (t.createdByUid === t.assigneeUid || (!t.assigneeUid && t.createdByUid)) creator.ownInitiatives += 1;
      if (t.type === 'problema') creator.problemsDetected += 1;
      if (t.type === 'control') creator.controls += 1;
      creator.categories[t.categoryId || 'general'] = (creator.categories[t.categoryId || 'general'] || 0) + 1;
    }

    const assignee = ensure(t.assigneeUid);
    if (assignee) {
      assignee.assigned += 1;
      if (!isClosedStatus(t.status)) assignee.pendingAssigned += 1;
    }

    const executors = t.executorUids || [];
    for (const uid of executors) {
      const ex = ensure(uid);
      if (!ex) continue;
      ex.executed += 1;
      if (t.status === 'completado') {
        ex.completed += 1;
        if (t.type === 'problema') ex.problemsResolved += 1;
      }
    }

    for (const uid of (t.collaboratorUids || [])) {
      const col = ensure(uid);
      if (col) col.collaborations += 1;
    }

    if (t.status === 'completado' && t.createdAt && t.resolvedAt) {
      const days = calendarDaysBetween(toDate(t.createdAt), toDate(t.resolvedAt));
      if (days != null) {
        collective.resolutionDays.push(days);
        for (const uid of executors) {
          const ex = ensure(uid);
          if (ex) ex.resolutionDays.push(days);
        }
      }
    }
  }

  const individuals = Object.values(byUid).map((row) => ({
    ...row,
    medianResolutionDays: median(row.resolutionDays),
    // Affinity: share of that person's activity per category (not causal)
    affinity: Object.entries(row.categories)
      .map(([categoryId, count]) => ({
        categoryId,
        count,
        share: row.created + row.executed > 0 ? count / (row.created + row.executed) : 0
      }))
      .sort((a, b) => b.count - a.count)
  }));

  return {
    collective: {
      ...collective,
      medianResolutionDays: median(collective.resolutionDays),
      note: 'La duración cronológica no representa horas trabajadas.'
    },
    individuals,
    disclaimer: 'Las afinidades son patrones históricos, no relaciones causales demostradas. No hay ranking de rendimiento.'
  };
}

export function dueDateCompliance(tickets) {
  const withDue = (tickets || []).filter((t) => t.dueDate && t.status === 'completado' && t.resolvedAt);
  let onTime = 0;
  for (const t of withDue) {
    const due = t.dueDate.slice(0, 10);
    const resolved = calendarDaysBetween(due, toDate(t.resolvedAt));
    // resolved date <= due => compliance: calendarDaysBetween(due, resolved) <= 0 when comparing due→resolved
    const daysAfterDue = calendarDaysBetween(due, toDate(t.resolvedAt));
    if (daysAfterDue != null && daysAfterDue <= 0) onTime += 1;
  }
  return {
    withDueDate: withDue.length,
    onTime,
    rate: withDue.length ? onTime / withDue.length : null
  };
}
