/**
 * Calendar helpers for America/Argentina/Buenos_Aires.
 * Days are counted by calendar date, not 24h blocks.
 */

export const TZ_AR = 'America/Argentina/Buenos_Aires';

function partsInTz(date, timeZone = TZ_AR) {
  const d = date instanceof Date ? date : new Date(date);
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  const parts = fmt.formatToParts(d);
  const get = (type) => parts.find((p) => p.type === type)?.value;
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day'))
  };
}

/** YYYY-MM-DD in Argentina (or given tz). */
export function calendarDate(date = new Date(), timeZone = TZ_AR) {
  const { year, month, day } = partsInTz(date, timeZone);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Parse YYYY-MM-DD as a local civil date (no UTC shift). */
export function parseLocalDate(iso) {
  if (!iso || typeof iso !== 'string') return null;
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
}

/** Absolute day index for a civil date string. */
export function dayIndex(iso) {
  const d = parseLocalDate(iso);
  if (!d) return null;
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
}

/**
 * Whole calendar days from `from` to `to` (inclusive difference of dates).
 * Example: same day → 0; next day → 1.
 */
export function calendarDaysBetween(from, to, timeZone = TZ_AR) {
  const a = typeof from === 'string' && /^\d{4}-\d{2}-\d{2}/.test(from)
    ? from.slice(0, 10)
    : calendarDate(from, timeZone);
  const b = typeof to === 'string' && /^\d{4}-\d{2}-\d{2}/.test(to)
    ? to.slice(0, 10)
    : calendarDate(to, timeZone);
  const ia = dayIndex(a);
  const ib = dayIndex(b);
  if (ia == null || ib == null) return null;
  return ib - ia;
}

export function addCalendarDays(iso, days) {
  const d = parseLocalDate(iso);
  if (!d) return null;
  d.setDate(d.getDate() + Number(days));
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatDisplayDate(iso, locale = 'es-AR') {
  const d = parseLocalDate(iso) || (iso instanceof Date ? iso : new Date(iso));
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(locale, { day: '2-digit', month: 'short', year: 'numeric' });
}

export function weekBounds(baseDate = new Date(), weekOffset = 0) {
  const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate());
  d.setDate(d.getDate() + weekOffset * 7);
  const day = d.getDay();
  const weekStart = new Date(d);
  weekStart.setDate(d.getDate() - day);
  weekStart.setHours(0, 0, 0, 0);
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekStart.getDate() + 6);
  weekEnd.setHours(23, 59, 59, 999);
  return { weekStart, weekEnd };
}

export function isDateInRange(iso, start, end) {
  const d = parseLocalDate(iso);
  if (!d) return false;
  return d >= start && d <= end;
}
