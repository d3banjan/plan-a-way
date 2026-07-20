import type { CalEvent, ISODateTime, ResolvedOp, SandboxState } from './types';

export type RawOp =
  | { op: 'add_event'; title: string; start: ISODateTime; end: ISODateTime; location?: string; emoji?: string; reason?: string }
  | { op: 'move_event'; target: string; start?: ISODateTime; end?: ISODateTime; anchor?: { relation: 'before' | 'after'; ref: string; bufferMin?: number }; reason?: string }
  | { op: 'delete_event'; target: string; reason?: string }
  | { op: 'block_time'; label: string; start: ISODateTime; end: ISODateTime; emoji?: string; reason?: string }
  | { op: 'add_note'; text: string; anchor: { relation: 'before' | 'after' | 'at'; ref?: string; time?: ISODateTime }; emoji?: string; reason?: string };

export interface ResolveError {
  index: number;
  op: string;
  message: string;
}

const tokens = (value: string): string[] =>
  value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);

export function resolveReference(
  state: SandboxState,
  ref: string,
): { event: CalEvent } | { error: string } {
  const refTokens = new Set(tokens(ref));
  if (refTokens.size === 0) return { error: 'empty reference' };

  let best: CalEvent | null = null;
  let bestScore = 0;
  let tie = false;

  for (const event of state.events) {
    const overlap = tokens(event.title).filter((token) => refTokens.has(token)).length;
    if (overlap === 0) continue;

    if (overlap > bestScore) {
      best = event;
      bestScore = overlap;
      tie = false;
    } else if (overlap === bestScore) {
      tie = true;
    }
  }

  if (!best) return { error: `no event matches "${ref}"` };
  if (tie) return { error: `"${ref}" is ambiguous` };
  return { event: best };
}

const MINUTE_MS = 60_000;

function toDate(time: ISODateTime): Date {
  return new Date(time + (time.length === 16 ? ':00' : ''));
}

function toISO(date: Date): ISODateTime {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function shift(time: ISODateTime, minutes: number): ISODateTime {
  return toISO(new Date(toDate(time).getTime() + minutes * MINUTE_MS));
}

function durationMin(event: CalEvent): number {
  if (!event.start || !event.end) return 30;
  return Math.round((toDate(event.end).getTime() - toDate(event.start).getTime()) / MINUTE_MS);
}

function requireAnchorBoundary(
  event: CalEvent,
  relation: 'before' | 'after' | 'at',
): { time: ISODateTime } | { error: string } {
  const boundary = relation === 'after' ? 'end' : 'start';
  const time = event[boundary];
  return time === null
    ? { error: `anchor "${event.title}" has no ${boundary} time` }
    : { time };
}

export function resolveOps(
  state: SandboxState,
  ops: RawOp[],
  nextId: () => string,
): { resolved: ResolvedOp[]; errors: ResolveError[] } {
  const resolved: ResolvedOp[] = [];
  const errors: ResolveError[] = [];

  ops.forEach((op, index) => {
    try {
      switch (op.op) {
        case 'add_event':
          resolved.push({
            op: 'add_event',
            id: nextId(),
            title: op.title,
            start: op.start,
            end: op.end,
            location: op.location,
            emoji: op.emoji,
            reason: op.reason,
          });
          break;
        case 'block_time':
          resolved.push({
            op: 'block_time',
            id: nextId(),
            title: op.label,
            start: op.start,
            end: op.end,
            emoji: op.emoji,
            reason: op.reason,
          });
          break;
        case 'delete_event': {
          const target = resolveReference(state, op.target);
          if ('error' in target) {
            errors.push({ index, op: op.op, message: target.error });
            break;
          }
          resolved.push({ op: 'delete_event', id: target.event.id, reason: op.reason });
          break;
        }
        case 'move_event': {
          const target = resolveReference(state, op.target);
          if ('error' in target) {
            errors.push({ index, op: op.op, message: target.error });
            break;
          }

          const duration = durationMin(target.event);
          let start: ISODateTime;
          let end: ISODateTime;

          if (op.anchor) {
            const anchor = resolveReference(state, op.anchor.ref);
            if ('error' in anchor) {
              errors.push({ index, op: op.op, message: anchor.error });
              break;
            }

            const buffer = op.anchor.bufferMin ?? 0;
            const anchorTime = requireAnchorBoundary(anchor.event, op.anchor.relation);
            if ('error' in anchorTime) {
              errors.push({ index, op: op.op, message: anchorTime.error });
              break;
            }
            if (op.anchor.relation === 'after') {
              start = shift(anchorTime.time, buffer);
              end = shift(start, duration);
            } else {
              end = shift(anchorTime.time, -buffer);
              start = shift(end, -duration);
            }
          } else if (op.start && op.end) {
            start = op.start;
            end = op.end;
          } else if (op.start) {
            start = op.start;
            end = shift(op.start, duration);
          } else {
            errors.push({ index, op: op.op, message: 'move_event needs times or an anchor' });
            break;
          }

          resolved.push({
            op: 'move_event',
            id: target.event.id,
            start,
            end,
            reason: op.reason,
          });
          break;
        }
        case 'add_note': {
          let time: ISODateTime;
          if (op.anchor.time) {
            time = op.anchor.time;
          } else if (op.anchor.ref) {
            const anchor = resolveReference(state, op.anchor.ref);
            if ('error' in anchor) {
              errors.push({ index, op: op.op, message: anchor.error });
              break;
            }
            const anchorTime = requireAnchorBoundary(anchor.event, op.anchor.relation);
            if ('error' in anchorTime) {
              errors.push({ index, op: op.op, message: anchorTime.error });
              break;
            }
            time = anchorTime.time;
          } else {
            errors.push({ index, op: op.op, message: 'add_note needs a time or a ref' });
            break;
          }

          resolved.push({
            op: 'add_note',
            id: nextId(),
            title: op.text,
            body: undefined,
            start: time,
            emoji: op.emoji,
            reason: op.reason,
          });
          break;
        }
      }
    } catch (error) {
      errors.push({ index, op: op.op, message: String(error) });
    }
  });

  return { resolved, errors };
}
