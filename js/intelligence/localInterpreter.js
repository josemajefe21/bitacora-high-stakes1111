/**
 * Motor local de interpretación semántica (sin LLM).
 * Produce acciones tipadas; la app valida y persiste.
 * No inventa participantes ni escribe en Firestore.
 */
import { createAction } from './schema.js';
import { redactFinancial } from './sanitize.js';
import { findRelatedTickets, shouldUpdateInsteadOfCreate } from './matchTickets.js';
import { addCalendarDays, calendarDate } from '../core/dates.js';

const FUTURE_RE = /\b(el\s+viernes|el\s+lunes|el\s+martes|el\s+mi[eé]rcoles|el\s+jueves|ma[nñ]ana|pr[oó]xima\s+semana|vamos\s+a|haremos|hacemos(?=\s+\w+\s+entre)|programad[oa]|agend)\b/i;
const DONE_RE = /\b(termin[eé]|terminamos|finaliz|ya\s+funciona|fue\s+probado|se\s+public[oó]|se\s+sub[ií][oó]|se\s+enfrasc|publi[ck]|realizad[oa]|completé|completamos|hicimos|hice|supervis[oó]|regist[ré])\b/i;
const PROGRESS_RE = /\b(segu[ií]|seguimos|trabaj[eé]|trabajando|en\s+proceso|avanz|mejorando|estoy\s+en|imposiendo|empez|comien|empezamos)\b/i;
const PENDING_RE = /\b(falta|faltan|pendiente|hay\s+que|tenemos\s+que|debe|no\s+aparecen|no\s+est[aá]n\s+anotados|confirmar|regulariz)\b/i;
const SHARED_RE = /\b(hicimos|entre\s+todos|entre\s+los\s+tres|actividad\s+compartida|d[ií]a\s+compartido|juntos|equipo)\b/i;
const TECH_RE = /\b(aplicaci[oó]n|app|high\s*stakes|bit[aá]cora|ticket|alerta|agenda|usuario|software|mejora|registro\s+inteligente)\b/i;
const CULTIVO_RE = /\b(riego|vege|flora|cepa|carpa|enfrasc|agua\s*sin\s*cloro|sala|cultivo|hell'?s?\s*slapz)\b/i;
const COMMS_RE = /\b(instagram|contenido|redes|post|public)\b/i;
const ADMIN_RE = /\b(n[uú]meros|administr|dispensa|packs?|pagos?|concili|ingresos?)\b/i;

function splitUnits(text) {
  const raw = String(text || '').replace(/\r\n/g, '\n').trim();
  if (!raw) return [];
  let blocks = raw.split(/\n\s*\n+/).map((b) => b.trim()).filter(Boolean);
  if (blocks.length === 1) {
    const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
    const rebuilt = [];
    let buf = [];
    for (const line of lines) {
      const shortTitle = line.length <= 70 && !/[.]$/.test(line) && buf.join(' ').length > 35;
      if (shortTitle) {
        rebuilt.push(buf.join('\n'));
        buf = [line];
      } else buf.push(line);
    }
    if (buf.length) rebuilt.push(buf.join('\n'));
    if (rebuilt.length > 1) blocks = rebuilt;
  }
  // También partir oraciones largas con marcadores fuertes
  const out = [];
  for (const b of blocks) {
    if (b.length > 280 && /[.!?]\s+/.test(b)) {
      const parts = b.split(/(?<=[.!?])\s+(?=[A-ZÁÉÍÓÚ¿¡])/).map((p) => p.trim()).filter((p) => p.length > 20);
      if (parts.length > 1) out.push(...parts);
      else out.push(b);
    } else out.push(b);
  }
  return out;
}

function titleOf(block) {
  const line = block.split('\n').map((l) => l.trim()).filter(Boolean)[0] || 'Actividad';
  return line.replace(/^[-*•]\s*/, '').slice(0, 120);
}

function nextWeekday(fromIso, weekday /* 0=dom .. 5=vie */) {
  const d = new Date(`${fromIso}T12:00:00`);
  const cur = d.getDay();
  let add = (weekday - cur + 7) % 7;
  if (add === 0) add = 7;
  return addCalendarDays(fromIso, add);
}

function resolveFutureDate(block, baseDate) {
  const t = block.toLowerCase();
  if (/\bma[nñ]ana\b/.test(t)) return addCalendarDays(baseDate, 1);
  const map = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, miércoles: 3, jueves: 4, viernes: 5, sabado: 6, sábado: 6 };
  for (const [name, wd] of Object.entries(map)) {
    if (new RegExp(`\\bel\\s+${name}\\b`).test(t)) return nextWeekday(baseDate, wd);
  }
  return null;
}

