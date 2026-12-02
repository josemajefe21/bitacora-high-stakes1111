/**
 * Collaborative workspace boot — loaded as ES module alongside the legacy inline script.
 */
import { registerBridge, showToast, setSyncStatus } from '../core/appBridge.js';
import { escapeHtml } from '../core/escape.js';
import { endSession, trackListener } from '../core/session.js';
import { ensureWorkspace, listMembers, addMember, getMembership } from '../workspaces/service.js';
import { WORKSPACE_ID_CANNAVITAL } from '../workspaces/constants.js';
import { createTicket, listTickets, listTicketEvents, transitionTicket } from '../tickets/service.js';
import {
  renderOpsMetrics,
  renderTicketCard,
  renderKanban,
  renderAlertsCenter,
  renderQuickTicketForm,
  filterSortTickets,
  renderTimeline
} from '../tickets/ui.js';
import { computeTeamStats, dueDateCompliance } from '../analytics/teamStats.js';
import { generateDueOccurrences, listTemplates } from '../team/recurring.js';
import { migrateBitacoraToWorkspace } from '../migrations/personalToWorkspace.js';
import {
  exportTechnicalBitacora,
  exportTickets,
  exportTeamStats,
  exportWorkspaceBackup,
  exportLegacyBitacoraJson
} from '../exports/workspaceExport.js';

const state = {
  workspace: null,
  members: [],
  tickets: [],
  agingSettings: null,
  membership: null
};

function membersByUid() {
  const map = {};
  for (const m of state.members) map[m.uid] = m;
  return map;
}

function db() {
  return window.db;
}

function firebaseNs() {
  return window.firebase;
}

function currentUser() {
  return window.currentUser || window.auth?.currentUser || null;
}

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
}

function wireNavigation() {
  document.querySelectorAll('[data-nav="operaciones"], [data-nav="equipo"], [data-nav="alertas"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const view = btn.getAttribute('data-nav');
      if (typeof window.setAppView === 'function') window.setAppView(view);
      refreshView(view);
    });
  });
}

function wireFab() {
  const fab = document.getElementById('quickTicketFab');
  if (fab) {
    fab.addEventListener('click', () => openQuickTicketModal());
  }
}

function exposeGlobals() {
  window.BHS = {
    ensureCannaVitalWorkspace,
    refreshOperations,
    refreshTeam,
    refreshAlerts,
    openQuickTicketModal,
    migrateSelectedBitacora,
    exportOpsTickets,
    exportTeam,
    exportWsBackup,
    exportTechnical,
    onSecureLogout,
    state
  };
}

export async function ensureCannaVitalWorkspace() {
  const user = currentUser();
  if (!user) throw new Error('Sin sesión');
  setSyncStatus('pending');
  try {
    state.workspace = await ensureWorkspace(db(), firebaseNs(), {
      workspaceId: WORKSPACE_ID_CANNAVITAL,
      name: 'CannaVital',
      actor: user
    });
    state.membership = await getMembership(db(), WORKSPACE_ID_CANNAVITAL, user.uid);
    state.members = await listMembers(db(), WORKSPACE_ID_CANNAVITAL);
    const agingSnap = await db().collection('workspaces').doc(WORKSPACE_ID_CANNAVITAL)
      .collection('settings').doc('aging').get();
    state.agingSettings = agingSnap.exists ? agingSnap.data() : null;
    state.tickets = await listTickets(db(), WORKSPACE_ID_CANNAVITAL);
    try {
      const templates = await listTemplates(db(), WORKSPACE_ID_CANNAVITAL);
      await generateDueOccurrences(db(), firebaseNs(), WORKSPACE_ID_CANNAVITAL, templates, user);
    } catch (err) {
      console.warn('Recurrentes:', err);
    }
    setSyncStatus('synced');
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
  } catch (err) {
    showToast(err.message || 'No se pudo cargar el workspace');
  }
}

