import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  agingSnapshot,
  bandForDays,
  classifyAlerts,
  shouldAdvanceProgress
} from '../../js/alerts/aging.js';

const baseTicket = {
  id: 't1',
  status: 'pendiente',
  priority: 'media',
  categoryId: 'cultivo',
  createdAt: '2026-11-01T12:00:00.000Z',
  lastProgressAt: '2026-11-01T12:00:00.000Z',
  archived: false
};

describe('aging bands', () => {
  it('maps boundaries 2/3, 5/6, 9/10, 14/15', () => {
    assert.equal(bandForDays(2).level, 'verde');
    assert.equal(bandForDays(3).level, 'amarillo');
    assert.equal(bandForDays(5).level, 'amarillo');
    assert.equal(bandForDays(6).level, 'naranja');
    assert.equal(bandForDays(9).level, 'naranja');
    assert.equal(bandForDays(10).level, 'rojo');
    assert.equal(bandForDays(14).level, 'rojo');
    assert.equal(bandForDays(15).level, 'rojo_intenso');
  });

  it('freezes age when completed', () => {
    const now = new Date('2026-12-02T12:00:00.000Z');
    const snap = agingSnapshot({
      ...baseTicket,
      status: 'completado',
      createdAt: '2026-11-01T12:00:00.000Z',
      lastProgressAt: '2026-11-10T12:00:00.000Z',
      resolvedAt: '2026-11-10T12:00:00.000Z'
    }, null, now);
    assert.equal(snap.frozen, true);
    assert.equal(snap.ageDays, 9);
  });

  it('meta edits do not count as progress events', () => {
    assert.equal(shouldAdvanceProgress('edicion_meta'), false);
    assert.equal(shouldAdvanceProgress('comentario'), false);
    assert.equal(shouldAdvanceProgress('avance'), true);
    assert.equal(shouldAdvanceProgress('inicio'), true);
  });

  it('waiting tickets use nextReviewAt for intervention', () => {
    const now = new Date('2026-12-02T12:00:00.000Z');
    const due = agingSnapshot({
      ...baseTicket,
      status: 'en_espera',
      nextReviewAt: '2026-12-01'
    }, null, now);
    const future = agingSnapshot({
      ...baseTicket,
      status: 'en_espera',
      nextReviewAt: '2026-12-10'
    }, null, now);
    assert.equal(due.needsIntervention, true);
    assert.equal(future.needsIntervention, false);
  });

  it('classifyAlerts groups correctly', () => {
    const now = new Date('2026-12-02T12:00:00.000Z');
    const tickets = [
      { ...baseTicket, id: 'a', assigneeUid: null },
      { ...baseTicket, id: 'b', status: 'bloqueado', assigneeUid: 'u1' },
      { ...baseTicket, id: 'c', priority: 'critica', assigneeUid: 'u1', lastProgressAt: '2026-11-20T12:00:00.000Z' },
      { ...baseTicket, id: 'd', status: 'completado', assigneeUid: 'u1', resolvedAt: '2026-11-05T12:00:00.000Z' }
    ];
    const alerts = classifyAlerts(tickets, now);
    assert.equal(alerts.sinResponsable.length, 1);
    assert.equal(alerts.bloqueados.length, 1);
    assert.equal(alerts.criticos.length, 1);
    assert.ok(alerts.sinAvances.some((t) => t.id === 'c'));
  });
});