function classifyUnit(block, ctx) {
  const financial = ADMIN_RE.test(block) && /\b(pago|recibo|sueldo|ingreso|\d{3}|packs?)\b/i.test(block);
  const future = FUTURE_RE.test(block) && !DONE_RE.test(block);
  const pending = PENDING_RE.test(block);
  const progress = PROGRESS_RE.test(block);
  const done = DONE_RE.test(block) && !pending;
  const shared = SHARED_RE.test(block);
  const tech = TECH_RE.test(block);
  const cultivo = CULTIVO_RE.test(block);
  const comms = COMMS_RE.test(block);

  let categoryId = 'general';
  if (tech) categoryId = 'tecnologia';
  else if (cultivo) categoryId = 'cultivo';
  else if (comms) categoryId = 'documentacion';
  else if (financial || ADMIN_RE.test(block)) categoryId = 'administracion';
  else if (shared) categoryId = 'organizacion';

  let status = 'en_proceso';
  let confidence = 0.55;
  if (future) { status = 'programado'; confidence = 0.7; }
  else if (pending && !done) { status = 'pendiente'; confidence = 0.72; }
  else if (done) { status = 'completado'; confidence = 0.7; }
  else if (progress) { status = 'en_proceso'; confidence = 0.68; }

  // "trabajé en mejorar" = progreso, no terminado
  if (/\bmejorar\b/i.test(block) && !/\b(termin|ya\s+funciona|probado)\b/i.test(block)) {
    status = 'en_proceso';
    confidence = Math.max(confidence, 0.75);
  }

  return {
    block,
    financial,
    future,
    pending,
    progress,
    done,
    shared,
    tech,
    cultivo,
    comms,
    categoryId,
    status,
    confidence,
    sector: extractSector(block),
    futureDate: future ? resolveFutureDate(block, ctx.executionDate) : null
  };
}

function extractSector(block) {
  const m = block.match(/\b(c[oó]rdoba|sala\s+\w+|carpa\s*\d*|vege|flora)\b/i);
  return m ? m[0] : null;
}

function executionMode(block, actorUid) {
  if (/\b(hice|trabaj[eé]|segu[ií]|completé|estuve)\b/i.test(block)) {
    return { executorUids: actorUid ? [actorUid] : [], participantsPending: false, note: null };
  }
  if (SHARED_RE.test(block) || /\bhicimos\b/i.test(block)) {
    return { executorUids: actorUid ? [actorUid] : [], participantsPending: true, note: 'Actividad compartida: confirmar participantes' };
  }
  if (/\b(se\s+realiz|se\s+hizo|se\s+public|se\s+supervis)\b/i.test(block)) {
    return { executorUids: [], participantsPending: true, note: 'Ejecución no atribuida con certeza' };
  }
  return { executorUids: actorUid ? [actorUid] : [], participantsPending: false, note: null };
}

/**
 * @param {string} rawText
 * @param {object} context — institución, miembros, tickets, bitácoras, actor, executionDate
 */
