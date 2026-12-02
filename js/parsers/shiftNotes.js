/**
 * Parsea notas libres de jornada → borradores de tickets.
 * No cronometra personas: solo trazabilidad de trabajo e iniciativas.
 */

const CATEGORY_RULES = [
  { id: 'cultivo', re: /\b(riego|vege|flora|cepa|cultivo|carpa|enfrasc|hell'?s?\s*slapz|agua\s*sin\s*cloro)\b/i },
  { id: 'administracion', re: /\b(pago|pagamos|recibo|sueldo|n[uú]meros|dispensa|packs?|ingresos?|plata|\$|pesos)\b/i },
  { id: 'logistica', re: /\b(pipo|papaya|\bRB\b|dispensado|entrega|retiro)\b/i },
  { id: 'documentacion', re: /\b(instagram|contenido|post|redes|sube)\b/i },
  { id: 'tecnologia', re: /\b(aplicaci[oó]n|app|ticket|agenda|bit[aá]cora|registro|mejora|software)\b/i },
  { id: 'organizacion', re: /\b(actividad\s*compartida|d[ií]a\s*compartido|equipo|supervis)\b/i }
];

function guessCategory(text) {
  for (const rule of CATEGORY_RULES) {
    if (rule.re.test(text)) return rule.id;
  }
  return 'general';
}

function guessType(text) {
  if (/\b(problema|faltan|no\s+aparecen|no\s+est[aá]n\s+anotados|bloquead)\b/i.test(text)) {
    return 'problema';
  }
  if (/\b(mejora|imposiendo|nueva\s+posibilidad|objetiv[oa])\b/i.test(text)) {
    return 'mejora';
  }
  if (/\b(seguimiento|al\s+d[ií]a|dejar\s+al\s+d[ií]a)\b/i.test(text)) {
    return 'seguimiento';
  }
  if (/\b(decisi[oó]n|tengo\s+que\s+saber)\b/i.test(text)) {
    return 'decision';
  }
  return 'actividad_realizada';
}

function guessPriority(text, type) {
  if (type === 'problema' || /\bfaltan\b|\bcr[ií]tic/i.test(text)) return 'alta';
  if (type === 'mejora') return 'media';
  return 'media';
}

function titleFromBlock(block) {
  const lines = block.split(/\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return 'Actividad';
  const first = lines[0].replace(/^[-*•]\s*/, '');
  if (first.length <= 100) return first;
  return first.slice(0, 97) + '…';
}

function splitBlocks(raw) {
  const text = String(raw || '').replace(/\r\n/g, '\n').trim();
  if (!text) return [];

  // Bloques separados por línea en blanco
  let blocks = text.split(/\n\s*\n+/).map((b) => b.trim()).filter(Boolean);

  // Si vino todo pegado, partir por líneas cortas tipo título
  if (blocks.length === 1) {
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    const rebuilt = [];
    let buf = [];
    for (const line of lines) {
      const looksTitle = line.length <= 60 && !/[.:,;]$/.test(line) && buf.length;
      if (looksTitle && buf.join(' ').length > 40) {
        rebuilt.push(buf.join('\n'));
        buf = [line];
      } else {
        buf.push(line);
      }
    }
    if (buf.length) rebuilt.push(buf.join('\n'));
    if (rebuilt.length > 1) blocks = rebuilt;
  }

  return blocks;
}

/**
 * @param {string} raw
 * @param {{ executionDate?: string|null }} [opts]
 * @returns {{ items: Array<object>, narrative: string, report: object|null }}
 */
export function parseShiftNotes(raw, opts = {}) {
  const narrative = String(raw || '').trim();
  const blocks = splitBlocks(narrative);
  const executionDate = opts.executionDate || null;

  const items = blocks.map((block, index) => {
    const type = guessType(block);
    return {
      key: `item-${index + 1}`,
      title: titleFromBlock(block),
      description: block,
      type,
      categoryId: guessCategory(block),
      priority: guessPriority(block, type),
      status: type === 'problema' || type === 'seguimiento' || type === 'decision' || type === 'mejora'
        ? 'pendiente'
        : 'completado',
      result: type === 'actividad_realizada' ? block : null,
      executionDate: type === 'actividad_realizada' ? executionDate : null
    };
  });

  const report = narrative
    ? {
        key: 'report',
        title: `Reporte de jornada${executionDate ? ` · ${executionDate}` : ''}`,
        description: narrative,
        type: 'actividad_realizada',
        categoryId: 'documentacion',
        priority: 'media',
        status: 'completado',
        result: `Reporte generado automáticamente (${items.length} ítem${items.length === 1 ? '' : 's'}).`,
        executionDate
      }
    : null;

  return { items, narrative, report };
}

export function previewShiftNotes(raw, opts = {}) {
  const parsed = parseShiftNotes(raw, opts);
  return {
    ...parsed,
    preview: [
      ...(parsed.report ? [parsed.report] : []),
      ...parsed.items
    ]
  };
}
