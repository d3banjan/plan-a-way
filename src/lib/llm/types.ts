import type { RawOp } from '../sandbox/resolve';
import type { SandboxState } from '../sandbox/types';
import type {
  DiscoveredModel,
  GenerationConfigEvidence,
  ModelDiscoveryOptions,
  ProviderId,
} from './models/types';
import type { FewShot } from './prompt';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface PlanRequest {
  messages: ChatMessage[];
  state: SandboxState;
  fewShot?: FewShot[];
  now?: string;
}

export interface ShapeError {
  index: number;
  op: string;
  message: string;
}

export interface ParsedOps {
  ops: RawOp[];
  shapeErrors: ShapeError[];
}

export interface PlanResult {
  ops: RawOp[];
  shapeErrors: ShapeError[];
  raw: string;
  request: { system: string; body: unknown };
  usage?: { inputTokens?: number; outputTokens?: number };
  latencyMs: number;
}

export interface PlanOpts {
  apiKey: string;
  model: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  now?: number;
}

export interface Provider {
  id: ProviderId;
  label: string;
  fallbackModels: readonly string[];
  discoverModels(options: ModelDiscoveryOptions): Promise<DiscoveredModel[]>;
  generationConfigEvidence(model: string): GenerationConfigEvidence;
  plan(request: PlanRequest, options: PlanOpts): Promise<PlanResult>;
}

export function nowMs(options: PlanOpts): number {
  return typeof options.now === 'number' ? options.now : Date.now();
}

type UnknownRecord = Record<string, unknown>;

type ValidatedOp = { value: RawOp } | { error: ShapeError };

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function operationName(value: unknown): string {
  return isRecord(value) && typeof value.op === 'string' ? value.op : 'unknown';
}

function invalid(index: number, value: unknown, message: string): ValidatedOp {
  return { error: { index, op: operationName(value), message } };
}

function unknownProperties(value: UnknownRecord, allowed: readonly string[]): string[] {
  const allowedKeys = new Set(allowed);
  return Object.keys(value).filter((key) => !allowedKeys.has(key));
}

function propertyError(
  index: number,
  value: UnknownRecord,
  allowed: readonly string[],
): ValidatedOp | undefined {
  const unknown = unknownProperties(value, allowed);
  if (unknown.length === 0) return undefined;
  return invalid(index, value, `unknown properties: ${unknown.join(', ')}`);
}

function isNullableString(value: unknown): value is string | null | undefined {
  return value === undefined || value === null || typeof value === 'string';
}

function optionalStringsError(
  index: number,
  value: UnknownRecord,
  names: readonly string[],
): ValidatedOp | undefined {
  const invalidName = names.find((name) => !isNullableString(value[name]));
  return invalidName
    ? invalid(index, value, `${invalidName} must be a string or null`)
    : undefined;
}

function validateAddEvent(value: UnknownRecord, index: number): ValidatedOp {
  const keysError = propertyError(
    index,
    value,
    ['op', 'title', 'start', 'end', 'location', 'emoji', 'reason'],
  );
  if (keysError) return keysError;
  if (typeof value.title !== 'string' || typeof value.start !== 'string' || typeof value.end !== 'string') {
    return invalid(index, value, 'add_event requires string title, start, and end');
  }
  const optionalError = optionalStringsError(index, value, ['location', 'emoji', 'reason']);
  if (optionalError) return optionalError;

  return {
    value: {
      op: 'add_event',
      title: value.title,
      start: value.start,
      end: value.end,
      ...(typeof value.location === 'string' ? { location: value.location } : {}),
      ...(typeof value.emoji === 'string' ? { emoji: value.emoji } : {}),
      ...(typeof value.reason === 'string' ? { reason: value.reason } : {}),
    },
  };
}

function validateDeleteEvent(value: UnknownRecord, index: number): ValidatedOp {
  const keysError = propertyError(index, value, ['op', 'target', 'reason']);
  if (keysError) return keysError;
  if (typeof value.target !== 'string') {
    return invalid(index, value, 'delete_event requires a string target');
  }
  const optionalError = optionalStringsError(index, value, ['reason']);
  if (optionalError) return optionalError;

  return {
    value: {
      op: 'delete_event',
      target: value.target,
      ...(typeof value.reason === 'string' ? { reason: value.reason } : {}),
    },
  };
}

function validateBlockTime(value: UnknownRecord, index: number): ValidatedOp {
  const keysError = propertyError(
    index,
    value,
    ['op', 'label', 'start', 'end', 'emoji', 'reason'],
  );
  if (keysError) return keysError;
  if (typeof value.label !== 'string' || typeof value.start !== 'string' || typeof value.end !== 'string') {
    return invalid(index, value, 'block_time requires string label, start, and end');
  }
  const optionalError = optionalStringsError(index, value, ['emoji', 'reason']);
  if (optionalError) return optionalError;

  return {
    value: {
      op: 'block_time',
      label: value.label,
      start: value.start,
      end: value.end,
      ...(typeof value.emoji === 'string' ? { emoji: value.emoji } : {}),
      ...(typeof value.reason === 'string' ? { reason: value.reason } : {}),
    },
  };
}

