import { parseOps } from '../llm/types';
import type { ChatMessage } from '../llm/types';
import { resolveOps, type RawOp } from '../sandbox/resolve';
import type { CalEvent, SandboxState } from '../sandbox/types';
import { validateResolved } from '../sandbox/validate';
import type { SaveCaseIntent } from './types';

type UnknownRecord = Record<string, unknown>;

export interface ValidatedEvalCaseDraft extends SaveCaseIntent {
  id?: string;
  createdAt?: string;
}

export type EvalCaseValidationResult =
  | { ok: true; value: ValidatedEvalCaseDraft }
  | { ok: false; diagnostics: string[] };

export class EvalCaseValidationError extends Error {
  readonly diagnostics: string[];

  constructor(diagnostics: string[]) {
    super(diagnostics.join('\n'));
    this.name = 'EvalCaseValidationError';
    this.diagnostics = [...diagnostics];
  }
}

export function createEvalExpectedIdFactory(
  existingIds: Iterable<string>,
): () => string {
  const usedIds = new Set(existingIds);
  let sequence = 0;

  return () => {
    let candidate: string;
    do candidate = `eval-expected-${++sequence}`;
    while (usedIds.has(candidate));
    usedIds.add(candidate);
    return candidate;
  };
}

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const LOCAL_TIMESTAMP = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

function timestamp(value: string): number | null {
  const match = LOCAL_TIMESTAMP.exec(value);
  if (!match) return null;

  const [, yearText, monthText, dayText, hourText, minuteText, secondText = '0'] = match;
  const parts = [
    Number(yearText),
    Number(monthText),
    Number(dayText),
    Number(hourText),
    Number(minuteText),
    Number(secondText),
  ] as const;
  const [year, month, day, hour, minute, second] = parts;
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, 0);

  return (
    date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day
    && date.getUTCHours() === hour
    && date.getUTCMinutes() === minute
    && date.getUTCSeconds() === second
  ) ? date.getTime() : null;
}

function optionalString(
  record: UnknownRecord,
  key: string,
  diagnostics: string[],
): string | undefined {
  const value = record[key];
  if (value === undefined) return undefined;
  if (typeof value === 'string') return value;
  diagnostics.push(`field ${key}: must be a string`);
  return undefined;
}

function optionalId(
  record: UnknownRecord,
  diagnostics: string[],
): string | undefined {
  const value = record.id;
  if (value === undefined) return undefined;
  if (typeof value === 'string' && value.trim().length > 0) return value;
  diagnostics.push('field id: must be a non-empty string');
  return undefined;
}

function optionalCreatedAt(
  record: UnknownRecord,
  diagnostics: string[],
): string | undefined {
  const value = record.createdAt;
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    diagnostics.push('field createdAt: must be an ISO timestamp');
    return undefined;
  }

  try {
    if (new Date(value).toISOString() === value) return value;
  } catch {
    // Report one stable diagnostic below.
  }
  diagnostics.push('field createdAt: must be an ISO timestamp');
  return undefined;
}

function requiredString(
  record: UnknownRecord,
  key: string,
  diagnostics: string[],
): string | undefined {
  const value = record[key];
  if (typeof value === 'string' && value.trim().length > 0) return value;
  diagnostics.push(`field ${key}: must be a non-empty string`);
  return undefined;
}

function messagesFrom(
  value: unknown,
  diagnostics: string[],
): ChatMessage[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    diagnostics.push('field messages: must be an array');
    return undefined;
  }

  const messages: ChatMessage[] = [];
  value.forEach((message, index) => {
    if (
      !isRecord(message)
      || (message.role !== 'user' && message.role !== 'assistant')
      || typeof message.content !== 'string'
    ) {
      diagnostics.push(
        `field messages #${index}: requires user/assistant role and string content`,
      );
      return;
    }
    messages.push({ role: message.role, content: message.content });
  });

  return messages;
}

function eventFrom(
  value: unknown,
  index: number,
  diagnostics: string[],
): CalEvent | undefined {
  if (!isRecord(value)) {
    diagnostics.push(`field seed.events #${index}: must be an object`);
    return undefined;
  }

  const id = value.id;
  const kind = value.kind;
  const title = value.title;
  const start = value.start;
  const end = value.end;
  if (
    typeof id !== 'string'
    || id.length === 0
    || (kind !== 'event' && kind !== 'block' && kind !== 'note')
    || typeof title !== 'string'
    || (start !== null && typeof start !== 'string')
    || (end !== null && typeof end !== 'string')
  ) {
    diagnostics.push(
      `field seed.events #${index}: invalid id, kind, title, start, or end`,
    );
    return undefined;
  }

  for (const key of ['location', 'emoji', 'body'] as const) {
    if (value[key] !== undefined && typeof value[key] !== 'string') {
      diagnostics.push(`field seed.events #${index}.${key}: must be a string`);
      return undefined;
    }
  }

  const startTime = typeof start === 'string' ? timestamp(start) : null;
  const endTime = typeof end === 'string' ? timestamp(end) : null;
  if (typeof start === 'string' && startTime === null) {
    diagnostics.push(
      `field seed.events #${index}.start: must be a valid local timestamp`,
    );
    return undefined;
  }
  if (typeof end === 'string' && endTime === null) {
    diagnostics.push(
      `field seed.events #${index}.end: must be a valid local timestamp`,
    );
    return undefined;
  }
  if (kind === 'note' && end !== null) {
    diagnostics.push(`field seed.events #${index}.end: notes must not have an end`);
    return undefined;
  }
  if (kind !== 'note' && ((start === null) !== (end === null))) {
    diagnostics.push(
      `field seed.events #${index}: timed items require both start and end`,
    );
    return undefined;
  }
  if (
    kind !== 'note'
    && startTime !== null
    && endTime !== null
    && endTime <= startTime
  ) {
    diagnostics.push(`field seed.events #${index}.end: must be after start`);
    return undefined;
  }

  return {
    id,
    kind,
    title,
    start,
    end,
    ...(typeof value.location === 'string' ? { location: value.location } : {}),
    ...(typeof value.emoji === 'string' ? { emoji: value.emoji } : {}),
    ...(typeof value.body === 'string' ? { body: value.body } : {}),
  };
}

