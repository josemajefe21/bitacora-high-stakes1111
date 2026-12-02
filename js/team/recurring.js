import { recurringOccurrenceId } from '../core/ids.js';
import { addCalendarDays, calendarDate } from '../core/dates.js';
import { trackWrite } from '../core/session.js';
import { createTicket } from '../tickets/service.js';

const FREQUENCIES = {
  daily: 1,
  weekly: 7,
  biweekly: 14,
  monthly: 30
};

export function nextDateAfter(dateIso, frequency) {
  const days = FREQUENCIES[frequency];
  if (!days) throw new Error(`Frecuencia no soportada: ${frequency}`);
  return addCalendarDays(dateIso, days);
}

/**
 * Generate due occurrences when the app opens.
 * Deterministic ids prevent duplicates under concurrent clients.
 * Limitation: no background scheduler — only runs on open.
 */
export async function generateDueOccurrences(db, firebaseNs, workspaceId, templates, actor, {
  today = calendarDate(),
  maxCatchUp = 3
} = {}) {
  const created = [];
  for (const template of templates || []) {
    if (!template.active) continue;
    let cursor = (template.nextRunDate || today).slice(0, 10);
    let guard = 0;
    while (cursor <= today && guard < maxCatchUp) {
      const occId = recurringOccurrenceId(template.id, cursor);
      const tRef = db.collection('workspaces').doc(workspaceId).collection('tickets').doc(occId);
      const existing = await tRef.get();
      if (!existing.exists) {
        try {
          await createTicket(db, firebaseNs, workspaceId, {
            id: occId,
            title: template.title,
            description: template.description || '',
            type: template.type || 'control',
            categoryId: template.categoryId || 'general',
            priority: template.priority || 'media',
            assigneeUid: template.assigneeUid || null,
            dueDate: cursor,
            status: 'pendiente'
          }, actor);
          created.push(occId);
        } catch (err) {
          // Concurrent create: treat as success if doc now exists
          const again = await tRef.get();
          if (!again.exists) throw err;
        }
      }
      cursor = nextDateAfter(cursor, template.frequency);
      guard += 1;
    }
    if (template.id) {
      await trackWrite(
        db.collection('workspaces').doc(workspaceId)
          .collection('recurringTemplates').doc(template.id)
          .set({ nextRunDate: cursor, updatedAt: firebaseNs.firestore.FieldValue.serverTimestamp() }, { merge: true })
      );
    }
  }
  return created;
}

export async function saveTemplate(db, firebaseNs, workspaceId, template, actor) {
  const id = template.id || `recurring_${Date.now().toString(36)}`;
  const ref = db.collection('workspaces').doc(workspaceId).collection('recurringTemplates').doc(id);
  await trackWrite(ref.set({
    id,
    title: template.title,
    description: template.description || '',
    frequency: template.frequency || 'weekly',
    categoryId: template.categoryId || 'general',
    type: template.type || 'control',
    priority: template.priority || 'media',
    assigneeUid: template.assigneeUid || null,
    nextRunDate: template.nextRunDate || calendarDate(),
    active: template.active !== false,
    createdByUid: actor.uid,
    updatedAt: firebaseNs.firestore.FieldValue.serverTimestamp()
  }, { merge: true }));
  return id;
}

export async function listTemplates(db, workspaceId) {
  const snap = await db.collection('workspaces').doc(workspaceId).collection('recurringTemplates').get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}
