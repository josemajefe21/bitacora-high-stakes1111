import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { upsertEntryInStage, countRegisteredDays, countRecords, ensureEntryIds } from '../../js/services/bitacoraRepo.js';
import { legacyEntryId, legacyProblemTicketId, recurringOccurrenceId } from '../../js/core/ids.js';
import { computeTeamStats } from '../../js/analytics/teamStats.js';

describe('entry upsert / counts', () => {
  it('asks when same day exists', () => {
    const r = upsertEntryInStage([{ id: '1', date: '2026-12-02' }], { id: '2', date: '2026-12-02' }, { mode: 'ask' });
    assert.equal(r.action, 'needs_choice');
  });

  it('can add second entry same day', () => {
    const r = upsertEntryInStage([{ id: '1', date: '2026-12-02' }], { id: '2', date: '2026-12-02' }, { mode: 'add' });
    assert.equal(r.entries.length, 2);
    assert.equal(countRecords(r.entries), 2);
    assert.equal(countRegisteredDays(r.entries), 1);
  });

  it('ensureEntryIds assigns missing ids', () => {
    const b = ensureEntryIds({ entries: { vege: [{ date: '2026-01-01' }], flora: [], general: [] } });
    assert.ok(b.entries.vege[0].id);
  });
});

describe('deterministic migration / recurring ids', () => {
  it('legacy entry ids are stable', () => {
    assert.equal(
      legacyEntryId('b1', 'vege', '2026-01-01', 0),
      legacyEntryId('b1', 'vege', '2026-01-01', 0)
    );
  });

  it('legacy problem ticket ids are stable', () => {
    assert.equal(legacyProblemTicketId('b1', 'p1'), 'legacy_b1_p1');
  });

  it('recurring occurrence ids prevent duplicates', () => {
    assert.equal(recurringOccurrenceId('tpl1', '2026-12-01'), 'rec_tpl1_2026-12-01');
  });
});

describe('team stats collective counting', () => {
  it('counts each ticket once collectively with multiple executors', () => {
    const stats = computeTeamStats([
      {
        id: 't1',
        status: 'completado',
        createdByUid: 'a',
        executorUids: ['a', 'b'],
        categoryId: 'cultivo',
        createdAt: '2026-11-01T00:00:00.000Z',
        resolvedAt: '2026-11-05T00:00:00.000Z'
      }
    ], [{ uid: 'a', displayName: 'A' }, { uid: 'b', displayName: 'B' }]);
    assert.equal(stats.collective.ticketsTotal, 1);
    assert.equal(stats.collective.ticketsCompleted, 1);
    assert.equal(stats.individuals.find((p) => p.uid === 'a').executed, 1);
    assert.equal(stats.individuals.find((p) => p.uid === 'b').executed, 1);
  });
});
