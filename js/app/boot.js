/**
 * Collaborative workspace + agenda boot — ES module alongside legacy inline script.
 */
import { registerBridge, showToast, setSyncStatus } from '../core/appBridge.js';
import { escapeHtml } from '../core/escape.js';
import { endSession, releaseListeners } from '../core/session.js';
import { calendarDate } from '../core/dates.js';
import { ensureWorkspace, listMembers, getMembership } from '../workspaces/service.js';
import { WORKSPACE_ID_CANNAVITAL } from '../workspaces/constants.js';
import { inviteByUsername, respondInvitation, unlinkMember, listMyPendingInvitations } from '../workspaces/invitations.js';
import { listInstitutionalBitacoras, incorporatePersonalBitacora } from '../workspaces/institutionalBitacora.js';
import {
  listHydratedInstitutionalBitacoras,
  mergeIntoLegacyList,
  attachInstitutionalEntriesListener,
  persistLegacyEntryToInstitution
} from '../workspaces/institutionalBridge.js';
import { canAdmin, canWrite, MEMBER_STATUS } from '../workspaces/constants.js';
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
import {
  interpretSmartRegister,
  executeConfirmedActions,
  renderSmartRegisterShell,
  renderSmartPreview,
  readPreviewEdits
} from '../intelligence/index.js';

const state = {
  workspace: null,
  workspaceId: WORKSPACE_ID_CANNAVITAL,
  members: [],
  tickets: [],
  events: [],
  plans: [],
  notifications: [],
  pendingInvites: [],
  institutionalBitacoras: [],
  agingSettings: null,
  membership: null,
  agendaView: 'month',
  agendaDate: calendarDate(),
  agendaWeekStart: weekStartSunday(),
  eventsUnsub: null,
  entriesUnsub: null,
  smartInterpretation: null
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
    getSelectedStage: () => window.selectedStage || 'general',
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
  window.addEventListener('bhs:bitacora-selected', (ev) => {
    const bit = ev.detail?.bitacora || window.selectedBitacora;
    watchInstitutionalBitacora(bit);
  });
  window.addEventListener('bhs:entry-saved', (ev) => {
    persistInstitutionalEntryIfNeeded(ev.detail).catch((err) => {
      console.error(err);
      showToast(err.message || 'No se pudo sincronizar el registro institucional');
    });
  });
}

function wireNavigation() {
  document.querySelectorAll('[data-nav="operaciones"], [data-nav="equipo"], [data-nav="alertas"], [data-nav="agenda"], [data-nav="registro"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const view = btn.getAttribute('data-nav');
      if (typeof window.setAppView === 'function') window.setAppView(view);
      refreshView(view);
    });
  });
}

function wireFab() {
  document.getElementById('quickTicketFab')?.addEventListener('click', () => {
    if (typeof window.setAppView === 'function') window.setAppView('registro');
    else openSmartRegister();
  });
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
    previewMigrateSelectedBitacora,
    inviteMember,
    acceptInvite,
    rejectInvite,
    unlinkTeamMember,
    setUsername,
    respondAgendaEvent,
    exportOpsTickets,
    exportTeam,
    exportWsBackup,
    exportTechnical,
    onSecureLogout,
    planMyWeek,
    copyLastWeek,
    refreshInstitutionalBitacoras,
    openSmartRegister,
    interpretSmartRegisterFromUi,
    confirmSmartRegister,
    state
  };
}

function stopEntriesListener() {
  if (state.entriesUnsub) {
    try { state.entriesUnsub(); } catch (_) { /* */ }
    state.entriesUnsub = null;
  }
}

function watchInstitutionalBitacora(bitacora) {
  stopEntriesListener();
  if (!bitacora || (bitacora.source !== 'workspace' && !bitacora.isInstitutional)) return;
  const wid = bitacora.workspaceId || state.workspaceId;
  state.entriesUnsub = attachInstitutionalEntriesListener(db(), wid, bitacora.id, (buckets) => {
    const list = window.userBitacoras || [];
    const idx = list.findIndex((b) => b.id === bitacora.id);
    if (idx >= 0) {
      list[idx] = { ...list[idx], entries: buckets, source: 'workspace', workspaceId: wid, isInstitutional: true };
      if (window.selectedBitacora?.id === bitacora.id) {
        window.selectedBitacora = list[idx];
      }
      if (typeof window.renderHistory === 'function') window.renderHistory();
      if (typeof window.refreshStageCounts === 'function') window.refreshStageCounts();
    }
  });
}

