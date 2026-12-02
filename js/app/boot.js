/**
 * Collaborative workspace + agenda boot — ES module alongside legacy inline script.
 */
import { registerBridge, showToast, setSyncStatus } from '../core/appBridge.js';
import { escapeHtml } from '../core/escape.js';
import { endSession, releaseListeners } from '../core/session.js';
import { calendarDate } from '../core/dates.js';
import { ensureWorkspace, listMembers, getMembership } from '../workspaces/service.js';
import { WORKSPACE_ID_CANNAVITAL } from '../workspaces/constants.js';
import { inviteByUsername, respondInvitation, unlinkMember } from '../workspaces/invitations.js';
import { listInstitutionalBitacoras, incorporatePersonalBitacora } from '../workspaces/institutionalBitacora.js';
import { claimUsername, lookupUsername, updateProfile, MEMBER_COLORS } from '../identity/usernames.js';
import { createTicket, listTickets } from '../tickets/service.js';
import {
  renderOpsMetrics,
  renderTicketCard,
  renderKanban,
  renderAlertsCenter,
  renderQuickTicketForm,
  renderShiftNotesPreview,
  renderWorkLogTable,
  filterSortTickets
} from '../tickets/ui.js';
import { previewShiftNotes } from '../parsers/shiftNotes.js';
import { computeTeamStats, dueDateCompliance } from '../analytics/teamStats.js';
import { generateDueOccurrences, listTemplates } from '../team/recurring.js';
import {
  exportTickets,
  exportTeamStats,
  exportWorkspaceBackup,
  exportLegacyBitacoraJson,
  exportTechnicalBitacora
} from '../exports/workspaceExport.js';
import {
  createAgendaEvent,
  listEvents,
  listenEvents,
  respondToEvent,
  completeEvent,
  rescheduleEvent,
  generateRecurringOccurrences
} from '../agenda/events.js';
import { listPlansInRange, upsertDailyPlan, planWholeWeek, copyWeekPlan, getDayOverview } from '../agenda/dailyPlans.js';
import {
  renderMonthGrid,
  renderWeekStrip,
  renderDayDetail,
  renderAgendaForm,
  renderPlanningStats,
  weekStartSunday,
  renderEventChip
} from '../agenda/ui.js';
import { ticketCalendarMarkers, eventFromTicket, ticketFromEvent } from '../agenda/integration.js';
import {
  listNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  dueReminders,
  createNotification
} from '../notifications/service.js';

const state = {
  workspace: null,
  workspaceId: WORKSPACE_ID_CANNAVITAL,
  members: [],
  tickets: [],
  events: [],
  plans: [],
  notifications: [],
  agingSettings: null,
  membership: null,
  agendaView: 'month',
  agendaDate: calendarDate(),
  agendaWeekStart: weekStartSunday(),
  eventsUnsub: null
};

function membersByUid() {
  const map = {};
  for (const m of state.members) map[m.uid] = m;
  return map;
}

function db() { return window.db; }
function firebaseNs() { return window.firebase; }
function currentUser() { return window.currentUser || window.auth?.currentUser || null; }

export async function initCollaborativeApp() {
  registerBridge({
    getCurrentUser: () => currentUser(),
    getSelectedBitacora: () => window.selectedBitacora,
    getUserBitacoras: () => window.userBitacoras || [],
    getSelectedStage: () => window.selectedStage || 'vege',
    getWorkspace: () => state.workspace,
    getMembers: () => state.members,
    showToast: (msg) => {
      if (typeof window.showToast === 'function') window.showToast(msg);
      else console.log(msg);
    },
    setSyncStatus: (status) => {
      const el = document.getElementById('syncIndicator');
      if (el) {
        el.dataset.state = status;
        el.textContent = status === 'synced' ? 'Sincronizado' : status === 'pending' ? 'Guardando…' : status === 'error' ? 'Error de sync' : '';
      }
    }
  });

  wireNavigation();
  wireFab();
  exposeGlobals();
  updateInstitutionSelector();
}

function wireNavigation() {
  document.querySelectorAll('[data-nav="operaciones"], [data-nav="equipo"], [data-nav="alertas"], [data-nav="agenda"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const view = btn.getAttribute('data-nav');
      if (typeof window.setAppView === 'function') window.setAppView(view);
      refreshView(view);
    });
  });
}

function wireFab() {
  document.getElementById('quickTicketFab')?.addEventListener('click', () => openQuickTicketModal());
}

