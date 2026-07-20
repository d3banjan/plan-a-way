import type { CalEvent, ResolvedOp } from '../sandbox/types';
import { mondayOfCalendarDate, shiftCalendarDate } from '../calendar/date';

export interface DayColumn {
  date: string;
  events: CalEvent[];
}

export interface GhostBatch {
  added: CalEvent[];
  movedTo: Record<string, { start: string; end: string }>;
  removed: Set<string>;
}

export type CardGhost = 'add' | 'remove' | 'move' | null;

export interface CalendarCardItem {
  key: string;
  event: CalEvent;
  ghost: CardGhost;
}

export interface HourBand {
  hour: number;
  cardsByDate: Record<string, CalendarCardItem[]>;
}

const dayOf = (iso: string): string => iso.slice(0, 10);

export function toColumns(events: CalEvent[], view: 'day' | 'week', anchorDate: string): DayColumn[] {
  const dates = view === 'day'
    ? [anchorDate]
    : (() => {
        const monday = mondayOfCalendarDate(anchorDate);
        return Array.from(
          { length: 7 },
          (_, index) => shiftCalendarDate(monday, index),
        );
      })();

  return dates.map((date) => ({
    date,
    events: events
      .filter((event) => event.start && dayOf(event.start) === date)
      .sort((left, right) => (left.start ?? '').localeCompare(right.start ?? '')),
  }));
}

export function ghostFromOps(ops: ResolvedOp[]): GhostBatch {
  const added: CalEvent[] = [];
  const movedTo: GhostBatch['movedTo'] = {};
  const removed = new Set<string>();

  for (const op of ops) {
    switch (op.op) {
      case 'add_event':
        added.push({
          id: op.id,
          kind: 'event',
          title: op.title,
          start: op.start,
          end: op.end,
          location: op.location,
          emoji: op.emoji,
        });
        break;
      case 'block_time':
        added.push({
          id: op.id,
          kind: 'block',
          title: op.title,
          start: op.start,
          end: op.end,
          emoji: op.emoji,
        });
        break;
      case 'add_note':
        added.push({
          id: op.id,
          kind: 'note',
          title: op.title,
          body: op.body,
          start: op.start,
          end: null,
          emoji: op.emoji,
        });
        break;
      case 'move_event':
        movedTo[op.id] = { start: op.start, end: op.end };
        break;
      case 'delete_event':
        removed.add(op.id);
        break;
    }
  }

  return { added, movedTo, removed };
}

export function cardReasonsFromOps(ops: ResolvedOp[]): Record<string, string> {
  const reasons: Record<string, string> = {};

  for (const op of ops) {
    if (!op.reason) continue;

    if (op.op === 'move_event') {
      reasons[`current-${op.id}`] = op.reason;
      reasons[`move-${op.id}`] = op.reason;
    } else if (op.op === 'delete_event') {
      reasons[`current-${op.id}`] = op.reason;
    } else {
      reasons[`add-${op.id}`] = op.reason;
    }
  }

  return reasons;
}

export function cardsForDate(
  date: string,
  events: CalEvent[],
  ghost: GhostBatch | null,
): CalendarCardItem[] {
  const current = events
    .filter((event) => event.start && dayOf(event.start) === date)
    .map((event): CalendarCardItem => ({
      key: `current-${event.id}`,
      event,
      ghost: ghost?.movedTo[event.id] || ghost?.removed.has(event.id) ? 'remove' : null,
    }));

  const moved = ghost
    ? events.flatMap((event): CalendarCardItem[] => {
        const destination = ghost.movedTo[event.id];
        if (!destination || dayOf(destination.start) !== date) return [];
        return [{
          key: `move-${event.id}`,
          event: { ...event, start: destination.start, end: destination.end },
          ghost: 'move',
        }];
      })
    : [];

  const added = (ghost?.added ?? [])
    .filter((event) => event.start && dayOf(event.start) === date)
    .map((event): CalendarCardItem => ({ key: `add-${event.id}`, event, ghost: 'add' }));

  return [...current, ...moved, ...added].sort((left, right) => {
    const byStart = (left.event.start ?? '').localeCompare(right.event.start ?? '');
    return byStart || left.key.localeCompare(right.key);
  });
}

const MINUTE_MS = 60_000;
const pad2 = (value: number): string => String(value).padStart(2, '0');

// Treat local wall-clock strings as UTC for arithmetic so duration/day math is
// deterministic and offset-free (no DST drift). Not a timezone conversion.
function wallClockMs(iso: string): number {
  const [datePart, timePart = '00:00:00'] = iso.split('T');
  const [year, month, day] = datePart.split('-').map(Number);
  const [hour, minute, second = 0] = timePart.split(':').map(Number);
  return Date.UTC(year, month - 1, day, hour, minute, second);
}

function wallClockIso(ms: number): string {
  const dt = new Date(ms);
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}T${pad2(dt.getUTCHours())}:${pad2(dt.getUTCMinutes())}:${pad2(dt.getUTCSeconds())}`;
}

// Direct-manipulation drop: place a timed event at (date, hour), keeping its
// minute-of-hour and duration. Callers must not pass notes (end === null gives
// a synthetic 30-minute span, which is not a valid note).
export function moveEventToSlot(event: CalEvent, date: string, hour: number): ResolvedOp {
  const minute = event.start ? Number(event.start.slice(14, 16)) : 0;
  const durationMs = event.start && event.end
    ? wallClockMs(event.end) - wallClockMs(event.start)
    : 30 * MINUTE_MS;
  const start = `${date}T${pad2(hour)}:${pad2(minute)}:00`;
  const end = wallClockIso(wallClockMs(start) + durationMs);
  return { op: 'move_event', id: event.id, start, end };
}

export function toHourBands(
  dates: string[],
  cardsByDate: Readonly<Record<string, CalendarCardItem[]>>,
): HourBand[] {
  const cardsByHour = new Map<number, Record<string, CalendarCardItem[]>>();

  for (const date of dates) {
    for (const item of cardsByDate[date] ?? []) {
      const hour = item.event.start ? Number(item.event.start.slice(11, 13)) : 0;
      const band = cardsByHour.get(hour) ?? {};
      (band[date] ??= []).push(item);
      cardsByHour.set(hour, band);
    }
  }

  return [...cardsByHour.entries()]
    .sort(([left], [right]) => left - right)
    .map(([hour, band]) => ({
      hour,
      cardsByDate: Object.fromEntries(dates.map((date) => [date, band[date] ?? []])),
    }));
}
