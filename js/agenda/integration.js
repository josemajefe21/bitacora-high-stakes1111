import { createAgendaEvent } from './events.js';
import { createTicket } from '../tickets/service.js';
import { calendarDate } from '../core/dates.js';

/** Create calendar event from an existing ticket (does not alter ticket age). */
export async function eventFromTicket(db, firebaseNs, workspaceId, ticket, actor, {
  scheduledDate,
  scheduledTime = null,
  invitedUids = []
} = {}) {
  return createAgendaEvent(db, firebaseNs, workspaceId, {
    title: ticket.title,
    description: ticket.description || '',
    categoryId: ticket.categoryId || 'general',
    kind: invitedUids.length ? 'colectiva' : 'individual',
    invitedUids,
    scheduledDate: scheduledDate || ticket.dueDate || calendarDate(),
    scheduledTime,
    ticketId: ticket.id,
    bitacoraId: ticket.bitacoraId || null,
    reminders: ['day']
  }, actor);
}

/** Create a follow-up / execution ticket from a completed agenda activity. */
export async function ticketFromEvent(db, firebaseNs, workspaceId, event, actor, {
  asFollowUp = false
} = {}) {
  return createTicket(db, firebaseNs, workspaceId, {
    title: asFollowUp ? `Seguimiento: ${event.title}` : event.title,
    description: event.description || event.result || '',
    type: asFollowUp ? 'seguimiento' : (event.status === 'realizado' ? 'actividad_realizada' : 'tarea'),
    categoryId: event.categoryId || 'general',
    status: event.status === 'realizado' ? 'completado' : 'pendiente',
    result: event.status === 'realizado' ? (event.result || event.title) : null,
    executorUids: event.status === 'realizado'
      ? (event.actualParticipantUids?.length ? event.actualParticipantUids : [actor.uid])
      : [],
    executionDate: event.executionDate || null,
    dueDate: event.scheduledDate || null,
    bitacoraId: event.bitacoraId || null,
    relatedTicketIds: event.ticketId ? [event.ticketId] : []
  }, actor);
}

/**
 * Overlay ticket due dates / next reviews onto agenda day without duplicating docs.
 * Returns lightweight virtual items for calendar rendering.
 */
export function ticketCalendarMarkers(tickets) {
  const markers = [];
  for (const t of tickets || []) {
    if (t.archived) continue;
    if (t.dueDate) {
      markers.push({
        id: `due_${t.id}`,
        virtual: true,
        kind: 'ticket_due',
        title: `Vence: ${t.code || t.title}`,
        scheduledDate: t.dueDate.slice(0, 10),
        ticketId: t.id,
        status: 'planificado'
      });
    }
    if (t.nextReviewAt) {
      markers.push({
        id: `rev_${t.id}`,
        virtual: true,
        kind: 'ticket_review',
        title: `Revisión: ${t.code || t.title}`,
        scheduledDate: t.nextReviewAt.slice(0, 10),
        ticketId: t.id,
        status: 'planificado'
      });
    }
    if (t.status === 'completado' && t.resolvedAt) {
      const d = String(t.resolvedAt).slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}/.test(d)) {
        markers.push({
          id: `done_${t.id}`,
          virtual: true,
          kind: 'ticket_done',
          title: `Resuelto: ${t.code || t.title}`,
          scheduledDate: d,
          executionDate: d,
          ticketId: t.id,
          status: 'realizado'
        });
      }
    }
  }
  return markers;
}