function exposeGlobals() {
  window.BHS = {
    ensureCannaVitalWorkspace,
    switchInstitution,
    refreshOperations,
    refreshTeam,
    refreshAlerts,
    refreshAgenda,
    refreshNotifications,
    openQuickTicketModal,
    openAgendaForm,
    migrateSelectedBitacora,
    inviteMember,
    acceptInvite,
    rejectInvite,
    setUsername,
    exportOpsTickets,
    exportTeam,
    exportWsBackup,
    exportTechnical,
    onSecureLogout,
    planMyWeek,
    copyLastWeek,
    state
  };
}

function updateInstitutionSelector() {
  const sel = document.getElementById('institutionSelect');
  if (!sel) return;
  sel.innerHTML = `<option value="${WORKSPACE_ID_CANNAVITAL}">CannaVital</option>`;
  sel.value = state.workspaceId;
  sel.onchange = () => switchInstitution(sel.value);
}

export async function switchInstitution(workspaceId) {
  if (state.eventsUnsub) {
    try { state.eventsUnsub(); } catch (_) { /* */ }
    state.eventsUnsub = null;
  }
  releaseListeners();
  state.workspaceId = workspaceId || WORKSPACE_ID_CANNAVITAL;
  state.workspace = null;
  state.events = [];
  state.tickets = [];
  await ensureCannaVitalWorkspace();
  showToast(`Institución activa: ${state.workspaceId}`);
}

export async function ensureCannaVitalWorkspace() {
  const user = currentUser();
  if (!user) throw new Error('Sin sesión');
  setSyncStatus('pending');
  try {
    state.workspace = await ensureWorkspace(db(), firebaseNs(), {
      workspaceId: state.workspaceId,
      name: state.workspaceId === WORKSPACE_ID_CANNAVITAL ? 'CannaVital' : state.workspaceId,
      actor: user
    });
    state.membership = await getMembership(db(), state.workspaceId, user.uid);
    state.members = await listMembers(db(), state.workspaceId);
    // Assign stable colors if missing
    state.members = state.members.map((m, i) => ({
      ...m,
      color: m.color || MEMBER_COLORS[i % MEMBER_COLORS.length]
    }));
    const agingSnap = await db().collection('workspaces').doc(state.workspaceId)
      .collection('settings').doc('aging').get();
    state.agingSettings = agingSnap.exists ? agingSnap.data() : null;
    state.tickets = await listTickets(db(), state.workspaceId);
    state.events = await listEvents(db(), state.workspaceId);
    state.eventsUnsub = listenEvents(db(), state.workspaceId, (list) => {
      state.events = list;
      if (document.body.dataset.appView === 'agenda') refreshAgenda();
    });
    try {
      const templates = await listTemplates(db(), state.workspaceId);
      await generateDueOccurrences(db(), firebaseNs(), state.workspaceId, templates, user);
      const recSnap = await db().collection('workspaces').doc(state.workspaceId).collection('recurrences').get();
      for (const doc of recSnap.docs) {
        await generateRecurringOccurrences(db(), firebaseNs(), state.workspaceId, { id: doc.id, ...doc.data() }, user);
      }
    } catch (err) {
      console.warn('Recurrentes:', err);
    }
    await refreshNotifications();
    const reminders = dueReminders(state.events);
    for (const r of reminders.slice(0, 5)) {
      await createNotification(db(), firebaseNs(), user.uid, {
        type: 'reminder',
        title: `Recordatorio: ${r.title}`,
        body: `Actividad próxima (${r.reminder})`,
        workspaceId: state.workspaceId,
        eventId: r.eventId
      });
    }
    setSyncStatus('synced');
    updateInstitutionSelector();
    return state.workspace;
  } catch (err) {
    setSyncStatus('error');
    throw err;
  }
}

async function refreshView(view) {
  try {
    if (!state.workspace) await ensureCannaVitalWorkspace();
    if (view === 'operaciones') refreshOperations();
    if (view === 'equipo') refreshTeam();
    if (view === 'alertas') refreshAlerts();
    if (view === 'agenda') refreshAgenda();
  } catch (err) {
    showToast(err.message || 'No se pudo cargar el workspace');
  }
}

