export type CalendarViewMode = 'day' | 'week';

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

function calendarDateUtc(date: string): Date {
  const match = /^([1-9]\d{3})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) throw new Error(`Invalid calendar date: ${date}`);

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));

  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    throw new Error(`Invalid calendar date: ${date}`);
  }

  return parsed;
}

function formatParts(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function formatUtc(date: Date): string {
  const year = date.getUTCFullYear();
  if (!Number.isFinite(date.getTime()) || year < 1000 || year > 9999) {
    throw new Error('Invalid calendar date: result is outside the supported range');
  }

  return formatParts(year, date.getUTCMonth() + 1, date.getUTCDate());
}

function shortLabel(date: Date, includeWeekday: boolean): string {
  const dateLabel = `${MONTH_NAMES[date.getUTCMonth()]} ${date.getUTCDate()}, ${date.getUTCFullYear()}`;
  return includeWeekday
    ? `${WEEKDAY_NAMES[date.getUTCDay()]}, ${dateLabel}`
    : dateLabel;
}

export function shiftCalendarDate(date: string, days: number): string {
  if (!Number.isInteger(days)) throw new Error(`Invalid day delta: ${days}`);

  const shifted = calendarDateUtc(date);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return formatUtc(shifted);
}

export function mondayOfCalendarDate(date: string): string {
  const parsed = calendarDateUtc(date);
  const offset = (parsed.getUTCDay() + 6) % 7;
  parsed.setUTCDate(parsed.getUTCDate() - offset);
  return formatUtc(parsed);
}

export function localCalendarDate(epochMs: number): string {
  const local = new Date(epochMs);
  const year = local.getFullYear();
  if (!Number.isFinite(local.getTime()) || year < 1000 || year > 9999) {
    throw new Error(`Invalid clock value: ${epochMs}`);
  }

  return formatParts(year, local.getMonth() + 1, local.getDate());
}

export function calendarNavigationDelta(
  view: CalendarViewMode,
  direction: -1 | 1,
): number {
  return direction * (view === 'week' ? 7 : 1);
}

export function calendarPeriodLabel(date: string, view: CalendarViewMode): string {
  if (view === 'day') return shortLabel(calendarDateUtc(date), true);

  const monday = mondayOfCalendarDate(date);
  return `${shortLabel(calendarDateUtc(monday), false)} – ${shortLabel(
    calendarDateUtc(shiftCalendarDate(monday, 6)),
    false,
  )}`;
}
