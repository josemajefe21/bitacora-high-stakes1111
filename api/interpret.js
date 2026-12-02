/**
 * Interpretación opcional con LLM (OpenAI-compatible).
 * Requiere OPENAI_API_KEY en Vercel. Sin clave → 501 (el cliente usa motor local).
 * No escribe en Firestore: solo propone JSON.
 */

function minimize(text) {
  return String(text || '')
    .replace(/\b\d{1,3}(?:[\.\s]\d{3})+(?:,\d+)?\b/g, '[IMPORTE]')
    .replace(/\$\s*\d[\d\.\s,]*/g, '[IMPORTE]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[EMAIL]')
    .slice(0, 3500);
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const apiKey = process.env.OPENAI_API_KEY || process.env.AI_API_KEY;
  const baseURL = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1';
  const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';

  if (!apiKey) {
    res.status(501).json({
      aiAvailable: false,
      error: 'Sin proveedor de IA configurado. Usá el motor local del cliente.',
      hint: 'Configurá OPENAI_API_KEY (opcional OPENAI_BASE_URL / OPENAI_MODEL) en Vercel. Costos según el proveedor; gpt-4o-mini suele ser de bajo costo.'
    });
    return;
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const text = minimize(body.text || '');
    const context = body.context || {};

    const system = `Clasificador operativo Bitácora High Stakes / CannaVital.
Respondé SOLO JSON: {"actions":[{"type":"create_ticket|add_progress|complete_ticket|register_activity|create_agenda_event|create_technical_entry|exclude_financial|needs_confirmation","title":"","description":"","categoryId":"tecnologia|cultivo|administracion|documentacion|organizacion|general","status":"pendiente|en_proceso|completado|programado","priority":"baja|media|alta","relatedTicketId":null,"executionDate":"YYYY-MM-DD","confidence":0.8,"sourceSnippet":"","uncertainties":[]}]}
No inventes personas. Excluí importes. Continuá tickets abiertos con add_progress. "trabajé en mejorar" = en_proceso.`;

    const userPrompt = `Fecha:${context.executionDate || ''} Inst:${context.workspaceId || ''}
Tickets:${JSON.stringify((context.openTickets || []).slice(0, 12))}
Users:${JSON.stringify((context.memberUsernames || []).slice(0, 20))}
Texto:\n${text}`;

    const r = await fetch(`${baseURL.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: userPrompt }
        ]
      })
    });

    if (!r.ok) {
      const errText = await r.text();
      res.status(502).json({ aiAvailable: true, error: 'Proveedor IA falló', detail: String(errText).slice(0, 500) });
      return;
    }

    const data = await r.json();
    const content = data.choices?.[0]?.message?.content || '{}';
    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch {
      res.status(502).json({ aiAvailable: true, error: 'JSON inválido del modelo' });
      return;
    }

    res.status(200).json({
      aiAvailable: true,
      engine: 'openai-compatible',
      model,
      actions: parsed.actions || [],
      raw: parsed
    });
  } catch (err) {
    res.status(500).json({ aiAvailable: true, error: err.message || 'Error interno' });
  }
};
