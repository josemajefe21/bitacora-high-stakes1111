import { calendarDate, calendarDaysBetween } from '../core/dates.js';
import { DEFAULT_AGING, PROGRESS_EVENTS } from '../tickets/constants.js';
import { isClosedStatus } from '../tickets/stateMachine.js';

export function resolveAgingConfig(settingsAging, ticket) {
  const base = { ...DEFAULT_AGING, ...(settingsAging || {}) };
  const byPriority = base.byPriority?.[ticket?.priority];
  const byCategory = base.byCategory?.[ticket?.categoryId];
  return {
    bands: byCategory?.bands || byPriority?.bands || base.bands
  };
}

export function inactivityDays(ticket, now = new Date()) {
  if (!ticket) return null;
  if (isClosedStatus(ticket.status)) {
    const end = ticket.resolvedAt || ticket.lastProgressAt || ticket.createdAt;
    const start = ticket.lastProgressAt || ticket.startedAt || ticket.createdAt;
    return calendarDaysBetween(start, end);
  }
  const anchor = ticket.lastProgressAt || ticket.startedAt || ticket.createdAt;
  return calendarDaysBetween(anchor, now);
}

export function ageDays(ticket, now = new Date()) {
  if (!ticket) return null;
  const end = isClosedStatus(ticket.status)
    ? (ticket.resolvedAt || ticket.createdAt)
    : now;
  return calendarDaysBetween(ticket.createdAt, end);
}

export function daysUntilDue(ticket, now = new Date()) {
  if (!ticket?.dueDate) return null;
  return calendarDaysBetween(calendarDate(now), ticket.dueDate.slice(0, 10));
}

export function overdueDays(ticket, now = new Date()) {
  const until = daysUntilDue(ticket, now);
  if (until == null) return null;
  return until < 0 ? Math.abs(until) : 0;
}

export function bandForDays(days, bands = DEFAULT_AGING.bands) {
  if (days == null || Number.isNaN(days)) return { level: 'verde', label: 'sin datos' };
  const sorted = [...bands].sort((a, b) => a.maxDays - b.maxDays);
  for (const band of sorted) {
    if (days <= band.maxDays) return band;
  }
  return sorted[sorted.length - 1];
}

export function agingSnapshot(ticket, settingsAging, now = new Date()) {
  const cfg = resolveAgingConfig(settingsAging, ticket);
  const inactivity = inactivityDays(ticket, now);
  const age = ageDays(ticket, now);
  const untilDue = daysUntilDue(ticket, now);
  const overdue = overdueDays(ticket, now);
  const band = bandForDays(inactivity, cfg.bands);

  let needsIntervention = false;
  if (ticket.status === 'en_espera' || ticket.status === 'bloqueado') {
    if (ticket.nextReviewAt) {
      needsIntervention = calendarDaysBetween(calendarDate(now), ticket.nextReviewAt.slice(0, 10)) <= 0;
    } else {
      needsIntervention = true;
    }
  }

  return {
    ageDays: age,
    inactivityDays: inactivity,
    daysUntilDue: untilDue,
    overdueDays: overdue,
    nextReviewAt: ticket.nextReviewAt || null,
    band: band.level,
    frozen: isClosedStatus(ticket.status),
    needsIntervention,
    abandoned: !isClosedStatus(ticket.status) && inactivity >= 15 && ticket.status !== 'en_proceso'
  };
}

export function shouldAdvanceProgress(eventType) {
  return PROGRESS_EVENTS.has(eventType);
}

export function classifyAlerts(tickets, now = new Date()) {
  const list = Array.isArray(tickets) ? tickets.filter((t) => !t.archived) : [];
  const open = list.filter((t) => !isClosedStatus(t.status));
  return {
    sinResponsable: open.filter((t) => !t.assigneeUid),
    sinIniciar: open.filter((t) => t.status === 'pendiente' && !t.startedAt),
    sinAvances: open.filter((t) => (inactivityDays(t, now) || 0) >= 3),
    vencidos: open.filter((t) => (overdueDays(t, now) || 0) > 0),
    bloqueados: open.filter((t) => t.status === 'bloqueado'),
    revisionesPendientes: open.filter((t) => {
      if (!t.nextReviewAt) return false;
      return calendarDaysBetween(calendarDate(now), t.nextReviewAt.slice(0, 10)) <= 0;
    }),
    criticos: open.filter((t) => t.priority === 'critica')
  };
}
