import { CLOSED_STATUSES, OPEN_STATUSES, TICKET_STATUSES } from './constants.js';

const TRANSITIONS = {
  pendiente: ['en_proceso', 'en_espera', 'bloqueado', 'completado', 'cancelado'],
  en_proceso: ['en_espera', 'bloqueado', 'en_revision', 'completado', 'cancelado'],
  en_espera: ['pendiente', 'en_proceso', 'bloqueado', 'cancelado'],
  bloqueado: ['pendiente', 'en_proceso', 'en_espera', 'cancelado'],
  en_revision: ['en_proceso', 'completado', 'cancelado'],
  completado: ['en_proceso'], // reopen
  cancelado: ['pendiente'] // reopen as pending
};

export function canTransition(from, to) {
  if (!TICKET_STATUSES.includes(from) || !TICKET_STATUSES.includes(to)) return false;
  if (from === to) return true;
  return (TRANSITIONS[from] || []).includes(to);
}

export function validateTransition(ticket, toStatus, payload = {}) {
  const from = ticket?.status;
  if (!canTransition(from, toStatus)) {
    return { ok: false, error: `Transición no permitida: ${from} → ${toStatus}` };
  }

  if (toStatus === 'completado') {
    if (!payload.result || !String(payload.result).trim()) {
      return { ok: false, error: 'Al completar se exige un resultado.' };
    }
    const executors = payload.executorUids || ticket.executorUids || [];
    if (!Array.isArray(executors) || executors.length === 0) {
      return { ok: false, error: 'Al completar se exige al menos un ejecutor.' };
    }
  }

  if (toStatus === 'en_espera' || toStatus === 'bloqueado') {
    if (!payload.reason || !String(payload.reason).trim()) {
      return { ok: false, error: 'Se exige un motivo.' };
    }
    if (!payload.nextReviewAt) {
      return { ok: false, error: 'Se exige una próxima fecha de revisión.' };
    }
  }

  if (toStatus === 'cancelado') {
    if (!payload.reason || !String(payload.reason).trim()) {
      return { ok: false, error: 'Al cancelar se exige una justificación.' };
    }
  }

  return { ok: true };
}

export function isOpenStatus(status) {
  return OPEN_STATUSES.includes(status);
}

export function isClosedStatus(status) {
  return CLOSED_STATUSES.includes(status);
}

export function eventTypeForTransition(from, to) {
  if (from === 'completado' || from === 'cancelado') return 'reapertura';
  if (to === 'en_proceso' && from === 'pendiente') return 'inicio';
  if (to === 'bloqueado') return 'bloqueo';
  if (to === 'en_espera') return 'espera';
  if (to === 'completado') return 'resolucion';
  if (to === 'cancelado') return 'cancelacion';
  return 'cambio_estado';
}

export function applyStatusSideEffects(ticket, toStatus, payload, nowIso) {
  const next = { ...ticket, status: toStatus };
  if (toStatus === 'en_proceso' && !ticket.startedAt) {
    next.startedAt = nowIso;
  }
  if (toStatus === 'completado') {
    next.resolvedAt = nowIso;
    next.result = payload.result;
    next.executorUids = payload.executorUids || ticket.executorUids || [];
    next.closedByUid = payload.actorUid || ticket.closedByUid || null;
  }
  if (toStatus === 'en_espera' || toStatus === 'bloqueado') {
    next.nextReviewAt = payload.nextReviewAt;
    next.blockReason = payload.reason;
  }
  if (toStatus === 'cancelado') {
    next.resolvedAt = nowIso;
    next.cancelReason = payload.reason;
    next.closedByUid = payload.actorUid || null;
  }
  if ((ticket.status === 'completado' || ticket.status === 'cancelado') && isOpenStatus(toStatus)) {
    next.resolvedAt = null;
    next.closedByUid = null;
    // Previous resolutions remain in event history only.
  }
  return next;
}