async function persistInstitutionalEntryIfNeeded(detail = {}) {
  const bit = detail.bitacora || window.selectedBitacora;
  if (!bit || (bit.source !== 'workspace' && !bit.isInstitutional)) return null;
  if (!canWrite(state.membership?.access)) {
    throw new Error('Tu rol (observador) no puede modificar registros institucionales.');
  }
  const entry = detail.entry;
  if (!entry) return null;
  const actor = currentUser();
  setSyncStatus('pending');
  const id = await persistLegacyEntryToInstitution(db(), firebaseNs(), {
    workspaceId: bit.workspaceId || state.workspaceId,
    bitacoraId: bit.id,
    entry,
    stage: detail.stage || window.selectedStage || 'general',
    actor
  });
  setSyncStatus('synced');
  return id;
}

export async function refreshInstitutionalBitacoras() {
  if (!state.workspaceId || !currentUser()) return [];
  state.institutionalBitacoras = await listHydratedInstitutionalBitacoras(db(), state.workspaceId);
  const personal = (window.userBitacoras || []).filter((b) => b.source !== 'workspace' && !b.isInstitutional);
  const merged = mergeIntoLegacyList(personal, state.institutionalBitacoras);
  if (Array.isArray(window.userBitacoras)) {
    window.userBitacoras.length = 0;
    merged.forEach((b) => window.userBitacoras.push(b));
  } else {
    window.userBitacoras = merged;
  }
  if (typeof window.renderBitacoraSelector === 'function') window.renderBitacoraSelector();
  const selected = window.selectedBitacora;
  if (selected && (selected.source === 'workspace' || selected.isInstitutional)) {
    watchInstitutionalBitacora(selected);
  }
  return state.institutionalBitacoras;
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
  stopEntriesListener();
  releaseListeners();
  state.workspaceId = workspaceId || WORKSPACE_ID_CANNAVITAL;
  state.workspace = null;
  state.events = [];
  state.tickets = [];
  state.institutionalBitacoras = [];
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
    try {
      await refreshInstitutionalBitacoras();
    } catch (err) {
      console.warn('Bitácoras institucionales:', err);
    }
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
    if (view === 'registro') openSmartRegister();
  } catch (err) {
    showToast(err.message || 'No se pudo cargar el workspace');
  }
}

export function openSmartRegister() {
  const root = document.getElementById('smartRegisterRoot');
  if (!root) return;
  const user = currentUser();
  const label = state.members.find((m) => m.uid === user?.uid)?.username
    || user?.displayName
    || user?.email
    || user?.uid
    || '—';
  root.innerHTML = renderSmartRegisterShell({
    workspaceId: state.workspaceId,
    userLabel: label,
    executionDate: calendarDate(),
    engineNote: 'Motor local activo. Si hay OPENAI_API_KEY en Vercel, se combina con LLM. Sin clave no se simula IA.'
  });
  document.getElementById('smartInterpretBtn')?.addEventListener('click', () => interpretSmartRegisterFromUi());
  document.getElementById('smartConfirmBtn')?.addEventListener('click', () => confirmSmartRegister());
  document.getElementById('smartRegisterForm')?.addEventListener('submit', (ev) => {
    ev.preventDefault();
    interpretSmartRegisterFromUi();
  });
}

