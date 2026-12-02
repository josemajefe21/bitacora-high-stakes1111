/**
 * Minimiza y excluye información financiera antes de persistir o enviar a IA.
 * High Stakes no es Ventas CannaVital.
 */

const FINANCIAL_RE = /(\$|\bARS\b|\bUSD\b|\bpesos?\b|\bsueldo\b|\bpag(?:o|amos|ué|ar)\b|\brecibo\b|\bingresos?\b|\bsaldos?\b|\b300[\.\s]?000\b|\b\d{1,3}(?:[\.\s]\d{3})+(?:,\d+)?\b|\b\d+\s*mil\b)/gi;

const FINANCIAL_CONTEXT_RE = /\b(pago|pagamos|pagar|recibo|sueldo|ingresos?|saldos?|dispensa|packs?\s+dispensados?|n[uú]meros|conciliaci[oó]n|plata)\b/i;

export function detectFinancial(text) {
  const raw = String(text || '');
  const hits = [];
  let m;
  const re = new RegExp(FINANCIAL_RE.source, 'gi');
  while ((m = re.exec(raw))) {
    hits.push({ index: m.index, match: m[0] });
  }
  return {
    hasFinancial: hits.length > 0 || FINANCIAL_CONTEXT_RE.test(raw),
    hits
  };
}

/** Redacta importes y deja solo la actividad administrativa. */
export function redactFinancial(text) {
  const raw = String(text || '');
  const { hasFinancial } = detectFinancial(raw);
  if (!hasFinancial) {
    return { text: raw, redacted: false, notice: null, adminWork: null };
  }

  const redacted = raw
    .replace(/\b\d{1,3}(?:[\.\s]\d{3})+(?:,\d+)?\b/g, '[IMPORTE EXCLUIDO]')
    .replace(/\$\s*\d[\d\.\s,]*/g, '[IMPORTE EXCLUIDO]')
    .replace(/\b\d+\s*mil\b/gi, '[IMPORTE EXCLUIDO]');

  const adminWork = summarizeAdminWork(raw);

  return {
    text: redacted,
    redacted: true,
    notice: 'Se detectó información económica. Los importes/pagos/saldos no se guardan en High Stakes; gestioná eso en Ventas CannaVital.',
    adminWork
  };
}

function summarizeAdminWork(raw) {
  const bits = [];
  if (/\b(n[uú]meros|concili|al\s+d[ií]a|verificar|revis)\b/i.test(raw)) {
    bits.push('conciliación / números al día');
  }
  if (/\b(pago|pagamos|gestiono\s+pagos)\b/i.test(raw)) {
    bits.push('gestión de pagos administrativos');
  }
  if (/\b(dispensa|packs?|ingresos?\s+que\s+no\s+aparecen)\b/i.test(raw)) {
    bits.push('regularización de registros de dispensa (sin cifras)');
  }
  if (!bits.length) bits.push('trabajo administrativo con componente económico excluido');
  return bits.join('; ');
}

/** Texto mínimo para enviar a un proveedor externo (si existe). */
export function minimizeForExternalAI(text, { maxChars = 4000 } = {}) {
  const { text: redacted } = redactFinancial(text);
  const cleaned = redacted
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[EMAIL]')
    .replace(/\b\d{10,}\b/g, '[ID]');
  return cleaned.slice(0, maxChars);
}