export function refreshOperations() {
  const metrics = document.getElementById('opsMetrics');
  const list = document.getElementById('opsTicketList');
  const workLog = document.getElementById('opsWorkLog');
  const kanban = document.getElementById('opsKanban');
  const todayBox = document.getElementById('opsAgendaToday');
  if (!metrics || !list) return;
  const filtered = filterSortTickets(state.tickets, readOpsFilters());
  metrics.innerHTML = renderOpsMetrics(state.tickets);
  if (workLog) workLog.innerHTML = renderWorkLogTable(filtered, membersByUid());
  list.innerHTML = filtered.map((t) => renderTicketCard(t, membersByUid(), state.agingSettings)).join('') || '<p class="panel-lead">Sin tickets</p>';
  if (kanban) kanban.innerHTML = renderKanban(filtered, membersByUid(), state.agingSettings);
  if (todayBox) {
    const today = calendarDate();
    const tomorrow = state.events.filter((e) => e.scheduledDate > today).sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate)).slice(0, 5);
    const todayEvents = state.events.filter((e) => e.scheduledDate === today);
    const pendingConfirm = state.events.filter((e) => (e.invitedUids || []).some((u) => !(e.confirmedUids || []).includes(u)) && e.status === 'planificado');
    todayBox.innerHTML = `
      <h3>Agenda en operaciones</h3>
      ${renderPlanningStats(state.events, state.members)}
      <h4>Hoy</h4>${todayEvents.map((e) => renderEventChip(e, membersByUid())).join('') || '<p class="panel-lead">Sin actividades</p>'}
      <h4>Próximas</h4>${tomorrow.map((e) => renderEventChip(e, membersByUid())).join('') || '<p class="panel-lead">—</p>'}
      <h4>Pendientes de confirmar</h4><p>${pendingConfirm.length}</p>
    `;
  }
}

function readOpsFilters() {
  return {
    categoryId: document.getElementById('opsFilterCategory')?.value || '',
    status: document.getElementById('opsFilterStatus')?.value || '',
    priority: document.getElementById('opsFilterPriority')?.value || '',
    sort: document.getElementById('opsSort')?.value || 'inactivity',
    mineUid: document.getElementById('opsOnlyMine')?.checked ? currentUser()?.uid : '',
    memberUid: document.getElementById('opsFilterMember')?.value || ''
  };
}

export function refreshTeam() {
  const root = document.getElementById('teamPanelBody');
  if (!root) return;
  const stats = computeTeamStats(state.tickets, state.members);
  const compliance = dueDateCompliance(state.tickets);
  root.innerHTML = `
    <div class="ops-metrics">
      <div class="ops-metric"><strong>${stats.collective.ticketsOpen}</strong><span>Abiertos (colectivo)</span></div>
      <div class="ops-metric"><strong>${stats.collective.ticketsCompleted}</strong><span>Completados</span></div>
      <div class="ops-metric"><strong>${stats.collective.medianResolutionDays ?? '—'}</strong><span>Mediana días hasta resolución*</span></div>
      <div class="ops-metric"><strong>${compliance.rate == null ? '—' : Math.round(compliance.rate * 100) + '%'}</strong><span>Cumplimiento de fechas</span></div>
    </div>
    <p class="panel-lead">* Duración cronológica, no horas trabajadas. ${escapeHtml(stats.disclaimer)}</p>
    <div class="form-actions" style="margin:1rem 0">
      <input id="inviteUsernameInput" placeholder="@usuario" />
      <button type="button" class="btn btn-secondary" onclick="window.BHS.inviteMember()">Invitar</button>
      <input id="claimUsernameInput" placeholder="Elegir mi @usuario" />
      <button type="button" class="btn btn-ghost" onclick="window.BHS.setUsername()">Guardar usuario</button>
    </div>
    <div class="team-grid">${stats.individuals.map((p) => {
      const m = state.members.find((x) => x.uid === p.uid) || {};
      return `<article class="panel-card">
        <h3><span class="agenda-dot" style="background:${escapeHtml(m.color || '#647067')}"></span> ${escapeHtml(p.displayName)}</h3>
        <p>${escapeHtml(m.username || '')}</p>
        <p>Creados: ${p.created} · Ejecutados: ${p.executed} · Completados: ${p.completed}</p>
        <p>Asignados: ${p.assigned} · Colaboraciones: ${p.collaborations}</p>
        <p>Pendientes: ${p.pendingAssigned}</p>
        <p>Mediana resolución: ${p.medianResolutionDays ?? '—'} días</p>
      </article>`;
    }).join('')}</div>
  `;
}

export function refreshAlerts() {
  const root = document.getElementById('alertsPanelBody');
  if (!root) return;
  root.innerHTML = renderAlertsCenter(state.tickets, membersByUid(), state.agingSettings);
}