export async function interpretSmartRegisterFromUi() {
  const text = document.getElementById('smartRegisterText')?.value || '';
  const executionDate = document.getElementById('smartRegisterDate')?.value || calendarDate();
  if (!text.trim()) {
    showToast('Escribí el registro del día');
    return;
  }
  try {
    if (!state.workspace) await ensureCannaVitalWorkspace();
    setSyncStatus('pending');
    const interpretation = await interpretSmartRegister(text, {
      executionDate,
      workspaceId: state.workspaceId,
      actor: currentUser(),
      tickets: state.tickets,
      members: state.members,
      bitacoras: state.institutionalBitacoras,
      preferredBitacoraId: window.selectedBitacora?.id || state.institutionalBitacoras[0]?.id || null
    });
    state.smartInterpretation = interpretation;
    const preview = document.getElementById('smartPreview');
    const note = document.getElementById('smartEngineNote');
    if (note) note.textContent = interpretation.engineLabel || '';
    if (preview) {
      preview.hidden = false;
      preview.innerHTML = renderSmartPreview(interpretation, state.members);
    }
    const confirmBtn = document.getElementById('smartConfirmBtn');
    if (confirmBtn) confirmBtn.disabled = !(interpretation.actions || []).length;
    setSyncStatus('synced');
    showToast(`${(interpretation.actions || []).length} acciones propuestas`);
  } catch (err) {
    setSyncStatus('error');
    showToast(err.message || 'No se pudo interpretar');
  }
}

