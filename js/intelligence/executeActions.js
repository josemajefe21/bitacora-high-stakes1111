/**
 * Ejecuta acciones validadas. La IA/local solo propone; aquí se escribe en Firestore.
 */
import { validateActionSet } from './schema.js';
import { createTicket, transitionTicket, addTicketComment, listTickets } from '../tickets/service.js';
import { createAgendaEvent } from '../agenda/events.js';
import { persistLegacyEntryToInstitution } from '../workspaces/institutionalBridge.js';
import { canWrite } from '../workspaces/constants.js';
import { randomId } from '../core/ids.js';

const IDEMPOTENCY_COLLECTION = 'smartRegisterOps';

async function alreadyDone(db, workspaceId, key) {
  if (!key) return false;
  const snap = await db.collection('workspaces').doc(workspaceId)
    .collection(IDEMPOTENCY_COLLECTION).doc(key).get();
  return snap.exists;
}

async function markDone(db, firebaseNs, workspaceId, key, payload) {
  if (!key) return;
  await db.collection('workspaces').doc(workspaceId)
    .collection(IDEMPOTENCY_COLLECTION).doc(key).set({
      ...payload,
      at: firebaseNs.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
}

/**
 * @param {object[]} actions — solo enabled
 */
export async function executeConfirmedActions({
  db,
  firebaseNs,
  workspaceId,
  actions,
  actor,
  membership,
  tickets = [],
  opId = null
} = {}) {
  if (!actor?.uid) throw new Error('Sin sesión');
  if (!workspaceId) throw new Error('Sin institución activa');
  if (!canWrite(membership?.access)) {
    throw new Error('Tu rol no puede registrar (observador).');
  }

  const enabled = (actions || []).filter((a) => a.enabled !== false && a.type !== 'exclude_financial');
  const check = validateActionSet(enabled);
  if (!check.ok) {
    const msg = check.results.filter((r) => !r.ok).map((r) => r.errors.join(', ')).join('; ');
    throw new Error(`Acciones inválidas: ${msg}`);
  }

  const batchOpId = opId || randomId('sreg');
  const results = [];
  let ticketCache = [...tickets];

  for (const action of enabled) {
    if (action.idempotencyKey && await alreadyDone(db, workspaceId, action.idempotencyKey)) {
      results.push({ actionId: action.id, status: 'skipped_idempotent' });
      continue;
    }

    try {
      let outcome = null;
      switch (action.type) {
        case 'create_ticket':
        case 'register_activity': {
          const created = await createTicket(db, firebaseNs, workspaceId, {
            title: action.title,
            description: action.description,
            type: action.ticketType || (action.type === 'register_activity' ? 'actividad_realizada' : 'tarea'),
            categoryId: action.categoryId,
            priority: action.priority,
            status: action.status === 'completado' ? 'completado' : action.status === 'en_proceso' ? 'en_proceso' : 'pendiente',
            result: action.result,
            executionDate: action.executionDate,
            executorUids: action.executorUids || [],
            assigneeUid: action.assigneeUid || null,
            collaboratorUids: action.collaboratorUids || [],
            bitacoraId: action.bitacoraId || null,
            sector: action.sector || null,
            relatedTicketIds: action.relatedTicketIds || [],
            legacy: {
              source: 'smart_register',
              opId: batchOpId,
              sourceSnippet: action.sourceSnippet || null,
              financialExcluded: !!action.financialExcluded
            }
          }, actor);
          ticketCache.push(created);
          outcome = { ticketId: created.id, code: created.code };
          break;
        }
        case 'add_progress':
        case 'update_ticket': {
          const ticket = ticketCache.find((t) => t.id === action.relatedTicketId);
          if (!ticket) throw new Error(`Ticket ${action.relatedTicketId} no encontrado`);
          await addTicketComment(db, firebaseNs, workspaceId, ticket, action.description || action.title, actor, {
            countsAsProgress: true
          });
          if (action.status === 'en_proceso' && ticket.status === 'pendiente') {
            await transitionTicket(db, firebaseNs, workspaceId, ticket, 'en_proceso', {
              executorUids: action.executorUids?.length ? action.executorUids : [actor.uid]
            }, actor);
          }
          outcome = { ticketId: ticket.id, progress: true };
          break;
        }
        case 'complete_ticket': {
          const ticket = ticketCache.find((t) => t.id === action.relatedTicketId);
          if (!ticket) throw new Error(`Ticket ${action.relatedTicketId} no encontrado`);
          if (ticket.status !== 'completado') {
            const from = ticket.status === 'pendiente' ? ticket : ticket;
            // Ensure we can complete from current status
            let current = from;
            if (current.status === 'pendiente') {
              await transitionTicket(db, firebaseNs, workspaceId, current, 'en_proceso', {
                executorUids: action.executorUids?.length ? action.executorUids : [actor.uid]
              }, actor);
              current = { ...current, status: 'en_proceso', executorUids: action.executorUids?.length ? action.executorUids : [actor.uid] };
            }
            await transitionTicket(db, firebaseNs, workspaceId, current, 'completado', {
              result: action.result || action.description || 'Completado desde registro inteligente',
              executorUids: action.executorUids?.length ? action.executorUids : [actor.uid]
            }, actor);
          } else {
            await addTicketComment(db, firebaseNs, workspaceId, ticket, action.description || 'Confirmación de cierre', actor, {
              countsAsProgress: true
            });
          }
          outcome = { ticketId: ticket.id, completed: true };
          break;
        }
        case 'reopen_ticket': {
          const ticket = ticketCache.find((t) => t.id === action.relatedTicketId);
          if (!ticket) throw new Error(`Ticket ${action.relatedTicketId} no encontrado`);
          await transitionTicket(db, firebaseNs, workspaceId, ticket, 'en_proceso', {
            executorUids: action.executorUids?.length ? action.executorUids : [actor.uid]
          }, actor);
          outcome = { ticketId: ticket.id, reopened: true };
          break;
        }
        case 'create_agenda_event': {
          const scheduledDate = action.dueDate || action.executionDate;
          if (!scheduledDate) throw new Error('Evento sin fecha');
          const created = await createAgendaEvent(db, firebaseNs, workspaceId, {
            title: action.title,
            description: action.description,
            categoryId: action.categoryId || 'general',
            scheduledDate,
            invitedUids: action.collaboratorUids || [],
            kind: (action.collaboratorUids || []).length || action.participantsPending ? 'colectiva' : 'individual',
            reminders: ['day']
          }, actor);
          outcome = { eventId: created.id || created };
          break;
        }
        case 'create_technical_entry': {
          if (!action.bitacoraId) throw new Error('Falta bitácora técnica');
          const entry = {
            date: action.executionDate,
            tasks: action.description || action.title,
            notes: action.sourceSnippet || '',
            issues: '',
            mood: null,
            didWater: /\briego\b/i.test(action.description || ''),
            createdByUid: actor.uid,
            executedByUid: (action.executorUids || [])[0] || actor.uid
          };
          const entryId = await persistLegacyEntryToInstitution(db, firebaseNs, {
            workspaceId,
            bitacoraId: action.bitacoraId,
            entry,
            stage: /flora/i.test(action.description || '') ? 'flora' : /vege/i.test(action.description || '') ? 'vege' : 'general',
            actor
          });
          outcome = { entryId };
          break;
        }
        case 'needs_confirmation':
        case 'register_participation':
        case 'update_plan':
          results.push({ actionId: action.id, status: 'skipped_needs_user' });
          continue;
        default:
          throw new Error(`Tipo no ejecutable: ${action.type}`);
      }

      await markDone(db, firebaseNs, workspaceId, action.idempotencyKey, {
        opId: batchOpId,
        actionType: action.type,
        outcome
      });
      results.push({ actionId: action.id, status: 'ok', outcome });
    } catch (err) {
      results.push({ actionId: action.id, status: 'error', error: err.message || String(err) });
    }
  }

  const refreshed = await listTickets(db, workspaceId);
  const failed = results.filter((r) => r.status === 'error');
  return {
    opId: batchOpId,
    ok: failed.length === 0,
    results,
    tickets: refreshed,
    failed
  };
}
