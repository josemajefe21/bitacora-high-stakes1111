import { interpretLocally } from './localInterpreter.js';
import { createAction, validateActionSet } from './schema.js';
import { executeConfirmedActions } from './executeActions.js';
import { minimizeForExternalAI } from './sanitize.js';

export { interpretLocally, executeConfirmedActions, createAction, validateActionSet };
export { renderSmartRegisterShell, renderSmartPreview, readPreviewEdits } from './ui.js';

/**
 * Interpreta con motor local siempre.
 * Intenta LLM opcional (/api/interpret); si no hay clave o falla, queda el local.
 */
export async function interpretSmartRegister(rawText, context = {}) {
  const local = interpretLocally(rawText, context);

  let remote = null;
  try {
    const res = await fetch('/api/interpret', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: minimizeForExternalAI(rawText),
        context: {
          executionDate: context.executionDate,
          workspaceId: context.workspaceId,
          openTickets: (context.tickets || [])
            .filter((t) => !t.archived && t.status !== 'completado' && t.status !== 'cancelado')
            .slice(0, 12)
            .map((t) => ({ id: t.id, code: t.code, title: t.title, status: t.status, categoryId: t.categoryId })),
          memberUsernames: (context.members || []).map((m) => m.username).filter(Boolean).slice(0, 20)
        }
      })
    });
    if (res.status === 501) {
      local.aiAvailable = false;
      local.engineLabel = 'Interpretación local determinista (sin LLM). Para IA opcional: OPENAI_API_KEY en Vercel.';
      return local;
    }
    if (res.ok) {
      remote = await res.json();
    } else {
      local.engineLabel = `${local.engineLabel} · API IA no disponible (${res.status}), se usa local.`;
      return local;
    }
  } catch {
    local.engineLabel = `${local.engineLabel} · Sin alcance a /api/interpret; se usa local.`;
    return local;
  }

  if (!remote?.actions?.length) {
    local.aiAvailable = !!remote?.aiAvailable;
    return local;
  }

  // Fusionar: preferir acciones remotas tipadas, enriquecidas con matching local de continuidad
  const mergedActions = remote.actions.map((a) => createAction({
    ...a,
    workspaceId: context.workspaceId,
    creatorUid: context.actor?.uid,
    executionDate: a.executionDate || context.executionDate
  }));

  // Si el remoto no trajo continuidad y el local sí, conservar avances locales a tickets
  const localUpdates = local.actions.filter((a) =>
    ['add_progress', 'complete_ticket', 'update_ticket'].includes(a.type) && a.relatedTicketId
  );
  for (const lu of localUpdates) {
    const overlap = mergedActions.some((a) =>
      a.relatedTicketId === lu.relatedTicketId
      || (a.title || '').toLowerCase().includes((lu.title || '').toLowerCase().slice(0, 20))
    );
    if (!overlap) mergedActions.push(lu);
  }

  // Siempre conservar exclusión financiera local
  const fin = local.actions.filter((a) => a.type === 'exclude_financial');
  for (const f of fin) {
    if (!mergedActions.some((a) => a.type === 'exclude_financial')) mergedActions.unshift(f);
  }

  return {
    ...local,
    aiAvailable: true,
    engine: remote.engine || 'hybrid',
    engineLabel: `Híbrido: LLM (${remote.model || 'remoto'}) + validación local`,
    actions: mergedActions,
    remoteMeta: { model: remote.model }
  };
}