export async function confirmSmartRegister() {
  if (!state.smartInterpretation) {
    showToast('Interpretá el registro primero');
    return;
  }
  const preview = document.getElementById('smartPreview');
  const edited = readPreviewEdits(preview, state.smartInterpretation.actions);
  state.smartInterpretation = { ...state.smartInterpretation, actions: edited };
  try {
    if (!state.workspace) await ensureCannaVitalWorkspace();
    setSyncStatus('pending');
    const result = await executeConfirmedActions({
      db: db(),
      firebaseNs: firebaseNs(),
      workspaceId: state.workspaceId,
      actions: edited,
      actor: currentUser(),
      membership: state.membership,
      tickets: state.tickets
    });
    state.tickets = result.tickets;
    setSyncStatus(result.ok ? 'synced' : 'error');
    if (!result.ok) {
      showToast(`Parcial: ${result.failed.length} error(es). Revisá e reintentá (idempotente).`);
    } else {
      showToast(`Registrado · op ${result.opId}`);
      document.getElementById('smartRegisterText').value = '';
      state.smartInterpretation = null;
      const previewEl = document.getElementById('smartPreview');
      if (previewEl) {
        previewEl.hidden = true;
        previewEl.innerHTML = '';
      }
      document.getElementById('smartConfirmBtn').disabled = true;
    }
    refreshOperations();
    refreshAlerts();
    refreshAgenda();
    refreshTeam();
    if (typeof window.setAppView === 'function') window.setAppView('operaciones');
  } catch (err) {
    setSyncStatus('error');
    showToast(err.message || 'No se pudo confirmar');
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
  const me = currentUser();
  const myAccess = state.membership?.access;
  const isAdmin = canAdmin(myAccess);
  const activeMembers = state.members.filter((m) => m.status === MEMBER_STATUS.ACTIVE || !m.status);
  const invites = state.pendingInvites || [];

  root.innerHTML = `
    <p class="panel-lead">Institución = Workspace compartido. La información pertenece a la institución; la autoría queda individual. Sin horas ni ranking laboral.</p>
    <div class="ops-metrics">
      <div class="ops-metric"><strong>${stats.collective.ticketsOpen}</strong><span>Abiertos (colectivo)</span></div>
      <div class="ops-metric"><strong>${stats.collective.ticketsCompleted}</strong><span>Completados</span></div>
      <div class="ops-metric"><strong>${stats.collective.medianResolutionDays ?? '—'}</strong><span>Mediana días hasta resolución*</span></div>
      <div class="ops-metric"><strong>${compliance.rate == null ? '—' : Math.round(compliance.rate * 100) + '%'}</strong><span>Cumplimiento de fechas</span></div>
      <div class="ops-metric"><strong>${state.institutionalBitacoras.length}</strong><span>Bitácoras institucionales</span></div>
      <div class="ops-metric"><strong>${escapeHtml(myAccess || '—')}</strong><span>Tu permiso</span></div>
    </div>
    <p class="panel-lead">* Duración cronológica, no horas trabajadas. ${escapeHtml(stats.disclaimer || '')}</p>
    <div class="form-actions" style="margin:1rem 0;flex-wrap:wrap">
      <input id="claimUsernameInput" placeholder="Elegir mi @usuario" />
      <button type="button" class="btn btn-ghost" onclick="window.BHS.setUsername()">Guardar usuario</button>
      ${isAdmin ? `
        <input id="inviteUsernameInput" placeholder="@usuario a invitar" />
        <button type="button" class="btn btn-secondary" onclick="window.BHS.inviteMember()">Invitar integrante</button>
      ` : '<span class="panel-lead">Solo administradores envían invitaciones.</span>'}
    </div>
    ${invites.length ? `
      <section class="panel-card" style="margin-bottom:1rem">
        <h3>Invitaciones pendientes para vos</h3>
        ${invites.map((inv) => `
          <div class="form-actions" style="margin:0.5rem 0">
            <span>${escapeHtml(inv.workspaceId)} → ${escapeHtml(inv.access || 'member')}</span>
            <button type="button" class="btn btn-primary btn-sm" data-accept-inv="${escapeHtml(inv.workspaceId)}:${escapeHtml(inv.id)}">Aceptar</button>
            <button type="button" class="btn btn-ghost btn-sm" data-reject-inv="${escapeHtml(inv.workspaceId)}:${escapeHtml(inv.id)}">Rechazar</button>
          </div>`).join('')}
      </section>` : ''}
    <section class="panel-card" style="margin-bottom:1rem">
      <h3>Incorporar bitácora personal a la institución</h3>
      <p class="panel-lead">Por defecto <strong>copia</strong> (fuente institucional nueva; la personal se conserva). Transferencia archiva la personal y requiere ser propietario. Siempre hay dry-run y respaldo JSON previo.</p>
      <div class="form-actions" style="flex-wrap:wrap">
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.BHS.previewMigrateSelectedBitacora()">Vista previa (dry-run)</button>
        <button type="button" class="btn btn-primary btn-sm" onclick="window.BHS.migrateSelectedBitacora({dryRun:false,mode:'copy'})">Incorporar (copia)</button>
        <button type="button" class="btn btn-ghost btn-sm" onclick="window.BHS.migrateSelectedBitacora({dryRun:false,mode:'transfer'})">Transferir propiedad</button>
        <button type="button" class="btn btn-ghost btn-sm" onclick="window.BHS.exportWsBackup()">Respaldo institución</button>
      </div>
      <div id="migratePreviewBox" class="panel-lead" style="margin-top:0.5rem"></div>
    </section>
    <div class="team-grid">${activeMembers.map((m) => {
      const p = stats.individuals.find((x) => x.uid === m.uid) || {};
      const canUnlink = isAdmin && m.uid !== me?.uid && m.status !== MEMBER_STATUS.DISABLED;
      return `<article class="panel-card">
        <h3><span class="agenda-dot" style="background:${escapeHtml(m.color || '#647067')}"></span> ${escapeHtml(m.displayName || m.username || m.uid)}</h3>
        <p>${escapeHtml(m.username ? '@' + String(m.username).replace(/^@/, '') : '')}</p>
        <p>Rol: ${escapeHtml(m.access || 'member')} · ${escapeHtml(m.status || 'active')}</p>
        <p>Creados: ${p.created || 0} · Ejecutados: ${p.executed || 0} · Completados: ${p.completed || 0}</p>
        <p>Asignados: ${p.assigned || 0} · Pendientes: ${p.pendingAssigned || 0}</p>
        ${canUnlink ? `<button type="button" class="btn btn-ghost btn-sm" data-unlink="${escapeHtml(m.uid)}">Desvincular (conserva autoría)</button>` : ''}
      </article>`;
    }).join('')}</div>
  `;

  root.querySelectorAll('[data-accept-inv]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const [wid, iid] = btn.getAttribute('data-accept-inv').split(':');
      await acceptInvite(wid, iid);
      refreshTeam();
    });
  });
  root.querySelectorAll('[data-reject-inv]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const [wid, iid] = btn.getAttribute('data-reject-inv').split(':');
      await rejectInvite(wid, iid);
      refreshTeam();
    });
  });
  root.querySelectorAll('[data-unlink]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const uid = btn.getAttribute('data-unlink');
      if (!confirm('¿Desvincular integrante? Se conserva autoría e historial; se marcan tickets abiertos para reasignar.')) return;
      await unlinkTeamMember(uid);
      refreshTeam();
    });
  });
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
  root.querySelectorAll('[data-event-id]').forEach((el) => {
    const eventId = el.getAttribute('data-event-id');
    if (!eventId || el.querySelector('[data-rsvp]')) return;
    const actions = document.createElement('div');
    actions.className = 'form-actions';
    actions.style.marginTop = '0.35rem';
    actions.innerHTML = `
      <button type="button" class="btn btn-ghost btn-sm" data-rsvp="accepted">Confirmar</button>
      <button type="button" class="btn btn-ghost btn-sm" data-rsvp="declined">Rechazar</button>
      <button type="button" class="btn btn-ghost btn-sm" data-rsvp="maybe">Tal vez</button>`;
    el.appendChild(actions);
    actions.querySelectorAll('[data-rsvp]').forEach((btn) => {
      btn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        await respondAgendaEvent(eventId, btn.getAttribute('data-rsvp'));
      });
    });
  });
}