export function interpretLocally(rawText, context = {}) {
  const executionDate = context.executionDate || calendarDate();
  const actor = context.actor || {};
  const workspaceId = context.workspaceId || null;
  const tickets = context.tickets || [];
  const engine = 'local-deterministic-v1';

  const sanitized = redactFinancial(rawText);
  const units = splitUnits(sanitized.text).map((u) => classifyUnit(u, { executionDate }));

  const actions = [];
  const uncertainties = [];

  if (sanitized.redacted) {
    actions.push(createAction({
      type: 'exclude_financial',
      title: 'Información económica excluida',
      description: sanitized.notice,
      status: 'excluido',
      categoryId: 'administracion',
      module: 'excluido',
      sourceSnippet: sanitized.adminWork || '',
      confidence: 0.95,
      financialExcluded: true,
      workspaceId,
      creatorUid: actor.uid,
      idempotencyKey: `fin_${executionDate}_${hash(sanitized.adminWork || 'x')}`
    }));
    if (sanitized.adminWork) {
      const adminBlock = sanitized.adminWork;
      const matches = findRelatedTickets(adminBlock + ' ' + sanitized.text, tickets);
      const update = shouldUpdateInsteadOfCreate(matches);
      if (update) {
        actions.push(createAction({
          type: 'add_progress',
          title: `Avance: ${update.ticket.title}`,
          description: adminBlock,
          relatedTicketId: update.ticket.id,
          status: 'en_proceso',
          categoryId: 'administracion',
          ticketType: 'seguimiento',
          executionDate,
          confidence: 0.7,
          sourceSnippet: adminBlock,
          workspaceId,
          creatorUid: actor.uid,
          uncertainties: [`Coincide con ${update.ticket.code || update.ticket.id} (score ${update.score.toFixed(2)})`]
        }));
      } else {
        actions.push(createAction({
          type: 'create_ticket',
          title: 'Conciliación administrativa (sin cifras)',
          description: adminBlock,
          status: 'en_proceso',
          categoryId: 'administracion',
          ticketType: 'seguimiento',
          priority: 'alta',
          executionDate,
          confidence: 0.7,
          sourceSnippet: adminBlock,
          workspaceId,
          creatorUid: actor.uid,
          executorUids: actor.uid ? [actor.uid] : [],
          financialExcluded: true,
          idempotencyKey: `tkt_admin_${executionDate}_${hash(adminBlock)}`
        }));
      }
    }
  }

  // Agrupar mejoras tecnológicas en un solo objetivo cuando aplique
  const techUnits = units.filter((u) => u.tech);
  const otherUnits = units.filter((u) => !u.tech);

  if (techUnits.length) {
    const combined = techUnits.map((u) => u.block).join('\n');
    const matches = findRelatedTickets(combined, tickets);
    const update = shouldUpdateInsteadOfCreate(matches);
    const exec = executionMode(combined, actor.uid);
    const anyDone = techUnits.every((u) => u.done) || /\bya\s+funciona|fue\s+probado\b/i.test(combined);
    const anyPending = techUnits.some((u) => u.pending);

    if (update) {
      actions.push(createAction({
        type: anyDone && !anyPending ? 'complete_ticket' : 'add_progress',
        title: anyDone && !anyPending ? `Completar: ${update.ticket.title}` : `Avance: ${update.ticket.title}`,
        description: combined,
        relatedTicketId: update.ticket.id,
        status: anyDone && !anyPending ? 'completado' : 'en_proceso',
        categoryId: 'tecnologia',
        ticketType: 'mejora',
        executionDate,
        result: anyDone ? combined : null,
        confidence: Math.max(...techUnits.map((u) => u.confidence)),
        sourceSnippet: combined.slice(0, 280),
        workspaceId,
        creatorUid: actor.uid,
        executorUids: exec.executorUids,
        participantsPending: exec.participantsPending,
        uncertainties: [
          ...(exec.note ? [exec.note] : []),
          `Ticket existente ${update.ticket.code || update.ticket.id} (score ${update.score.toFixed(2)})`
        ]
      }));
    } else {
      actions.push(createAction({
        type: 'create_ticket',
        title: titleOf(combined).slice(0, 100) || 'Mejora Bitácora High Stakes',
        description: combined,
        status: anyDone && !anyPending ? 'completado' : 'en_proceso',
        categoryId: 'tecnologia',
        ticketType: 'mejora',
        priority: 'media',
        executionDate,
        result: anyDone ? combined : null,
        confidence: 0.72,
        sourceSnippet: combined.slice(0, 280),
        workspaceId,
        creatorUid: actor.uid,
        executorUids: exec.executorUids,
        participantsPending: exec.participantsPending,
        uncertainties: exec.note ? [exec.note] : [],
        idempotencyKey: `tkt_tech_${hash(titleOf(combined))}`
      }));
    }
  }

  for (const u of otherUnits) {
    const exec = executionMode(u.block, actor.uid);
    const matches = findRelatedTickets(u.block, tickets);
    const update = shouldUpdateInsteadOfCreate(matches);

    if (u.future) {
      actions.push(createAction({
        type: 'create_agenda_event',
        title: titleOf(u.block),
        description: u.block,
        status: 'programado',
        categoryId: u.categoryId,
        dueDate: u.futureDate,
        executionDate: u.futureDate,
        confidence: u.confidence,
        sourceSnippet: u.block.slice(0, 200),
        workspaceId,
        creatorUid: actor.uid,
        collaboratorUids: [],
        participantsPending: true,
        uncertainties: ['Confirmar participantes del evento', u.futureDate ? null : 'Fecha futura aproximada'].filter(Boolean),
        idempotencyKey: `evt_${u.futureDate || executionDate}_${hash(titleOf(u.block))}`
      }));
      continue;
    }

    if (u.cultivo && (u.done || u.progress)) {
      const bitacoraId = context.preferredBitacoraId || context.bitacoras?.[0]?.id || null;
      actions.push(createAction({
        type: bitacoraId ? 'create_technical_entry' : 'register_activity',
        title: titleOf(u.block),
        description: u.block,
        status: u.done ? 'completado' : 'en_proceso',
        categoryId: 'cultivo',
        ticketType: 'actividad_realizada',
        executionDate,
        bitacoraId,
        sector: u.sector,
        confidence: u.confidence,
        sourceSnippet: u.block.slice(0, 200),
        workspaceId,
        creatorUid: actor.uid,
        executorUids: exec.executorUids,
        participantsPending: exec.participantsPending,
        result: u.done ? u.block : null,
        uncertainties: [
          ...(bitacoraId ? [] : ['Sin bitácora técnica seleccionada: se registrará como actividad operativa']),
          ...(exec.note ? [exec.note] : [])
        ],
        idempotencyKey: `tech_${executionDate}_${hash(u.block.slice(0, 80))}`
      }));
      // También ticket de actividad realizada si es operativa compartida
      if (u.shared) {
        actions.push(createAction({
          type: update ? 'add_progress' : 'register_activity',
          title: titleOf(u.block),
          description: u.block,
          relatedTicketId: update?.ticket?.id || null,
          status: 'completado',
          categoryId: 'organizacion',
          ticketType: 'actividad_realizada',
          executionDate,
          confidence: u.confidence,
          sourceSnippet: u.block.slice(0, 200),
          workspaceId,
          creatorUid: actor.uid,
          executorUids: exec.executorUids,
          participantsPending: true,
          result: u.block,
          uncertainties: ['Confirmar quiénes participaron']
        }));
      }
      continue;
    }

    if (update && (u.progress || u.done || u.pending)) {
      actions.push(createAction({
        type: u.done && !u.pending ? 'complete_ticket' : u.pending && !u.progress ? 'update_ticket' : 'add_progress',
        title: `${u.done ? 'Completar' : 'Avance'}: ${update.ticket.title}`,
        description: u.block,
        relatedTicketId: update.ticket.id,
        status: u.done && !u.pending ? 'completado' : u.pending ? 'pendiente' : 'en_proceso',
        categoryId: u.categoryId,
        executionDate,
        confidence: Math.max(u.confidence, update.score),
        sourceSnippet: u.block.slice(0, 200),
        workspaceId,
        creatorUid: actor.uid,
        executorUids: exec.executorUids,
        result: u.done ? u.block : null,
        uncertainties: [`Posible ticket ${update.ticket.code || update.ticket.id}`]
      }));
      continue;
    }

    const type = u.done
      ? 'register_activity'
      : u.pending
        ? 'create_ticket'
        : 'create_ticket';

    actions.push(createAction({
      type,
      title: titleOf(u.block),
      description: u.block,
      status: u.status === 'programado' ? 'pendiente' : u.status,
      categoryId: u.categoryId,
      ticketType: u.done ? 'actividad_realizada' : u.pending ? 'problema' : u.progress ? 'mejora' : 'tarea',
      priority: u.pending ? 'alta' : 'media',
      executionDate,
      sector: u.sector,
      confidence: u.confidence,
      sourceSnippet: u.block.slice(0, 200),
      workspaceId,
      creatorUid: actor.uid,
      executorUids: exec.executorUids,
      participantsPending: exec.participantsPending,
      result: u.done ? u.block : null,
      uncertainties: [
        ...(exec.note ? [exec.note] : []),
        ...(matches[0] ? [`También podría relacionarse con ${matches[0].ticket.code || matches[0].ticket.id}`] : [])
      ],
      idempotencyKey: `tkt_${executionDate}_${hash(titleOf(u.block) + u.block.slice(0, 40))}`
    }));
  }

  // Deduplicar títulos casi iguales en la misma tanda
  const deduped = dedupeActions(actions);

  return {
    engine,
    engineLabel: 'Interpretación local determinista (sin LLM externo)',
    aiAvailable: false,
    executionDate,
    workspaceId,
    originalLength: String(rawText || '').length,
    sanitizedLength: sanitized.text.length,
    financialRedacted: sanitized.redacted,
    financialNotice: sanitized.notice,
    actions: deduped,
    uncertainties: [
      ...uncertainties,
      ...deduped.flatMap((a) => a.uncertainties || [])
    ].filter((v, i, arr) => v && arr.indexOf(v) === i)
  };
}

function dedupeActions(actions) {
  const seen = new Map();
  const out = [];
  for (const a of actions) {
    const key = `${a.type}|${(a.title || '').toLowerCase().slice(0, 60)}|${a.relatedTicketId || ''}`;
    if (seen.has(key)) continue;
    seen.set(key, true);
    out.push(a);
  }
  return out;
}

function hash(s) {
  let h = 0;
  const str = String(s || '');
  for (let i = 0; i < str.length; i++) h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  return Math.abs(h).toString(36);
}
