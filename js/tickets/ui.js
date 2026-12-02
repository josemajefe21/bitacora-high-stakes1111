import { escapeHtml, escapeAttr } from '../core/escape.js';
import { agingSnapshot, classifyAlerts } from '../alerts/aging.js';
import { OPEN_STATUSES, TICKET_TYPES, PRIORITIES, INITIAL_CATEGORIES } from './constants.js';
import { isClosedStatus } from './stateMachine.js';

const STATUS_LABELS = {
  pendiente: 'Pendiente',
  en_proceso: 'En proceso',
  en_espera: 'En espera',
  bloqueado: 'Bloqueado',
  en_revision: 'En revisión',
  completado: 'Completado',
  cancelado: 'Cancelado'
};

export function renderTicketCard(ticket, membersByUid = {}, agingSettings) {
  const snap = agingSnapshot(ticket, agingSettings);
  const assignee = membersByUid[ticket.assigneeUid]?.displayName || ticket.assigneeUid || 'Sin responsable';
  const creator = membersByUid[ticket.createdByUid]?.displayName || ticket.createdByUid || '—';
  const executors = (ticket.executorUids || [])
    .map((uid) => membersByUid[uid]?.displayName || uid)
    .filter(Boolean)
    .join(', ');

  return `
    <article class="ticket-card" data-ticket-id="${escapeAttr(ticket.id)}">
      <div class="ticket-card__top">
        <div>
          <div class="ticket-code">${escapeHtml(ticket.code || '')}</div>
          <strong>${escapeHtml(ticket.title || '')}</strong>
        </div>
        <span class="aging-chip" data-level="${escapeAttr(snap.band)}" title="Días sin avance significativo">
          <span aria-hidden="true">●</span>
          ${snap.inactivityDays ?? '—'}d sin avance
        </span>
      </div>
      <div class="ops-filters">
        <span class="admin-status">${escapeHtml(STATUS_LABELS[ticket.status] || ticket.status)}</span>
        <span>${escapeHtml(ticket.categoryId || 'general')}</span>
        <span>Prioridad: ${escapeHtml(ticket.priority || 'media')}</span>
      </div>
      <div class="ops-filters" style="color:var(--text-muted);font-size:0.85rem">
        <span>Antigüedad: ${snap.ageDays ?? '—'}d</span>
        ${snap.daysUntilDue != null ? `<span>Vence en: ${snap.daysUntilDue}d</span>` : ''}
        ${ticket.dueDate ? `<span>Vencimiento: ${escapeHtml(ticket.dueDate)}</span>` : ''}
      </div>
      <div class="ops-filters" style="font-size:0.85rem">
        <span>Creó: ${escapeHtml(creator)}</span>
        <span>Responsable: ${escapeHtml(assignee)}</span>
        ${executors ? `<span>Ejecutores: ${escapeHtml(executors)}</span>` : ''}
      </div>
    </article>
  `;
}

export function renderOpsMetrics(tickets) {
  const list = tickets.filter((t) => !t.archived);
  const open = list.filter((t) => !isClosedStatus(t.status));
  const oldest = open
    .map((t) => ({ t, age: agingSnapshot(t).ageDays || 0 }))
    .sort((a, b) => b.age - a.age)[0];
  const mostInactive = open
    .map((t) => ({ t, d: agingSnapshot(t).inactivityDays || 0 }))
    .sort((a, b) => b.d - a.d)[0];

  const metric = (label, value) => `
    <div class="ops-metric"><strong>${escapeHtml(value)}</strong><span>${escapeHtml(label)}</span></div>`;

  return `
    ${metric('Abiertos', open.length)}
    ${metric('Pendientes', open.filter((t) => t.status === 'pendiente').length)}
    ${metric('En proceso', open.filter((t) => t.status === 'en_proceso').length)}
    ${metric('Completados', list.filter((t) => t.status === 'completado').length)}
    ${metric('Críticos', open.filter((t) => t.priority === 'critica').length)}
    ${metric('Bloqueados', open.filter((t) => t.status === 'bloqueado').length)}
    ${metric('Sin responsable', open.filter((t) => !t.assigneeUid).length)}
    ${metric('Más antiguo (días)', oldest ? oldest.age : '—')}
    ${metric('Mayor inactividad', mostInactive ? mostInactive.d : '—')}
  `;
}

