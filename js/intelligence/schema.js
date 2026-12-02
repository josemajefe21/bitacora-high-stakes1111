/** Esquema estricto de acciones del Registro inteligente. */

export const ACTION_TYPES = [
  'create_technical_entry',
  'create_ticket',
  'update_ticket',
  'add_progress',
  'complete_ticket',
  'reopen_ticket',
  'register_activity',
  'create_agenda_event',
  'update_plan',
  'register_participation',
  'exclude_financial',
  'needs_confirmation'
];

export const ACTION_STATUSES = [
  'pendiente',
  'en_proceso',
  'completado',
  'programado',
  'excluido',
  'incierto'
];

const REQUIRED = ['id', 'type', 'title', 'enabled'];

export function createAction(partial = {}) {
  return {
    id: partial.id || `act_${Math.random().toString(36).slice(2, 10)}`,
    type: partial.type || 'needs_confirmation',
    title: String(partial.title || '').trim().slice(0, 160),
    description: String(partial.description || '').trim(),
    categoryId: partial.categoryId || 'general',
    status: partial.status || 'pendiente',
    priority: partial.priority || 'media',
    ticketType: partial.ticketType || 'tarea',
    executionDate: partial.executionDate || null,
    dueDate: partial.dueDate || null,
    workspaceId: partial.workspaceId || null,
    bitacoraId: partial.bitacoraId || null,
    sector: partial.sector || null,
    relatedTicketId: partial.relatedTicketId || null,
    relatedTicketIds: partial.relatedTicketIds || [],
    creatorUid: partial.creatorUid || null,
    assigneeUid: partial.assigneeUid || null,
    executorUids: partial.executorUids || [],
    collaboratorUids: partial.collaboratorUids || [],
    participantsPending: !!partial.participantsPending,
    result: partial.result || null,
    pendingNotes: partial.pendingNotes || null,
    nextAction: partial.nextAction || null,
    sourceSnippet: partial.sourceSnippet || '',
    confidence: clampConfidence(partial.confidence),
    enabled: partial.enabled !== false,
    module: partial.module || guessModule(partial.type),
    financialExcluded: !!partial.financialExcluded,
    idempotencyKey: partial.idempotencyKey || null,
    uncertainties: partial.uncertainties || []
  };
}

function clampConfidence(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0.5;
  return Math.max(0, Math.min(1, n));
}

function guessModule(type) {
  if (type === 'create_technical_entry') return 'tecnico';
  if (type === 'create_agenda_event' || type === 'update_plan') return 'agenda';
  if (type === 'exclude_financial') return 'excluido';
  if (type === 'needs_confirmation') return 'incierto';
  return 'tickets';
}

export function validateAction(action) {
  const errors = [];
  if (!action || typeof action !== 'object') return { ok: false, errors: ['acción inválida'] };
  for (const key of REQUIRED) {
    if (action[key] == null || action[key] === '') errors.push(`falta ${key}`);
  }
  if (!ACTION_TYPES.includes(action.type)) errors.push(`tipo inválido: ${action.type}`);
  if (action.status && !ACTION_STATUSES.includes(action.status) && !['pendiente', 'en_proceso', 'completado', 'en_espera', 'bloqueado', 'en_revision', 'cancelado', 'programado', 'excluido', 'incierto'].includes(action.status)) {
    errors.push(`estado inválido: ${action.status}`);
  }
  if (!action.title?.trim()) errors.push('título vacío');
  return { ok: errors.length === 0, errors };
}

export function validateActionSet(actions) {
  const list = Array.isArray(actions) ? actions : [];
  const results = list.map((a, i) => ({ index: i, ...validateAction(a) }));
  return {
    ok: results.every((r) => r.ok),
    results,
    actions: list
  };
}
