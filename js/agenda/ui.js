import { escapeHtml, escapeAttr } from '../core/escape.js';
import { calendarDate, addCalendarDays, parseLocalDate } from '../core/dates.js';
import { COLLECTIVE_COLOR } from '../identity/usernames.js';
import { classifyDayEvents } from './events.js';
import { AGENDA_CATEGORIES, WORK_MODES } from './constants.js';

const STATUS_LABEL = {
  planificado: 'Planificado',
  confirmado: 'Confirmado',
  en_curso: 'En curso',
  realizado: 'Realizado',
  cancelado: 'Cancelado',
  reprogramado: 'Reprogramado'
};

export function memberColor(membersByUid, uid) {
  return membersByUid[uid]?.color || '#647067';
}

export function eventColor(event, membersByUid) {
  if (event.colorOverride) return event.colorOverride;
  if (event.kind === 'colectiva') return COLLECTIVE_COLOR;
  return memberColor(membersByUid, event.organizerUid || event.createdByUid);
}

export function renderMonthGrid(year, month /* 0-11 */, events, membersByUid, selectedDate) {
  const first = new Date(year, month, 1);
  const startPad = first.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < startPad; i++) cells.push('<div class="agenda-cell is-pad"></div>');
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const dayEvents = events.filter((e) => e.scheduledDate === iso || e.executionDate === iso);
    const dots = dayEvents.slice(0, 4).map((e) =>
      `<span class="agenda-dot" style="background:${escapeAttr(eventColor(e, membersByUid))}" title="${escapeAttr(e.title)}"></span>`
    ).join('');
    const sel = selectedDate === iso ? ' is-selected' : '';
    cells.push(`<button type="button" class="agenda-cell${sel}" data-date="${iso}">
      <span class="agenda-daynum">${d}</span>
      <span class="agenda-dots">${dots}</span>
    </button>`);
  }
  return `<div class="agenda-month">${cells.join('')}</div>`;
}

export function renderWeekStrip(weekStartIso, events, membersByUid, uidFilter) {
  const days = [];
  for (let i = 0; i < 7; i++) {
    const iso = addCalendarDays(weekStartIso, i);
    let dayEvents = events.filter((e) => e.scheduledDate === iso);
    if (uidFilter) {
      dayEvents = dayEvents.filter((e) =>
        e.organizerUid === uidFilter
        || (e.invitedUids || []).includes(uidFilter)
        || (e.actualParticipantUids || []).includes(uidFilter)
      );
    }
    days.push(`<div class="agenda-week-day" data-date="${iso}">
      <h4>${escapeHtml(iso)}</h4>
      ${dayEvents.map((e) => renderEventChip(e, membersByUid)).join('') || '<p class="panel-lead">—</p>'}
    </div>`);
  }
  return `<div class="agenda-week">${days.join('')}</div>`;
}

export function renderEventChip(event, membersByUid) {
  const color = eventColor(event, membersByUid);
  return `<article class="agenda-chip" data-event-id="${escapeAttr(event.id)}" style="border-left:4px solid ${escapeAttr(color)}">
    <strong>${escapeHtml(event.title)}</strong>
    <span>${escapeHtml(STATUS_LABEL[event.status] || event.status)}</span>
    ${event.scheduledTime ? `<span>${escapeHtml(event.scheduledTime)}</span>` : '<span>Día completo</span>'}
    <span>${event.kind === 'colectiva' ? 'Colectiva' : 'Individual'}</span>
  </article>`;
}

export function renderDayDetail(overview, membersByUid) {
  const name = (uid) => escapeHtml(membersByUid[uid]?.displayName || membersByUid[uid]?.username || uid);
  return `
    <div class="ops-metrics">
      <div class="ops-metric"><strong>${overview.membersWithPlan.length}</strong><span>Con planificación</span></div>
      <div class="ops-metric"><strong>${overview.physicalPresence.length}</strong><span>Presencia física</span></div>
      <div class="ops-metric"><strong>${overview.remoteOrExternal.length}</strong><span>Externo/remoto</span></div>
      <div class="ops-metric"><strong>${overview.collectiveEvents.length}</strong><span>Actividades conjuntas*</span></div>
      <div class="ops-metric"><strong>${overview.ticketsCreated.length}</strong><span>Tickets creados</span></div>
      <div class="ops-metric"><strong>${overview.ticketsResolved.length}</strong><span>Tickets resueltos</span></div>
      <div class="ops-metric"><strong>${overview.plannedNotDone.length}</strong><span>Planificadas sin ejecución</span></div>
    </div>
    <p class="panel-lead">* Cada actividad conjunta cuenta una sola vez. ${escapeHtml(overview.note)}</p>
    <h4>Presencia física</h4>
    <p>${overview.physicalPresence.map(name).join(', ') || '—'}</p>
    <h4>Eventos del día</h4>
    <div class="alerts-panel">${[...overview.individualEvents, ...overview.collectiveEvents].map((e) => renderEventChip(e, membersByUid)).join('') || '<p class="panel-lead">Sin eventos</p>'}</div>
  `;
}

export function renderAgendaForm(members) {
  const memberOpts = members.map((m) =>
    `<option value="${escapeAttr(m.uid)}">${escapeHtml(m.displayName || m.username || m.uid)}</option>`
  ).join('');
  const catOpts = AGENDA_CATEGORIES.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
  const modeOpts = WORK_MODES.map((m) => `<option value="${m}">${m}</option>`).join('');
  return `
    <form id="agendaEventForm" class="panel-card" style="display:grid;gap:0.75rem">
      <h3>Nueva actividad</h3>
      <label>Título<input name="title" required maxlength="120"></label>
      <label>Descripción<textarea name="description" rows="2"></textarea></label>
      <label>Categoría<select name="categoryId">${catOpts}</select></label>
      <label>Modalidad<select name="workMode">${modeOpts}</select></label>
      <label>Fecha<input type="date" name="scheduledDate" required></label>
      <label>Hora (opcional)<input type="time" name="scheduledTime"></label>
      <label>Ubicación<input name="location" maxlength="120"></label>
      <label>Invitar integrantes<select name="invitedUids" multiple size="4">${memberOpts}</select></label>
      <label>Recordatorios
        <select name="reminders" multiple size="3">
          <option value="week">Una semana antes</option>
          <option value="day" selected>Un día antes</option>
          <option value="hour">Una hora antes</option>
        </select>
      </label>
      <div class="form-actions">
        <button type="submit" class="btn btn-primary">Guardar</button>
        <button type="button" class="btn btn-ghost" id="agendaFormCancel">Cancelar</button>
      </div>
    </form>
  `;
}

export function renderPlanningStats(events, members) {
  const done = events.filter((e) => e.status === 'realizado');
  const planned = events.filter((e) => e.status === 'planificado');
  const rescheduled = events.filter((e) => e.status === 'reprogramado');
  const collective = events.filter((e) => e.kind === 'colectiva');
  return `
    <div class="ops-metrics">
      <div class="ops-metric"><strong>${planned.length}</strong><span>Planificadas</span></div>
      <div class="ops-metric"><strong>${done.length}</strong><span>Realizadas</span></div>
      <div class="ops-metric"><strong>${rescheduled.length}</strong><span>Reprogramadas</span></div>
      <div class="ops-metric"><strong>${collective.length}</strong><span>Conjuntas (únicas)</span></div>
    </div>
    <p class="panel-lead">Sin medición de horas laborales. Las diferencias de participación no son indicadores de rendimiento.</p>
  `;
}

export function weekStartSunday(base = new Date()) {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  d.setDate(d.getDate() - d.getDay());
  return calendarDate(d);
}
