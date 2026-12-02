/**
 * Independent exports — no economic data.
 */

function toPlain(value) {
  if (value && typeof value.toDate === 'function') return value.toDate().toISOString();
  return value;
}

function downloadJson(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportTechnicalBitacora(bitacora, entries) {
  const payload = {
    version: 2,
    kind: 'technical_bitacora',
    exportDate: new Date().toISOString(),
    bitacora: {
      id: bitacora.id,
      name: bitacora.name,
      color: bitacora.color,
      floraStart: bitacora.floraStart,
      meta: bitacora.meta || null,
      // Personal legacy shape still supported
      entries: bitacora.entries || undefined
    },
    entries: (entries || []).map((e) => ({
      id: e.id,
      stage: e.stage,
      date: e.date,
      mood: e.mood,
      tasks: e.tasks,
      issues: e.issues,
      notes: e.notes,
      didWater: e.didWater,
      waterAmount: e.waterAmount,
      nutrients: e.nutrients,
      ph: e.ph,
      ec: e.ec,
      createdAt: toPlain(e.createdAt),
      updatedAt: toPlain(e.updatedAt)
    }))
  };
  downloadJson(`bitacora-tecnica-${bitacora.id}.json`, payload);
  return payload;
}

export function exportTickets(tickets, { from, to, categoryId } = {}) {
  let list = tickets || [];
  if (categoryId) list = list.filter((t) => t.categoryId === categoryId);
  if (from) list = list.filter((t) => (t.createdAtClient || '').slice(0, 10) >= from);
  if (to) list = list.filter((t) => (t.createdAtClient || '').slice(0, 10) <= to);
  const payload = {
    version: 1,
    kind: 'tickets_operativos',
    exportDate: new Date().toISOString(),
    filters: { from: from || null, to: to || null, categoryId: categoryId || null },
    tickets: list.map((t) => ({
      id: t.id,
      code: t.code,
      title: t.title,
      description: t.description,
      type: t.type,
      categoryId: t.categoryId,
      priority: t.priority,
      status: t.status,
      createdByUid: t.createdByUid,
      assigneeUid: t.assigneeUid,
      executorUids: t.executorUids,
      collaboratorUids: t.collaboratorUids,
      createdAt: toPlain(t.createdAt),
      startedAt: t.startedAt,
      lastProgressAt: toPlain(t.lastProgressAt),
      dueDate: t.dueDate,
      executionDate: t.executionDate,
      resolvedAt: t.resolvedAt,
      result: t.result
    }))
  };
  downloadJson('tickets-operativos.json', payload);
  return payload;
}

export function exportActivityHistory(ticketsWithEvents) {
  const payload = {
    version: 1,
    kind: 'historial_actividades',
    exportDate: new Date().toISOString(),
    items: ticketsWithEvents
  };
  downloadJson('historial-actividades.json', payload);
  return payload;
}

export function exportTeamStats(stats) {
  const payload = {
    version: 1,
    kind: 'estadisticas_equipo',
    exportDate: new Date().toISOString(),
    note: 'La duración cronológica no representa horas trabajadas.',
    stats
  };
  downloadJson('estadisticas-equipo.json', payload);
  return payload;
}

export function exportWorkspaceBackup({ workspace, members, tickets, categories, settings, bitacoras }) {
  const payload = {
    version: 1,
    kind: 'workspace_backup',
    exportDate: new Date().toISOString(),
    workspace,
    members,
    tickets,
    categories,
    settings,
    bitacoras
  };
  downloadJson(`workspace-backup-${workspace?.id || 'ws'}.json`, payload);
  return payload;
}

/** Preserve original personal export shape for compatibility. */
export function exportLegacyBitacoraJson(selectedBitacora) {
  const payload = {
    bitacora: selectedBitacora,
    exportDate: new Date().toISOString()
  };
  downloadJson(`bitacora-${selectedBitacora?.id || 'export'}.json`, payload);
  return payload;
}