export async function refreshAgenda() {
  const root = document.getElementById('agendaPanelBody');
  if (!root) return;
  if (!state.workspace) await ensureCannaVitalWorkspace();
  const mode = document.getElementById('agendaMode')?.value || state.agendaView;
  state.agendaView = mode;
  const uid = currentUser()?.uid;
  const onlyMine = document.getElementById('agendaOnlyMine')?.checked;
  const markers = ticketCalendarMarkers(state.tickets);
  const combined = [...state.events, ...markers];

  let body = '';
  if (mode === 'month') {
    const d = new Date(state.agendaDate + 'T12:00:00');
    body = renderMonthGrid(d.getFullYear(), d.getMonth(), combined, membersByUid(), state.agendaDate);
  } else if (mode === 'week' || mode === 'team') {
    body = renderWeekStrip(state.agendaWeekStart, combined, membersByUid(), mode === 'mine' || onlyMine ? uid : null);
  } else if (mode === 'mine') {
    body = renderWeekStrip(state.agendaWeekStart, combined, membersByUid(), uid);
  } else if (mode === 'day') {
    const from = state.agendaDate;
    state.plans = await listPlansInRange(db(), state.workspaceId, from, from);
    const overview = await getDayOverview(db(), state.workspaceId, from, {
      events: state.events,
      tickets: state.tickets,
      plans: state.plans,
      members: state.members
    });
    body = renderDayDetail(overview, membersByUid());
  } else if (mode === 'history') {
    const done = state.events.filter((e) => e.status === 'realizado').slice(-30).reverse();
    body = done.map((e) => renderEventChip(e, membersByUid())).join('') || '<p class="panel-lead">Sin historial</p>';
  } else if (mode === 'upcoming') {
    const today = calendarDate();
    const upcoming = state.events
      .filter((e) => e.kind === 'colectiva' && e.scheduledDate >= today && e.status !== 'cancelado')
      .slice(0, 20);
    body = upcoming.map((e) => renderEventChip(e, membersByUid())).join('') || '<p class="panel-lead">Sin próximas conjuntas</p>';
  }

  root.innerHTML = body;
  root.querySelectorAll('[data-date]').forEach((el) => {
    el.addEventListener('click', () => {
      state.agendaDate = el.getAttribute('data-date');
      const modeEl = document.getElementById('agendaMode');
      if (modeEl) modeEl.value = 'day';
      refreshAgenda();
    });
  });
}

export async function refreshNotifications() {
  const user = currentUser();
  if (!user) return;
  state.notifications = await listNotifications(db(), user.uid);
  const list = document.getElementById('userNotificationsList');
  const badge = document.getElementById('userNotifBadge');
  const unread = state.notifications.filter((n) => !n.read).length;
  if (badge) {
    badge.hidden = unread === 0;
    badge.textContent = String(unread);
  }
  if (list) {
    list.innerHTML = state.notifications.slice(0, 30).map((n) => `
      <button type="button" class="notice-item" data-nid="${escapeHtml(n.id)}">
        <strong>${escapeHtml(n.title)}</strong>
        <span>${escapeHtml(n.body || '')}</span>
      </button>
    `).join('') || '<p class="panel-lead">Sin notificaciones</p>';
    list.querySelectorAll('[data-nid]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await markNotificationRead(db(), user.uid, btn.getAttribute('data-nid'));
        await refreshNotifications();
      });
    });
  }
}

export function openAgendaForm() {
  const modal = document.getElementById('agendaEventModal');
  const body = document.getElementById('agendaEventModalBody');
  if (!modal || !body) return;
  body.innerHTML = renderAgendaForm(state.members);
  modal.hidden = false;
  document.getElementById('agendaFormCancel').onclick = () => { modal.hidden = true; };
  document.getElementById('agendaEventForm').onsubmit = async (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    const invited = fd.getAll('invitedUids');
    const reminders = fd.getAll('reminders');
    try {
      if (!state.workspace) await ensureCannaVitalWorkspace();
      await createAgendaEvent(db(), firebaseNs(), state.workspaceId, {
        title: String(fd.get('title') || ''),
        description: String(fd.get('description') || ''),
        categoryId: String(fd.get('categoryId') || 'general'),
        workMode: String(fd.get('workMode') || 'presencial'),
        scheduledDate: String(fd.get('scheduledDate') || ''),
        scheduledTime: String(fd.get('scheduledTime') || '') || null,
        location: String(fd.get('location') || '') || null,
        invitedUids: invited,
        reminders,
        kind: invited.length ? 'colectiva' : 'individual'
      }, currentUser());
      state.events = await listEvents(db(), state.workspaceId);
      modal.hidden = true;
      showToast('Actividad guardada');
      refreshAgenda();
    } catch (err) {
      showToast(err.message || 'No se pudo guardar');
    }
  };
}

