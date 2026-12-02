import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calendarDate,
  calendarDaysBetween,
  parseLocalDate,
  addCalendarDays,
  dayIndex
} from '../../js/core/dates.js';

describe('dates AR calendar', () => {
  it('counts same day as 0', () => {
    assert.equal(calendarDaysBetween('2026-12-02', '2026-12-02'), 0);
  });

  it('counts next day as 1', () => {
    assert.equal(calendarDaysBetween('2026-12-02', '2026-12-03'), 1);
  });

  it('band boundaries use calendar days not 24h blocks', () => {
    // 23:30 AR on day 0 vs 00:30 AR on day 2 → still 2 calendar days from date strings
    assert.equal(calendarDaysBetween('2026-12-01', '2026-12-03'), 2);
  });

  it('parseLocalDate does not shift to UTC previous day', () => {
    const d = parseLocalDate('2026-12-02');
    assert.equal(d.getFullYear(), 2026);
    assert.equal(d.getMonth(), 11);
    assert.equal(d.getDate(), 2);
  });

  it('addCalendarDays crosses month', () => {
    assert.equal(addCalendarDays('2026-01-31', 1), '2026-02-01');
  });

  it('dayIndex is monotonic', () => {
    assert.ok(dayIndex('2026-12-03') > dayIndex('2026-12-02'));
  });

  it('calendarDate returns YYYY-MM-DD', () => {
    const s = calendarDate(new Date('2026-06-15T15:00:00-03:00'));
    assert.match(s, /^\d{4}-\d{2}-\d{2}$/);
  });
});
