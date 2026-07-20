import type { ResolvedOp } from '../sandbox/types';

function minute(iso?: string): string {
  if (!iso) throw new RangeError('Invalid timestamp: missing value');

  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(iso);
  if (!match) {
    throw new RangeError(`Invalid timestamp: ${iso}`);
  }

  const [, year, month, day, hour, minutes, seconds = '00'] = match;
  const date = new Date(`${year}-${month}-${day}T${hour}:${minutes}:${seconds}`);
  const timestamp = date.getTime();
  const componentsMatch =
    date.getFullYear() === Number(year)
    && date.getMonth() + 1 === Number(month)
    && date.getDate() === Number(day)
    && date.getHours() === Number(hour)
    && date.getMinutes() === Number(minutes)
    && date.getSeconds() === Number(seconds);

  if (!Number.isFinite(timestamp) || !componentsMatch) {
    throw new RangeError(`Invalid timestamp: ${iso}`);
  }

  return String(Math.floor(timestamp / 60_000));
}

const title = (value: string) => value.trim().toLowerCase();

export function normalizeOp(op: ResolvedOp): string {
  switch (op.op) {
    case 'add_event':
      return JSON.stringify([
        'add',
        title(op.title),
        minute(op.start),
        minute(op.end),
        op.location ?? null,
      ]);
    case 'block_time':
      return JSON.stringify(['block', title(op.title), minute(op.start), minute(op.end)]);
    case 'add_note':
      return JSON.stringify(['note', title(op.title), minute(op.start), op.body ?? null]);
    case 'move_event':
      return JSON.stringify(['move', op.id, minute(op.start), minute(op.end)]);
    case 'delete_event':
      return JSON.stringify(['del', op.id]);
  }
}

export function opsEqual(first: ResolvedOp[], second: ResolvedOp[]): boolean {
  if (first.length !== second.length) return false;

  try {
    const firstKeys = first.map(normalizeOp).sort();
    const secondKeys = second.map(normalizeOp).sort();
    return firstKeys.every((key, index) => key === secondKeys[index]);
  } catch {
    return false;
  }
}
