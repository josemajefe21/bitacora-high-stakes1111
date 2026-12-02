/** Deterministic and unique identifiers. */

export function randomId(prefix = '') {
  const rand = (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID().replace(/-/g, '')
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return prefix ? `${prefix}_${rand}` : rand;
}

export function entryId() {
  return randomId('entry');
}

export function ticketId() {
  return randomId('tkt');
}

export function eventId() {
  return randomId('evt');
}

export function legacyEntryId(bitacoraId, stage, date, index) {
  return `legacy_${bitacoraId}_${stage}_${date}_${index}`;
}

export function legacyProblemTicketId(bitacoraId, problemId) {
  return `legacy_${bitacoraId}_${problemId}`;
}

export function recurringOccurrenceId(templateId, date) {
  return `rec_${templateId}_${date}`;
}

export function formatTicketCode(prefix, sequence) {
  const n = Number(sequence) || 0;
  return `${prefix}-${String(n).padStart(4, '0')}`;
}