export async function refreshNotifications() {
  const user = currentUser();
  if (!user) return;
  state.notifications = await listNotifications(db(), user.uid);
  try {
    state.pendingInvites = await listMyPendingInvitations(db(), user.uid);
  } catch (err) {
    console.warn('Invitaciones pendientes:', err);
    state.pendingInvites = [];
  }
  const list = document.getElementById('userNotificationsList');
  const badge = document.getElementById('userNotifBadge');
  const unread = state.notifications.filter((n) => !n.read).length + state.pendingInvites.length;
  if (badge) {
    badge.hidden = unread === 0;
    badge.textContent = String(unread);
  }
  if (list) {
    const inviteBlocks = state.pendingInvites.map((inv) => `
      <div class="notice-item" data-invite="${escapeHtml(inv.workspaceId)}:${escapeHtml(inv.id)}">
        <strong>Invitación a ${escapeHtml(inv.workspaceId)}</strong>
        <span>Rol: ${escapeHtml(inv.access || 'member')}</span>
        <div class="form-actions" style="margin-top:0.35rem">
          <button type="button" class="btn btn-primary btn-sm" data-accept-inv="${escapeHtml(inv.workspaceId)}:${escapeHtml(inv.id)}">Aceptar</button>
          <button type="button" class="btn btn-ghost btn-sm" data-reject-inv="${escapeHtml(inv.workspaceId)}:${escapeHtml(inv.id)}">Rechazar</button>
        </div>
      </div>`).join('');

    const notifBlocks = state.notifications.slice(0, 30).map((n) => {
      const isInvite = n.type === 'invitation' && n.workspaceId && n.invitationId;
      return `
      <div class="notice-item" data-nid="${escapeHtml(n.id)}">
        <strong>${escapeHtml(n.title)}</strong>
        <span>${escapeHtml(n.body || '')}</span>
        ${isInvite ? `
          <div class="form-actions" style="margin-top:0.35rem">
            <button type="button" class="btn btn-primary btn-sm" data-accept-inv="${escapeHtml(n.workspaceId)}:${escapeHtml(n.invitationId)}">Aceptar</button>
            <button type="button" class="btn btn-ghost btn-sm" data-reject-inv="${escapeHtml(n.workspaceId)}:${escapeHtml(n.invitationId)}">Rechazar</button>
          </div>` : ''}
      </div>`;
    }).join('');

    list.innerHTML = inviteBlocks + notifBlocks || '<p class="panel-lead">Sin notificaciones</p>';

    list.querySelectorAll('[data-accept-inv]').forEach((btn) => {
      btn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        const [wid, iid] = btn.getAttribute('data-accept-inv').split(':');
        await acceptInvite(wid, iid);
        await refreshNotifications();
      });
    });
    list.querySelectorAll('[data-reject-inv]').forEach((btn) => {
      btn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        const [wid, iid] = btn.getAttribute('data-reject-inv').split(':');
        await rejectInvite(wid, iid);
        await refreshNotifications();
      });
    });
    list.querySelectorAll('[data-nid]').forEach((el) => {
      el.addEventListener('click', async (ev) => {
        if (ev.target.closest('[data-accept-inv],[data-reject-inv]')) return;
        await markNotificationRead(db(), user.uid, el.getAttribute('data-nid'));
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

export async function previewMigrateSelectedBitacora() {
  try {
    const plan = await migrateSelectedBitacora({ dryRun: true, mode: 'copy' });
    const box = document.getElementById('migratePreviewBox');
    const msg = `Vista previa: ${plan.entries?.length || 0} registros, ${plan.tickets?.length || 0} problemas→tickets. Origen: ${plan.sourceBitacoraId}. No se escribió nada.`;
    if (box) box.textContent = msg;
    showToast(msg);
    return plan;
  } catch (err) {
    showToast(err.message || 'No se pudo previsualizar');
    throw err;
  }
}

export async function migrateSelectedBitacora({ dryRun = false, mode = 'copy' } = {}) {
  const bitacora = window.selectedBitacora;
  if (!bitacora) {
    showToast('Seleccioná una bitácora personal primero');
    throw new Error('Seleccioná una bitácora');
  }
  if (bitacora.source === 'workspace' || bitacora.isInstitutional) {
    showToast('Esa bitácora ya es institucional');
    throw new Error('Ya es institucional');
  }
  if (!state.workspace) await ensureCannaVitalWorkspace();

  if (!dryRun) {
    // Respaldo previo obligatorio (descarga JSON; no borra originales)
    exportLegacyBitacoraJson(bitacora);
    exportWorkspaceBackup({
      workspace: state.workspace,
      members: state.members,
      tickets: state.tickets,
      categories: [],
      settings: { aging: state.agingSettings },
      bitacoras: await listInstitutionalBitacoras(db(), state.workspaceId),
      preMigrationOf: bitacora.id,
      mode
    });
    const ok = confirm(mode === 'transfer'
      ? '¿Transferir a la institución? Se archiva la copia personal; la fuente activa pasa a ser institucional. Confirmá que sos el propietario.'
      : '¿Incorporar como copia institucional? La bitácora personal se conserva. La institución tendrá su propia fuente compartida.');
    if (!ok) return { cancelled: true };
  }

  const result = await incorporatePersonalBitacora(db(), firebaseNs(), {
    workspaceId: state.workspaceId,
    personalBitacora: bitacora,
    actor: currentUser(),
    mode,
    dryRun
  });

  if (!dryRun && !result.cancelled) {
    await refreshInstitutionalBitacoras();
    showToast(mode === 'transfer'
      ? 'Transferencia hecha. Fuente institucional activa; personal archivada.'
      : 'Copia institucional creada. Fuente compartida bajo el workspace.');
    refreshTeam();
  }
  return result;
}

export async function unlinkTeamMember(memberUid) {
  if (!canAdmin(state.membership?.access)) {
    showToast('Solo un administrador puede desvincular');
    return;
  }
  try {
    if (!state.workspace) await ensureCannaVitalWorkspace();
    const res = await unlinkMember(db(), firebaseNs(), state.workspaceId, memberUid, currentUser());
    state.members = await listMembers(db(), state.workspaceId);
    showToast(`Desvinculado. Tickets a reasignar: ${res.reassignmentFlags || 0}`);
  } catch (err) {
    showToast(err.message || 'No se pudo desvincular');
  }
}

export async function respondAgendaEvent(eventId, status) {
  try {
    if (!state.workspace) await ensureCannaVitalWorkspace();
    await respondToEvent(db(), firebaseNs(), state.workspaceId, eventId, currentUser().uid, status);
    state.events = await listEvents(db(), state.workspaceId);
    showToast(status === 'accepted' ? 'Confirmaste asistencia' : status === 'declined' ? 'Rechazaste' : 'Respuesta guardada');
    refreshAgenda();
  } catch (err) {
    showToast(err.message || 'No se pudo responder');
  }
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
    state.eventsUnsub = null;
  }
  stopEntriesListener();
  await endSession({ db: db(), uid: currentUser()?.uid });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => initCollaborativeApp());
} else {
  initCollaborativeApp();
}
