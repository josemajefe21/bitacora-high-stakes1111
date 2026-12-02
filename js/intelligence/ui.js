import { escapeHtml, escapeAttr } from '../core/escape.js';

const MODULE_LABEL = {
  tickets: 'Tickets / operaciones',
  tecnico: 'Registros técnicos',
  agenda: 'Agenda',
  excluido: 'Excluido (financiero)',
  incierto: 'Pendiente de confirmar'
};

const TYPE_LABEL = {
  create_technical_entry: 'Registro técnico',
  create_ticket: 'Nuevo ticket',
  update_ticket: 'Actualizar ticket',
  add_progress: 'Avance en ticket',
  complete_ticket: 'Completar ticket',
  reopen_ticket: 'Reabrir ticket',
  register_activity: 'Actividad realizada',
  create_agenda_event: 'Evento de agenda',
  update_plan: 'Planificación',
  register_participation: 'Participación',
  exclude_financial: 'Exclusión financiera',
  needs_confirmation: 'Requiere confirmación'
};

export function renderSmartRegisterShell({
  workspaceId,
  userLabel,
  executionDate,
  engineNote
} = {}) {
  return `
    <section class="panel-card smart-register" id="smartRegisterPanel" aria-label="Registro inteligente">
      <div class="ops-toolbar">
        <div>
          <h2 style="margin:0">Registro inteligente</h2>
          <p class="panel-lead" style="margin:0.35rem 0 0">Escribí el día en lenguaje natural. El sistema propone acciones reales; vos confirmás. Institución: <strong>${escapeHtml(workspaceId || '—')}</strong> · Autor: <strong>${escapeHtml(userLabel || '—')}</strong></p>
        </div>
      </div>
      <p class="panel-lead" id="smartEngineNote">${escapeHtml(engineNote || '')}</p>
      <form id="smartRegisterForm" class="smart-register-form">
        <label>Fecha del registro
          <input type="date" name="executionDate" id="smartRegisterDate" value="${escapeAttr(executionDate || '')}" required>
        </label>
        <label>Texto libre del día
          <textarea id="smartRegisterText" name="notes" rows="12" placeholder="Pegá o escribí todo lo que pasó hoy, sin ordenar…" required></textarea>
        </label>
        <div class="form-actions" style="flex-wrap:wrap">
          <button type="button" class="btn btn-secondary" id="smartInterpretBtn">Interpretar registro</button>
          <button type="button" class="btn btn-primary" id="smartConfirmBtn" disabled>Confirmar y registrar</button>
        </div>
      </form>
      <div id="smartPreview" class="smart-preview" hidden></div>
    </section>
  `;
}

export function renderSmartPreview(interpretation, members = []) {
  if (!interpretation) return '<p class="panel-lead">Sin interpretación.</p>';
  const actions = interpretation.actions || [];
  const byModule = {};
  for (const a of actions) {
    const m = a.module || 'tickets';
    if (!byModule[m]) byModule[m] = [];
    byModule[m].push(a);
  }

  const memberOpts = members.map((m) =>
    `<option value="${escapeAttr(m.uid)}">${escapeHtml(m.displayName || m.username || m.uid)}</option>`
  ).join('');

  return `
    <div class="smart-preview-head">
      <p class="panel-lead" style="margin:0">${escapeHtml(interpretation.engineLabel || interpretation.engine || '')}</p>
      ${interpretation.financialNotice ? `<p class="smart-warn">${escapeHtml(interpretation.financialNotice)}</p>` : ''}
      ${interpretation.uncertainties?.length ? `<p class="smart-warn">Incertidumbres: ${escapeHtml(interpretation.uncertainties.slice(0, 6).join(' · '))}</p>` : ''}
      <p class="panel-lead">${actions.filter((a) => a.enabled !== false).length} acciones propuestas · desmarcá lo que no quieras guardar</p>
    </div>
    ${Object.entries(byModule).map(([mod, list]) => `
      <section class="smart-module">
        <h3>${escapeHtml(MODULE_LABEL[mod] || mod)}</h3>
        ${list.map((a) => renderActionCard(a, memberOpts)).join('')}
      </section>
    `).join('') || '<p class="panel-lead">No se detectaron acciones.</p>'}
  `;
}

function renderActionCard(action, memberOpts) {
  const conf = Math.round((action.confidence || 0) * 100);
  return `
    <article class="smart-action" data-action-id="${escapeAttr(action.id)}">
      <label class="smart-action-enable">
        <input type="checkbox" data-enable ${action.enabled === false ? '' : 'checked'} ${action.type === 'exclude_financial' ? 'disabled' : ''}>
        <span>
          <strong>${escapeHtml(TYPE_LABEL[action.type] || action.type)}</strong>
          · ${escapeHtml(action.status || '')}
          · confianza ${conf}%
        </span>
      </label>
      <label>Título<input type="text" data-field="title" value="${escapeAttr(action.title || '')}" maxlength="160"></label>
      <label>Descripción<textarea data-field="description" rows="3">${escapeHtml(action.description || '')}</textarea></label>
      <div class="ops-filters">
        <span>Cat: ${escapeHtml(action.categoryId || '')}</span>
        ${action.relatedTicketId ? `<span>Ticket: ${escapeHtml(action.relatedTicketId)}</span>` : ''}
        ${action.sector ? `<span>Sector: ${escapeHtml(action.sector)}</span>` : ''}
        ${action.dueDate ? `<span>Fecha: ${escapeHtml(action.dueDate)}</span>` : ''}
      </div>
      ${action.participantsPending ? `
        <label>Participantes (opcional)
          <select data-field="collaboratorUids" multiple size="3">${memberOpts}</select>
        </label>` : ''}
      ${action.uncertainties?.length ? `<p class="smart-warn">${escapeHtml(action.uncertainties.join(' · '))}</p>` : ''}
      ${action.sourceSnippet ? `<pre class="work-log-text">${escapeHtml(action.sourceSnippet)}</pre>` : ''}
    </article>
  `;
}

export function readPreviewEdits(root, actions) {
  if (!root) return actions;
  return (actions || []).map((a) => {
    const card = root.querySelector(`[data-action-id="${CSS.escape(a.id)}"]`);
    if (!card) return a;
    const enabled = card.querySelector('[data-enable]')?.checked !== false;
    const title = card.querySelector('[data-field="title"]')?.value ?? a.title;
    const description = card.querySelector('[data-field="description"]')?.value ?? a.description;
    const collabSelect = card.querySelector('[data-field="collaboratorUids"]');
    const collaboratorUids = collabSelect
      ? [...collabSelect.selectedOptions].map((o) => o.value)
      : a.collaboratorUids;
    return {
      ...a,
      enabled: a.type === 'exclude_financial' ? false : enabled,
      title,
      description,
      collaboratorUids,
      participantsPending: collaboratorUids?.length ? false : a.participantsPending
    };
  });
}
