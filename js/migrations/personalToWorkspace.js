import { legacyEntryId, legacyProblemTicketId } from '../core/ids.js';
import { trackWrite } from '../core/session.js';
import {
  PROBLEM_CATEGORY_MAP,
  PROBLEM_SEVERITY_TO_PRIORITY,
  PROBLEM_STATUS_MAP
} from '../tickets/constants.js';
import { formatTicketCode } from '../core/ids.js';

/**
 * Optional reversible copy of a personal bitácora into a workspace.
 * Does not invent authors or missing dates. Idempotent via deterministic ids.
 */
export async function migrateBitacoraToWorkspace(db, firebaseNs, {
  workspaceId,
  personalBitacora,
  actor,
  dryRun = false,
  runId = `mig_${Date.now()}`
} = {}) {
  if (!personalBitacora?.id) throw new Error('Bitácora inválida');
  if (!actor?.uid) throw new Error('Se requiere actor');

  const plan = {
    runId,
    workspaceId,
    sourceBitacoraId: personalBitacora.id,
    entries: [],
    tickets: [],
    dryRun
  };

  const stages = ['vege', 'flora', 'general'];
  for (const stage of stages) {
    const arr = personalBitacora.entries?.[stage] || [];
    arr.forEach((entry, index) => {
      const id = legacyEntryId(personalBitacora.id, stage, entry.date || 'nodate', index);
      plan.entries.push({
        id,
        stage,
        date: entry.date || null,
        mood: entry.mood ?? null,
        tasks: entry.tasks || '',
        issues: entry.issues || '',
        notes: entry.notes || '',
        didWater: !!entry.didWater,
        waterAmount: entry.waterAmount || '',
        nutrients: entry.nutrients || '',
        ph: entry.ph || '',
        ec: entry.ec || '',
        createdAt: entry.createdAt || null,
        updatedAt: entry.updatedAt || null,
        createdBy: null,
        importedBy: actor.uid,
        legacy: { source: 'personal_bitacora', bitacoraId: personalBitacora.id, stage, index }
      });
    });
  }

  const problems = personalBitacora.problems || [];
  for (const problem of problems) {
    const id = legacyProblemTicketId(personalBitacora.id, problem.id || 'unknown');
    plan.tickets.push({
      id,
      title: problem.title || 'Problema migrado',
      description: problem.description || '',
      type: 'problema',
      categoryId: PROBLEM_CATEGORY_MAP[problem.category] || 'general',
      priority: PROBLEM_SEVERITY_TO_PRIORITY[problem.severity] || 'media',
      status: PROBLEM_STATUS_MAP[problem.status] || 'pendiente',
      result: problem.solution || null,
      createdAtClient: problem.createdAt || null,
      resolvedAt: problem.resolvedAt || null,
      startedAt: null,
      createdByUid: null,
      executorUids: [],
      legacy: {
        source: 'personal_problem',
        bitacoraId: personalBitacora.id,
        problemId: problem.id,
        original: problem
      }
    });
  }

  if (dryRun) return plan;

  const wsRef = db.collection('workspaces').doc(workspaceId);
  const bitRef = wsRef.collection('bitacoras').doc(personalBitacora.id);
  const runRef = wsRef.collection('migrationRuns').doc(runId);

  const existingRun = await runRef.get();
  if (existingRun.exists && existingRun.data().status === 'completed') {
    return { ...plan, skipped: true, reason: 'migration_already_completed' };
  }

  await trackWrite(bitRef.set({
    id: personalBitacora.id,
    name: personalBitacora.name,
    color: personalBitacora.color || null,
    source: 'workspace',
    migratedFrom: `users/${actor.uid}/bitacoras/${personalBitacora.id}`,
    createdAt: personalBitacora.createdAt || null,
    importedAt: firebaseNs.firestore.FieldValue.serverTimestamp(),
    importedBy: actor.uid,
    meta: {
      floraStart: personalBitacora.floraStart || null,
      cepas: personalBitacora.cepas || [],
      tipoCultivo: personalBitacora.tipoCultivo || null
    }
  }, { merge: true }));

  // Entries in chunks of 400
  for (let i = 0; i < plan.entries.length; i += 400) {
    const chunk = plan.entries.slice(i, i + 400);
    const batch = db.batch();
    for (const entry of chunk) {
      const ref = bitRef.collection('entries').doc(entry.id);
      batch.set(ref, {
        ...entry,
        importedAt: firebaseNs.firestore.FieldValue.serverTimestamp()
      }, { merge: true });
    }
    await trackWrite(batch.commit());
  }

  // Problem tickets
  const cRef = wsRef.collection('settings').doc('counters');
  for (const t of plan.tickets) {
    const existing = await wsRef.collection('tickets').doc(t.id).get();
    if (existing.exists) continue;
    await trackWrite(db.runTransaction(async (tx) => {
      const cSnap = await tx.get(cRef);
      const seq = (cSnap.exists ? (cSnap.data().ticketSeq || 0) : 0) + 1;
      const code = formatTicketCode('CV', seq);
      const tRef = wsRef.collection('tickets').doc(t.id);
      tx.set(tRef, {
        ...t,
        code,
        workspaceId,
        bitacoraId: personalBitacora.id,
        assigneeUid: null,
        collaboratorUids: [],
        closedByUid: null,
        createdAt: firebaseNs.firestore.FieldValue.serverTimestamp(),
        lastActivityAt: firebaseNs.firestore.FieldValue.serverTimestamp(),
        lastProgressAt: firebaseNs.firestore.FieldValue.serverTimestamp(),
        dueDate: null,
        nextReviewAt: null,
        executionDate: null,
        evidences: [],
        relatedTicketIds: [],
        archived: false,
        rev: 1,
        lastEventId: `evt_mig_${t.id}`,
        participantUids: [actor.uid],
        importedBy: actor.uid
      });
      tx.set(tRef.collection('events').doc(`evt_mig_${t.id}`), {
        id: `evt_mig_${t.id}`,
        type: 'creacion',
        actorUid: actor.uid,
        at: firebaseNs.firestore.FieldValue.serverTimestamp(),
        payload: { migrated: true, legacyProblemId: t.legacy?.problemId || null }
      });
      tx.set(cRef, { ticketSeq: seq, updatedAt: firebaseNs.firestore.FieldValue.serverTimestamp() }, { merge: true });
    }));
  }

  await trackWrite(runRef.set({
    runId,
    workspaceId,
    sourceBitacoraId: personalBitacora.id,
    entryIds: plan.entries.map((e) => e.id),
    ticketIds: plan.tickets.map((t) => t.id),
    status: 'completed',
    actorUid: actor.uid,
    completedAt: firebaseNs.firestore.FieldValue.serverTimestamp()
  }));

  return { ...plan, skipped: false };
}

export async function revertMigration(db, workspaceId, runId) {
  const runRef = db.collection('workspaces').doc(workspaceId).collection('migrationRuns').doc(runId);
  const snap = await runRef.get();
  if (!snap.exists) throw new Error('Ejecución de migración no encontrada');
  const data = snap.data();
  const bitRef = db.collection('workspaces').doc(workspaceId).collection('bitacoras').doc(data.sourceBitacoraId);

  for (let i = 0; i < (data.entryIds || []).length; i += 400) {
    const chunk = data.entryIds.slice(i, i + 400);
    const batch = db.batch();
    for (const id of chunk) batch.delete(bitRef.collection('entries').doc(id));
    await batch.commit();
  }

  for (const tid of (data.ticketIds || [])) {
    const tRef = db.collection('workspaces').doc(workspaceId).collection('tickets').doc(tid);
    const events = await tRef.collection('events').get();
    const batch = db.batch();
    events.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(tRef);
    await batch.commit();
  }

  // Keep workspace bitácora metadata unless empty — mark reverted
  await runRef.set({
    status: 'reverted',
    revertedAt: new Date().toISOString()
  }, { merge: true });

  return { ok: true, runId };
}
