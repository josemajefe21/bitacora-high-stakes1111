/**
 * Bridge: institutional bitácoras (workspaces/{wid}/bitacoras) ↔ legacy UI shape.
 * Single shared source of truth — never per-user copies for institutional data.
 */
import { listInstitutionalBitacoras, listenInstitutionalEntries, saveInstitutionalEntry } from './institutionalBitacora.js';
import { listWorkspaceEntries } from '../services/bitacoraRepo.js';
import { entryId } from '../core/ids.js';

export function entriesToLegacyBuckets(flatEntries) {
  const buckets = { vege: [], flora: [], general: [] };
  for (const e of flatEntries || []) {
    const stage = buckets[e.stage] ? e.stage : 'general';
    buckets[stage].push({ ...e });
  }
  for (const stage of Object.keys(buckets)) {
    buckets[stage].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  }
  return buckets;
}

export async function loadInstitutionalBitacoraHydrated(db, workspaceId, meta) {
  const flat = await listWorkspaceEntries(db, workspaceId, meta.id);
  return {
    ...meta,
    id: meta.id,
    name: meta.name || 'Bitácora institucional',
    color: meta.color || '#2E7D4F',
    source: 'workspace',
    workspaceId,
    isInstitutional: true,
    entries: entriesToLegacyBuckets(flat),
    problems: meta.problems || [],
    floraStart: meta.floraStart || null,
    cepas: meta.cepas || [],
    extractores: meta.extractores || [],
    luces: meta.luces || [],
    tipoLuz: meta.tipoLuz || ''
  };
}

export async function listHydratedInstitutionalBitacoras(db, workspaceId) {
  const metas = await listInstitutionalBitacoras(db, workspaceId);
  const out = [];
  for (const meta of metas) {
    out.push(await loadInstitutionalBitacoraHydrated(db, workspaceId, meta));
  }
  return out;
}

/** Merge institutional bitácoras into the legacy array without wiping personal ones. */
export function mergeIntoLegacyList(personalList, institutionalList) {
  const personal = Array.isArray(personalList) ? personalList : [];
  const instIds = new Set((institutionalList || []).map((b) => b.id));
  const keptPersonal = personal.filter((b) => !instIds.has(b.id) && b.source !== 'workspace' && !b.isInstitutional);
  return [...institutionalList, ...keptPersonal];
}

export function attachInstitutionalEntriesListener(db, workspaceId, bitacoraId, onHydrated) {
  return listenInstitutionalEntries(db, workspaceId, bitacoraId, (flat) => {
    onHydrated(entriesToLegacyBuckets(flat), flat);
  });
}

export async function persistLegacyEntryToInstitution(db, firebaseNs, {
  workspaceId,
  bitacoraId,
  entry,
  stage,
  actor
}) {
  const payload = {
    ...entry,
    id: entry.id || entryId(),
    stage: stage || entry.stage || 'general',
    executedByUid: entry.executedByUid || actor.uid
  };
  return saveInstitutionalEntry(db, firebaseNs, workspaceId, bitacoraId, payload, actor);
}
