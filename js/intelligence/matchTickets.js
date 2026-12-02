/** Continuidad: detectar tickets relacionados sin reiniciar antigüedad. */

const STOP = new Set([
  'a', 'al', 'de', 'del', 'la', 'el', 'los', 'las', 'un', 'una', 'y', 'o', 'en', 'con', 'por', 'para',
  'que', 'se', 'su', 'sus', 'lo', 'mi', 'me', 'nos', 'hoy', 'ayer', 'dia', 'día', 'the', 'and'
]);

export function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !STOP.has(t));
}

export function scoreTicketMatch(queryText, ticket) {
  const q = new Set(tokenize(queryText));
  if (!q.size) return 0;
  const hay = tokenize(`${ticket.title || ''} ${ticket.description || ''} ${ticket.categoryId || ''} ${ticket.type || ''}`);
  if (!hay.length) return 0;
  let hit = 0;
  for (const t of hay) if (q.has(t)) hit += 1;
  const coverage = hit / q.size;
  const density = hit / Math.max(hay.length, 1);
  let score = coverage * 0.7 + density * 0.3;

  // Boost same-domain keywords
  if (/\b(high\s*stakes|aplicaci[oó]n|app|alerta|agenda|ticket|bit[aá]cora)\b/i.test(queryText)
    && /\b(high\s*stakes|aplicaci[oó]n|app|alerta|agenda|mejora|tecnolog|bit[aá]cora|ticket)\b/i.test(`${ticket.title} ${ticket.description}`)) {
    score += 0.28;
  }
  // Continuity phrases
  if (/\b(segu[ií]|seguimos|mismo|contin[uú]|volví|avance)\b/i.test(queryText)) {
    score += 0.08;
  }
  if (ticket.status === 'completado' || ticket.status === 'cancelado') score *= 0.55;
  return Math.min(1, score);
}

/**
 * @returns {{ ticket: object, score: number }[]}
 */
export function findRelatedTickets(queryText, tickets, { minScore = 0.28, limit = 5 } = {}) {
  return (tickets || [])
    .filter((t) => !t.archived)
    .map((ticket) => ({ ticket, score: scoreTicketMatch(queryText, ticket) }))
    .filter((x) => x.score >= minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export function shouldUpdateInsteadOfCreate(matches) {
  if (!matches?.length) return null;
  const best = matches[0];
  if (best.score >= 0.38 && best.ticket.status !== 'completado') return best;
  if (best.score >= 0.5) return best;
  return null;
}