export function refreshOperations() {
  const metrics = document.getElementById('opsMetrics');
  const list = document.getElementById('opsTicketList');
  const kanban = document.getElementById('opsKanban');
  if (!metrics || !list) return;
  const filtered = filterSortTickets(state.tickets, readOpsFilters());
  metrics.innerHTML = renderOpsMetrics(state.tickets);
  list.innerHTML = filtered.map((t) => renderTicketCard(t, membersByUid(), state.agingSettings)).join('') || '<p class="panel-lead">Sin tickets</p>';
  if (kanban) kanban.innerHTML = renderKanban(filtered, membersByUid(), state.agingSettings);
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
    <div class="team-grid">${stats.individuals.map((p) => `
      <article class="panel-card">
        <h3>${escapeHtml(p.displayName)}</h3>
        <p>Creados: ${p.created} · Ejecutados: ${p.executed} · Completados: ${p.completed}</p>
        <p>Asignados: ${p.assigned} · Colaboraciones: ${p.collaborations}</p>
        <p>Pendientes: ${p.pendingAssigned} · Problemas resueltos: ${p.problemsResolved}</p>
        <p>Mediana resolución: ${p.medianResolutionDays ?? '—'} días</p>
        <p style="color:var(--text-muted);font-size:0.85rem">Afinidad (proporciones, no causal): ${
          p.affinity.slice(0, 3).map((a) => `${a.categoryId} ${Math.round(a.share * 100)}%`).join(', ') || '—'
        }</p>
      </article>`).join('')}</div>
  `;
}

export function refreshAlerts() {
  const root = document.getElementById('alertsPanelBody');
  if (!root) return;
  root.innerHTML = renderAlertsCenter(state.tickets, membersByUid(), state.agingSettings);
}

export function openQuickTicketModal() {
  const modal = document.getElementById('quickTicketModal');
  const body = document.getElementById('quickTicketModalBody');
  if (!modal || !body) return;
  body.innerHTML = renderQuickTicketForm();
  modal.hidden = false;
  const form = document.getElementById('quickTicketForm');
  const done = form.querySelector('[name="alreadyDone"]');
  const doneFields = document.getElementById('quickTicketDoneFields');
  done.addEventListener('change', () => { doneFields.hidden = !done.checked; });
  document.getElementById('quickTicketCancel').onclick = () => { modal.hidden = true; };
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const fd = new FormData(form);
    const already = fd.get('alreadyDone') === 'on';
    try {
      if (!state.workspace) await ensureCannaVitalWorkspace();
      setSyncStatus('pending');
      await createTicket(db(), firebaseNs(), WORKSPACE_ID_CANNAVITAL, {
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
      state.tickets = await listTickets(db(), WORKSPACE_ID_CANNAVITAL);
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

export async function migrateSelectedBitacora({ dryRun = false } = {}) {
  const bitacora = window.selectedBitacora;
  if (!bitacora) throw new Error('Seleccioná una bitácora');
  if (!state.workspace) await ensureCannaVitalWorkspace();
  return migrateBitacoraToWorkspace(db(), firebaseNs(), {
    workspaceId: WORKSPACE_ID_CANNAVITAL,
    personalBitacora: bitacora,
    actor: currentUser(),
    dryRun
  });
}

export async function exportOpsTickets() {
  exportTickets(state.tickets);
}

export function exportTeam() {
  exportTeamStats(computeTeamStats(state.tickets, state.members));
}

export async function exportWsBackup() {
  exportWorkspaceBackup({
    workspace: state.workspace,
    members: state.members,
    tickets: state.tickets,
    categories: [],
    settings: { aging: state.agingSettings },
    bitacoras: []
  });
}

export function exportTechnical() {
  const b = window.selectedBitacora;
  if (!b) return showToast('Seleccioná una bitácora');
  if (b.entries) exportLegacyBitacoraJson(b);
  else exportTechnicalBitacora(b, []);
}

export async function onSecureLogout() {
  await endSession({ db: db(), uid: currentUser()?.uid });
}

// Auto-init when DOM ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => initCollaborativeApp());
} else {
  initCollaborativeApp();
}
