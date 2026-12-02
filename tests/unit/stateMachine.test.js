import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  canTransition,
  validateTransition,
  applyStatusSideEffects,
  eventTypeForTransition
} from '../../js/tickets/stateMachine.js';

describe('ticket state machine', () => {
  it('allows pending to in progress', () => {
    assert.equal(canTransition('pendiente', 'en_proceso'), true);
  });

  it('requires result and executors to complete', () => {
    const bad = validateTransition({ status: 'en_proceso' }, 'completado', {});
    assert.equal(bad.ok, false);
    const good = validateTransition({ status: 'en_proceso', executorUids: ['u1'] }, 'completado', {
      result: 'Listo',
      executorUids: ['u1']
    });
    assert.equal(good.ok, true);
  });

  it('requires reason and nextReviewAt for waiting/blocked', () => {
    const bad = validateTransition({ status: 'en_proceso' }, 'bloqueado', { reason: 'x' });
    assert.equal(bad.ok, false);
    const good = validateTransition({ status: 'en_proceso' }, 'en_espera', {
      reason: 'falta repuesto',
      nextReviewAt: '2026-12-10'
    });
    assert.equal(good.ok, true);
  });

  it('requires justification to cancel', () => {
    const bad = validateTransition({ status: 'pendiente' }, 'cancelado', {});
    assert.equal(bad.ok, false);
  });

  it('sets startedAt on first move to en_proceso', () => {
    const next = applyStatusSideEffects({ status: 'pendiente' }, 'en_proceso', {}, '2026-12-02T10:00:00.000Z');
    assert.equal(next.startedAt, '2026-12-02T10:00:00.000Z');
  });

  it('reopen clears resolvedAt but history kept elsewhere', () => {
    const next = applyStatusSideEffects({
      status: 'completado',
      resolvedAt: '2026-11-01T00:00:00.000Z',
      result: 'ok'
    }, 'en_proceso', { actorUid: 'u1' }, '2026-12-02T10:00:00.000Z');
    assert.equal(next.resolvedAt, null);
    assert.equal(next.status, 'en_proceso');
  });

  it('event types match transitions', () => {
    assert.equal(eventTypeForTransition('pendiente', 'en_proceso'), 'inicio');
    assert.equal(eventTypeForTransition('en_proceso', 'completado'), 'resolucion');
    assert.equal(eventTypeForTransition('completado', 'en_proceso'), 'reapertura');
  });
});