function validateMoveEvent(value: UnknownRecord, index: number): ValidatedOp {
  const keysError = propertyError(
    index,
    value,
    ['op', 'target', 'start', 'end', 'anchor', 'reason'],
  );
  if (keysError) return keysError;
  if (typeof value.target !== 'string') {
    return invalid(index, value, 'move_event requires a string target');
  }
  if (!isNullableString(value.start) || !isNullableString(value.end)) {
    return invalid(index, value, 'move_event start and end must be strings or null');
  }
  const optionalError = optionalStringsError(index, value, ['reason']);
  if (optionalError) return optionalError;

  if (isRecord(value.anchor)) {
    if (value.start != null || value.end != null) {
      return invalid(index, value, 'anchored move_event cannot also include absolute times');
    }
    const anchorUnknown = unknownProperties(value.anchor, ['relation', 'ref', 'bufferMin']);
    if (anchorUnknown.length > 0) {
      return invalid(index, value, `move_event anchor has unknown properties: ${anchorUnknown.join(', ')}`);
    }
    if (
      (value.anchor.relation !== 'before' && value.anchor.relation !== 'after')
      || typeof value.anchor.ref !== 'string'
      || (
        value.anchor.bufferMin !== undefined
        && value.anchor.bufferMin !== null
        && typeof value.anchor.bufferMin !== 'number'
      )
    ) {
      return invalid(index, value, 'move_event anchor requires before/after, string ref, and optional number bufferMin');
    }

    return {
      value: {
        op: 'move_event',
        target: value.target,
        anchor: {
          relation: value.anchor.relation,
          ref: value.anchor.ref,
          ...(typeof value.anchor.bufferMin === 'number'
            ? { bufferMin: value.anchor.bufferMin }
            : {}),
        },
        ...(typeof value.reason === 'string' ? { reason: value.reason } : {}),
      },
    };
  }

  if (value.anchor !== undefined && value.anchor !== null) {
    return invalid(index, value, 'move_event anchor must be an object or null');
  }
  if (typeof value.start !== 'string') {
    return invalid(index, value, 'move_event requires a start time or an anchor');
  }

  return {
    value: {
      op: 'move_event',
      target: value.target,
      start: value.start,
      ...(typeof value.end === 'string' ? { end: value.end } : {}),
      ...(typeof value.reason === 'string' ? { reason: value.reason } : {}),
    },
  };
}

function validateAddNote(value: UnknownRecord, index: number): ValidatedOp {
  const keysError = propertyError(index, value, ['op', 'text', 'anchor', 'emoji', 'reason']);
  if (keysError) return keysError;
  if (typeof value.text !== 'string' || !isRecord(value.anchor)) {
    return invalid(index, value, 'add_note requires string text and an anchor object');
  }
  const optionalError = optionalStringsError(index, value, ['emoji', 'reason']);
  if (optionalError) return optionalError;
  const anchorUnknown = unknownProperties(value.anchor, ['relation', 'ref', 'time']);
  if (anchorUnknown.length > 0) {
    return invalid(index, value, `add_note anchor has unknown properties: ${anchorUnknown.join(', ')}`);
  }
  if (
    value.anchor.relation !== 'before'
    && value.anchor.relation !== 'after'
    && value.anchor.relation !== 'at'
  ) {
    return invalid(index, value, 'add_note anchor requires a before, after, or at relation');
  }
  if (!isNullableString(value.anchor.ref) || !isNullableString(value.anchor.time)) {
    return invalid(index, value, 'add_note anchor ref and time must be strings or null');
  }
  const hasRef = typeof value.anchor.ref === 'string';
  const hasTime = typeof value.anchor.time === 'string';
  if (hasRef === hasTime) {
    return invalid(index, value, 'add_note anchor requires exactly one ref or time');
  }

  return {
    value: {
      op: 'add_note',
      text: value.text,
      anchor: {
        relation: value.anchor.relation,
        ...(hasRef ? { ref: value.anchor.ref as string } : {}),
        ...(hasTime ? { time: value.anchor.time as string } : {}),
      },
      ...(typeof value.emoji === 'string' ? { emoji: value.emoji } : {}),
      ...(typeof value.reason === 'string' ? { reason: value.reason } : {}),
    },
  };
}

function validateOperation(value: unknown, index: number): ValidatedOp {
  if (!isRecord(value)) return invalid(index, value, 'operation must be an object');
  if (typeof value.op !== 'string') return invalid(index, value, 'operation requires a string op');

  switch (value.op) {
    case 'add_event':
      return validateAddEvent(value, index);
    case 'move_event':
      return validateMoveEvent(value, index);
    case 'delete_event':
      return validateDeleteEvent(value, index);
    case 'block_time':
      return validateBlockTime(value, index);
    case 'add_note':
      return validateAddNote(value, index);
    default:
      return invalid(index, value, `unknown operation: ${value.op}`);
  }
}

function responseError(message: string): ParsedOps {
  return {
    ops: [],
    shapeErrors: [{ index: -1, op: 'response', message }],
  };
}

export function parseOps(raw: string): ParsedOps {
  let text = raw.trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) text = fence[1].trim();
  const firstBrace = text.indexOf('{');
  if (firstBrace > 0) text = text.slice(firstBrace);

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return responseError(`response is not valid JSON: ${String(error)}`);
  }

  if (!isRecord(parsed) || !Array.isArray(parsed.ops)) {
    return responseError('response has no "ops" array');
  }

  const ops: RawOp[] = [];
  const shapeErrors: ShapeError[] = [];
  const rootUnknown = unknownProperties(parsed, ['ops']);
  if (rootUnknown.length > 0) {
    shapeErrors.push({
      index: -1,
      op: 'response',
      message: `unknown response properties: ${rootUnknown.join(', ')}`,
    });
  }

  parsed.ops.forEach((value, index) => {
    const validated = validateOperation(value, index);
    if ('value' in validated) ops.push(validated.value);
    else shapeErrors.push(validated.error);
  });

  return { ops, shapeErrors };
}