export function openQuickTicketModal() {
  const modal = document.getElementById('quickTicketModal');
  const body = document.getElementById('quickTicketModalBody');
  if (!modal || !body) return;
  // Diario operativo: sin bitácora técnica, sin vege/flora
  ensureCannaVitalWorkspace().catch(() => {});
  body.innerHTML = `
    <div class="form-actions" style="margin-bottom:0.75rem;display:flex;gap:0.5rem;flex-wrap:wrap">
      <button type="button" class="btn btn-secondary btn-sm" id="switchToAgendaFromQuick">Programar en Agenda</button>
    </div>
    ${renderQuickTicketForm()}
  `;
  modal.hidden = false;

  const today = calendarDate();
  const dateInput = document.getElementById('shiftNotesDate');
  if (dateInput && !dateInput.value) dateInput.value = today;
  const manualDate = document.querySelector('#quickTicketForm [name="executionDate"]');
  if (manualDate && !manualDate.value) manualDate.value = today;

  document.getElementById('switchToAgendaFromQuick')?.addEventListener('click', () => {
    modal.hidden = true;
    if (typeof window.setAppView === 'function') window.setAppView('agenda');
    openAgendaForm();
  });
  document.getElementById('quickTicketCancel').onclick = () => { modal.hidden = true; };

  const previewBox = document.getElementById('shiftNotesPreview');
  const refreshPreview = () => {
    const notes = document.getElementById('shiftNotesText')?.value || '';
    const executionDate = document.getElementById('shiftNotesDate')?.value || today;
    const { preview } = previewShiftNotes(notes, { executionDate });
    if (!previewBox) return;
    previewBox.hidden = !notes.trim();
    previewBox.innerHTML = renderShiftNotesPreview(preview);
    return preview;
  };
  document.getElementById('shiftNotesPreviewBtn')?.addEventListener('click', () => {
    const preview = refreshPreview();
    if (!preview?.length) showToast('Escribí o pegá las notas de la jornada');
  });

  document.getElementById('shiftNotesForm')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const notes = document.getElementById('shiftNotesText')?.value || '';
    const executionDate = document.getElementById('shiftNotesDate')?.value || today;
    const { preview } = previewShiftNotes(notes, { executionDate });
    if (!preview.length) {
      showToast('Escribí o pegá las notas de la jornada');
      return;
    }
    refreshPreview();
    try {
      if (!state.workspace) await ensureCannaVitalWorkspace();
      setSyncStatus('pending');
      const actor = currentUser();
      for (const item of preview) {
        await createTicket(db(), firebaseNs(), state.workspaceId, {
          title: item.title,
          description: item.description,
          type: item.type,
          categoryId: item.categoryId,
          priority: item.priority,
          status: item.status,
          result: item.result,
          executionDate: item.executionDate,
          executorUids: item.status === 'completado' ? [actor.uid] : []
        }, actor);
      }
      state.tickets = await listTickets(db(), state.workspaceId);
      setSyncStatus('synced');
      modal.hidden = true;
      showToast(`Jornada registrada: ${preview.length} ticket${preview.length === 1 ? '' : 's'}`);
      if (typeof window.setAppView === 'function') window.setAppView('operaciones');
      refreshOperations();
    } catch (err) {
      setSyncStatus('error');
      showToast(err.message || 'No se pudo generar el reporte');
    }
  });

  const form = document.getElementById('quickTicketForm');
  if (!form) return;
  const done = form.querySelector('[name="alreadyDone"]');
  const doneFields = document.getElementById('quickTicketDoneFields');
  done?.addEventListener('change', () => {
    if (doneFields) doneFields.hidden = !done.checked;
  });
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const fd = new FormData(form);
    const already = fd.get('alreadyDone') === 'on';
    try {
      if (!state.workspace) await ensureCannaVitalWorkspace();
      setSyncStatus('pending');
      await createTicket(db(), firebaseNs(), state.workspaceId, {
        title: String(fd.get('title') || ''),
        description: String(fd.get('description') || ''),
        type: already ? 'actividad_realizada' : String(fd.get('type') || 'tarea'),
        categoryId: String(fd.get('categoryId') || 'general'),
        priority: String(fd.get('priority') || 'media'),
        status: already ? 'completado' : 'pendiente',
        result: already ? String(fd.get('result') || '') : null,
        executionDate: already ? String(fd.get('executionDate') || '') || null : null,
        executorUids: already ? [currentUser().uid] : []
      }, currentUser());
      state.tickets = await listTickets(db(), state.workspaceId);
      setSyncStatus('synced');
      modal.hidden = true;
      showToast('Ticket guardado');
      refreshOperations();
    } catch (err) {
      setSyncStatus('error');
      showToast(err.message || 'No se pudo guardar');
    }
  };
}

