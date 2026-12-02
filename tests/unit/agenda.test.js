import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { classifyDayEvents } from '../../js/agenda/events.js';
import { ticketCalendarMarkers } from '../../js/agenda/integration.js';
import { dueReminders } from '../../js/notifications/service.js';
import { TZ_AR, calendarDaysBetween } from '../../js/core/dates.js';
import { recurringOccurrenceId } from '../../js/core/ids.js';

describe('agenda TZ and classification', () => {
  it('uses Tucuman timezone constant', () => {
    assert.equal(TZ_AR, 'America/Argentina/Tucuman');
  });

  it('does not auto-complete planned after date passes', () => {
    const events = [
      { id: '1', scheduledDate: '2026-11-01', status: 'planificado', kind: 'individual' },
      { id: '2', scheduledDate: '2026-11-01', status: 'realizado', kind: 'colectiva', actualParticipantUids: ['a', 'b', 'c'] }
    ];
    const day = classifyDayEvents(events, '2026-11-01');
    assert.equal(day.planned.length, 1);
    assert.equal(day.done.length, 1);
    assert.equal(day.collective.length, 1);
    assert.equal(day.overduePlanned.length, 1);
  });

  it('collective activity stays one event with three participants', () => {
    const events = [{
      id: 'c1',
      scheduledDate: '2026-12-01',
      status: 'realizado',
      kind: 'colectiva',
      actualParticipantUids: ['u1', 'u2', 'u3']
    }];
    const day = classifyDayEvents(events, '2026-12-01');
    assert.equal(day.collective.length, 1);
    assert.equal(day.collective[0].actualParticipantUids.length, 3);
  });

  it('ticket markers do not duplicate ticket documents', () => {
    const markers = ticketCalendarMarkers([
      { id: 't1', title: 'X', code: 'CV-0001', dueDate: '2026-12-10', nextReviewAt: '2026-12-05', status: 'en_proceso' }
    ]);
    assert.equal(markers.length, 2);
    assert.ok(markers.every((m) => m.virtual && m.ticketId === 't1'));
  });

  it('recurring occurrence ids are deterministic', () => {
    assert.equal(recurringOccurrenceId('r1', '2026-12-05'), 'rec_r1_2026-12-05');
  });

  it('dueReminders only within window before event', () => {
    const now = new Date('2026-12-01T12:00:00');
    const due = dueReminders([{
      id: 'e1',
      title: 'Limpieza',
      scheduledDate: '2026-12-02',
      scheduledTime: '10:00',
      status: 'planificado',
      reminders: ['day']
    }], now);
    assert.ok(due.length >= 1);
  });

  it('calendar day math still works', () => {
    assert.equal(calendarDaysBetween('2026-12-01', '2026-12-02'), 1);
  });
});