export function renderKanban(tickets, membersByUid, agingSettings) {
  const cols = ['pendiente', 'en_proceso', 'en_espera', 'bloqueado', 'en_revision', 'completado'];
  return `<div class="kanban">${cols.map((status) => `
    <div class="kanban-col" data-status="${status}">
      <h3>${STATUS_LABELS[status]}</h3>
      ${tickets.filter((t) => !t.archived && t.status === status).map((t) => renderTicketCard(t, membersByUid, agingSettings)).join('') || '<p class="panel-lead">Sin tickets</p>'}
    </div>`).join('')}</div>`;
}

export function renderAlertsCenter(tickets, membersByUid, agingSettings) {
  const groups = classifyAlerts(tickets);
  const labels = {
    sinResponsable: 'Sin responsable',
    sinIniciar: 'Sin iniciar',
    sinAvances: 'Sin avances',
    vencidos: 'Vencidos',
    bloqueados: 'Bloqueados',
    revisionesPendientes: 'Revisiones pendientes',
    criticos: 'Críticos'
  };
  return `<div class="alerts-panel">${Object.entries(groups).map(([key, list]) => `
    <section class="alert-group panel-card">
      <h4>${labels[key]} (${list.length})</h4>
      ${list.slice(0, 10).map((t) => renderTicketCard(t, membersByUid, agingSettings)).join('') || '<p class="panel-lead">Nada por aquí</p>'}
    </section>`).join('')}</div>`;
}

export function renderQuickTicketForm() {
  const typeOpts = TICKET_TYPES.map((t) => `<option value="${t}">${t}</option>`).join('');
  const catOpts = INITIAL_CATEGORIES.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
  const priOpts = PRIORITIES.map((p) => `<option value="${p}">${p}</option>`).join('');
  return `
    <form id="quickTicketForm" class="panel-card" style="display:grid;gap:0.75rem">
      <h3>Registrar actividad</h3>
      <label>Título<input name="title" required maxlength="120"></label>
      <label>Tipo<select name="type">${typeOpts}</select></label>
      <label>Categoría<select name="categoryId">${catOpts}</select></label>
      <label>Prioridad<select name="priority">${priOpts}</select></label>
      <label>Descripción<textarea name="description" rows="3"></textarea></label>
      <label><input type="checkbox" name="alreadyDone"> Ya se realizó (completar ahora)</label>
      <div id="quickTicketDoneFields" hidden>
        <label>Resultado<textarea name="result" rows="2"></textarea></label>
        <label>Fecha de ejecución<input type="date" name="executionDate"></label>
      </div>
      <div class="form-actions">
        <button type="submit" class="btn btn-primary">Guardar</button>
        <button type="button" class="btn btn-ghost" id="quickTicketCancel">Cancelar</button>
      </div>
    </form>
  `;
}

export function filterSortTickets(tickets, {
  memberUid,
  categoryId,
  status,
  priority,
  bitacoraId,
  mineUid,
  sort = 'inactivity'
} = {}) {
  let list = (tickets || []).filter((t) => !t.archived);
  if (memberUid) {
    list = list.filter((t) => t.assigneeUid === memberUid || (t.executorUids || []).includes(memberUid) || t.createdByUid === memberUid);
  }
  if (mineUid) {
    list = list.filter((t) => t.assigneeUid === mineUid || (t.executorUids || []).includes(mineUid) || t.createdByUid === mineUid);
  }
  if (categoryId) list = list.filter((t) => t.categoryId === categoryId);
  if (status) list = list.filter((t) => t.status === status);
  if (priority) list = list.filter((t) => t.priority === priority);
  if (bitacoraId) list = list.filter((t) => t.bitacoraId === bitacoraId);

  const score = (t) => {
    const s = agingSnapshot(t);
    if (sort === 'age') return -(s.ageDays || 0);
    if (sort === 'priority') return -PRIORITIES.indexOf(t.priority || 'media');
    if (sort === 'due') return s.daysUntilDue == null ? 9999 : s.daysUntilDue;
    return -(s.inactivityDays || 0);
  };
  return list.sort((a, b) => score(a) - score(b));
}

export function renderTimeline(events, membersByUid = {}) {
  if (!events?.length) return '<p class="panel-lead">Sin eventos</p>';
  return `<ol class="timeline">${events.map((e) => {
    const who = membersByUid[e.actorUid]?.displayName || e.actorUid || 'sistema';
    return `<li>
      <strong>${escapeHtml(e.type)}</strong>
      <div style="color:var(--text-muted);font-size:0.85rem">${escapeHtml(who)}</div>
      <div style="font-size:0.85rem">${escapeHtml(JSON.stringify(e.payload || {}))}</div>
    </li>`;
  }).join('')}</ol>`;
}

export { OPEN_STATUSES, STATUS_LABELS };