export async function migrateSelectedBitacora({ dryRun = false, mode = 'copy' } = {}) {
  const bitacora = window.selectedBitacora;
  if (!bitacora) throw new Error('Seleccioná una bitácora');
  if (!state.workspace) await ensureCannaVitalWorkspace();
  return incorporatePersonalBitacora(db(), firebaseNs(), {
    workspaceId: state.workspaceId,
    personalBitacora: bitacora,
    actor: currentUser(),
    mode,
    dryRun
  });
}

export async function inviteMember() {
  const raw = document.getElementById('inviteUsernameInput')?.value;
  if (!raw) return showToast('Ingresá un @usuario');
  try {
    if (!state.workspace) await ensureCannaVitalWorkspace();
    const res = await inviteByUsername(db(), firebaseNs(), state.workspaceId, raw, currentUser());
    showToast(`Invitación enviada a ${res.toUsername}`);
  } catch (err) {
    showToast(err.message || 'No se pudo invitar');
  }
}

export async function setUsername() {
  const raw = document.getElementById('claimUsernameInput')?.value;
  if (!raw) return showToast('Ingresá un nombre de usuario');
  try {
    const name = await claimUsername(db(), firebaseNs(), currentUser().uid, raw);
    const color = MEMBER_COLORS[Math.floor(Math.random() * MEMBER_COLORS.length)];
    await updateProfile(db(), firebaseNs(), currentUser().uid, { color });
    showToast(`Usuario guardado: ${name}`);
  } catch (err) {
    showToast(err.message || 'No se pudo guardar');
  }
}

export async function acceptInvite(workspaceId, invitationId) {
  await respondInvitation(db(), firebaseNs(), workspaceId, invitationId, currentUser().uid, true);
  showToast('Invitación aceptada');
  await switchInstitution(workspaceId);
}

export async function rejectInvite(workspaceId, invitationId) {
  await respondInvitation(db(), firebaseNs(), workspaceId, invitationId, currentUser().uid, false);
  showToast('Invitación rechazada');
}

export async function planMyWeek() {
  const uid = currentUser().uid;
  await planWholeWeek(db(), firebaseNs(), state.workspaceId, uid, state.agendaWeekStart, {
    plannedWork: true,
    workMode: 'presencial',
    activities: ['Trabajo operativo']
  });
  showToast('Semana planificada (intención, no fichaje)');
}

export async function copyLastWeek() {
  const uid = currentUser().uid;
  const prev = weekStartSunday(new Date(Date.parse(state.agendaWeekStart + 'T12:00:00') - 7 * 86400000));
  await copyWeekPlan(db(), firebaseNs(), state.workspaceId, uid, prev, state.agendaWeekStart);
  showToast('Planificación copiada');
}

export async function exportOpsTickets() { exportTickets(state.tickets); }
export function exportTeam() { exportTeamStats(computeTeamStats(state.tickets, state.members)); }
export async function exportWsBackup() {
  exportWorkspaceBackup({
    workspace: state.workspace,
    members: state.members,
    tickets: state.tickets,
    categories: [],
    settings: { aging: state.agingSettings },
    bitacoras: await listInstitutionalBitacoras(db(), state.workspaceId)
  });
}
export function exportTechnical() {
  const b = window.selectedBitacora;
  if (!b) return showToast('Seleccioná una bitácora');
  if (b.entries) exportLegacyBitacoraJson(b);
  else exportTechnicalBitacora(b, []);
}

export async function onSecureLogout() {
  if (state.eventsUnsub) {
    try { state.eventsUnsub(); } catch (_) { /* */ }
  }
  await endSession({ db: db(), uid: currentUser()?.uid });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => initCollaborativeApp());
} else {
  initCollaborativeApp();
}
