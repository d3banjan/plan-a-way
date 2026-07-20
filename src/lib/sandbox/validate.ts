import { applyOps } from './applyOps';
import type { CalEvent, ResolvedOp, SandboxState } from './types';

export interface Conflict {
  kind: 'time_sanity' | 'overlap';
  message: string;
  opIndex?: number;
  eventIds?: string[];
}

const LOCAL_TIMESTAMP = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

function timestamp(value: unknown): number | null {
  if (typeof value !== 'string') return null;

  const match = LOCAL_TIMESTAMP.exec(value);
  if (!match) return null;

  const [, yearText, monthText, dayText, hourText, minuteText, secondText = '0'] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  const date = new Date(0);

  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, 0);

  if (
    date.getUTCFullYear() !== year
    || date.getUTCMonth() !== month - 1
    || date.getUTCDate() !== day
    || date.getUTCHours() !== hour
    || date.getUTCMinutes() !== minute
    || date.getUTCSeconds() !== second
  ) {
    return null;
  }

  return date.getTime();
}

export function validateResolved(state: SandboxState, ops: ResolvedOp[]): Conflict[] {
  const conflicts: Conflict[] = [];

  ops.forEach((op, index) => {
    if (op.op === 'add_event' || op.op === 'block_time' || op.op === 'move_event') {
      const start = timestamp(op.start);
      const end = timestamp(op.end);

      if (start !== null && end !== null && end > start) return;

      conflicts.push({
        kind: 'time_sanity',
        message: `${op.op}: start and end must be valid local timestamps with end after start`,
        opIndex: index,
      });
    }
  });

  const next = applyOps(state, ops);
  const timed: Array<{
    event: CalEvent & { start: string; end: string };
    start: number;
    end: number;
  }> = [];

  next.events.forEach((event) => {
    if (event.kind === 'note' || !event.start || !event.end) return;

    const start = timestamp(event.start);
    const end = timestamp(event.end);
    if (start === null || end === null || end <= start) return;

    timed.push({ event: event as CalEvent & { start: string; end: string }, start, end });
  });

  for (let firstIndex = 0; firstIndex < timed.length; firstIndex += 1) {
    for (let secondIndex = firstIndex + 1; secondIndex < timed.length; secondIndex += 1) {
      const first = timed[firstIndex];
      const second = timed[secondIndex];

      if (first.start < second.end && second.start < first.end) {
        conflicts.push({
          kind: 'overlap',
          message: `"${first.event.title}" overlaps "${second.event.title}"`,
          eventIds: [first.event.id, second.event.id],
        });
      }
    }
  }

  return conflicts;
}