function seedFrom(
  value: unknown,
  diagnostics: string[],
): SandboxState | undefined {
  if (!isRecord(value) || !Array.isArray(value.events)) {
    diagnostics.push('field seed: requires an events array');
    return undefined;
  }

  const diagnosticStart = diagnostics.length;
  const events = value.events
    .map((event, index) => eventFrom(event, index, diagnostics))
    .filter((event): event is CalEvent => event !== undefined);
  const ids = new Set<string>();
  events.forEach((event, index) => {
    if (ids.has(event.id)) {
      diagnostics.push(
        `field seed.events #${index}.id: duplicate id "${event.id}"`,
      );
    }
    ids.add(event.id);
  });

  return (
    events.length === value.events.length
    && diagnostics.length === diagnosticStart
  ) ? { events } : undefined;
}

function rawOpsFrom(
  value: unknown,
  diagnostics: string[],
): RawOp[] | undefined {
  if (!Array.isArray(value)) {
    diagnostics.push('field expected: must be an array');
    return undefined;
  }

  const parsed = parseOps(JSON.stringify({ ops: value }));
  if (parsed.shapeErrors.length > 0) {
    diagnostics.push(...parsed.shapeErrors.map(
      (error) => `shape #${error.index} (${error.op}): ${error.message}`,
    ));
    return undefined;
  }

  parsed.ops.forEach((op, index) => {
    const fields: Array<[string, string | undefined]> = [];
    if (op.op === 'add_event' || op.op === 'block_time') {
      fields.push(['start', op.start], ['end', op.end]);
    } else if (op.op === 'move_event') {
      fields.push(['start', op.start], ['end', op.end]);
    } else if (op.op === 'add_note') {
      fields.push(['anchor.time', op.anchor.time]);
    }

    fields.forEach(([field, candidate]) => {
      if (candidate !== undefined && timestamp(candidate) === null) {
        diagnostics.push(
          `field expected #${index} (${op.op}).${field}: must be a valid local timestamp`,
        );
      }
    });
  });
  if (diagnostics.length > 0) return undefined;
  return parsed.ops;
}

export function validateEvalCaseDraft(input: unknown): EvalCaseValidationResult {
  if (!isRecord(input)) {
    return { ok: false, diagnostics: ['case: must be an object'] };
  }

  const diagnostics: string[] = [];
  const transcript = requiredString(input, 'transcript', diagnostics);
  const messages = messagesFrom(input.messages, diagnostics);
  const seed = seedFrom(input.seed, diagnostics);
  const expected = rawOpsFrom(input.expected, diagnostics);
  const note = optionalString(input, 'note', diagnostics);
  const id = optionalId(input, diagnostics);
  const createdAt = optionalCreatedAt(input, diagnostics);

  if (diagnostics.length > 0 || !transcript || !seed || !expected) {
    return { ok: false, diagnostics };
  }

  const nextExpectedId = createEvalExpectedIdFactory(
    seed.events.map((event) => event.id),
  );
  const resolution = resolveOps(
    seed,
    expected,
    nextExpectedId,
  );
  if (resolution.errors.length > 0) {
    return {
      ok: false,
      diagnostics: resolution.errors.map(
        (error) => `resolve #${error.index} (${error.op}): ${error.message}`,
      ),
    };
  }

  const conflicts = validateResolved(seed, resolution.resolved);
  if (conflicts.length > 0) {
    return {
      ok: false,
      diagnostics: conflicts.map((conflict, index) => {
        const operation = conflict.opIndex === undefined
          ? ''
          : ` op #${conflict.opIndex}`;
        return `conflict #${index}${operation} (${conflict.kind}): ${conflict.message}`;
      }),
    };
  }

  return {
    ok: true,
    value: {
      ...(id === undefined ? {} : { id }),
      transcript,
      ...(messages === undefined ? {} : { messages }),
      seed,
      expected,
      ...(note === undefined ? {} : { note }),
      ...(createdAt === undefined ? {} : { createdAt }),
    },
  };
}
