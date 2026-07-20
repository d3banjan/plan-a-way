// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import 'fake-indexeddb/auto';
import type { RawOp } from '../sandbox/resolve';
import type { SandboxState } from '../sandbox/types';
import { idbClear } from '../storage/idb';
import {
  allCases,
  allTraces,
  deleteCase,
  saveCase,
  saveCases,
  saveTrace,
} from './store';
import type { EvalCase, StoredTrace } from './types';
import {
  createEvalExpectedIdFactory,
  EvalCaseValidationError,
  validateEvalCaseDraft,
} from './validate';

const baseSeed = (): SandboxState => ({
  events: [
    {
      id: 'review',
      kind: 'event',
      title: 'Weekly review',
      start: '2026-07-18T09:00:00',
      end: '2026-07-18T09:30:00',
    },
  ],
});

const expected: RawOp[] = [
  {
    op: 'move_event',
    target: 'weekly review',
    start: '2026-07-18T11:00:00',
    end: '2026-07-18T11:30:00',
  },
];

function validCase(id = 'case-1'): EvalCase {
  return {
    id,
    transcript: 'Move the weekly review',
    messages: [
      { role: 'user', content: 'Move the weekly review' },
      { role: 'assistant', content: '{"ops":[]}' },
      { role: 'user', content: 'Move it to eleven' },
    ],
    seed: baseSeed(),
    expected,
    note: 'correction from dislike',
    createdAt: '2026-07-18T10:00:00.000Z',
  };
}

describe('validateEvalCaseDraft', () => {
  it('allocates deterministic expected IDs without colliding with seed identities', () => {
    const nextId = createEvalExpectedIdFactory([
      'eval-expected-1',
      'eval-expected-3',
      'ordinary-seed-id',
    ]);

    expect([nextId(), nextId(), nextId()]).toEqual([
      'eval-expected-2',
      'eval-expected-4',
      'eval-expected-5',
    ]);
  });

  it('normalizes RawOps through the shared parser', () => {
    const result = validateEvalCaseDraft(validCase());

    expect(result).toEqual({ ok: true, value: validCase() });
  });

  it('reports indexed RawOp shape diagnostics', () => {
    const result = validateEvalCaseDraft({
      ...validCase(),
      expected: [{ op: 'block_time', label: 'missing times' }],
    });

    expect(result).toMatchObject({ ok: false });
    if (result.ok) throw new Error('expected validation failure');
    expect(result.diagnostics.join('\n')).toMatch(/shape #0.*requires string label, start, and end/is);
  });

  it('reports indexed resolution diagnostics against its own seed', () => {
    const result = validateEvalCaseDraft({
      ...validCase(),
      seed: { events: [] },
      expected: [{ op: 'delete_event', target: 'weekly review' }],
    });

    expect(result).toMatchObject({ ok: false });
    if (result.ok) throw new Error('expected validation failure');
    expect(result.diagnostics.join('\n')).toMatch(/resolve #0.*no event matches/is);
  });

  it('reports indexed semantic conflicts against its own seed', () => {
    const result = validateEvalCaseDraft({
      ...validCase(),
      expected: [
        {
          op: 'block_time',
          label: 'overlap',
          start: '2026-07-18T09:15:00',
          end: '2026-07-18T10:00:00',
        },
      ],
    });

    expect(result).toMatchObject({ ok: false });
    if (result.ok) throw new Error('expected validation failure');
    expect(result.diagnostics.join('\n')).toMatch(/conflict #0.*overlap/is);
  });

  it('rejects an impossible explicit note-anchor time with its op index', () => {
    const result = validateEvalCaseDraft({
      ...validCase(),
      expected: [
        {
          op: 'add_note',
          text: 'Impossible date',
          anchor: { relation: 'at', time: '2026-02-30T09:00:00' },
        },
      ],
    });

    expect(result).toMatchObject({ ok: false });
    if (result.ok) throw new Error('expected validation failure');
    expect(result.diagnostics.join('\n')).toMatch(
      /expected #0.*add_note.*anchor\.time.*valid local timestamp/is,
    );
  });

  it.each([
    ['blank id', { id: '   ' }, /field id.*non-empty/is],
    [
      'invalid creation timestamp',
      { createdAt: 'last Tuesday' },
      /field createdAt.*ISO timestamp/is,
    ],
  ])('rejects %s metadata when supplied', (_label, metadata, pattern) => {
    const result = validateEvalCaseDraft({ ...validCase(), ...metadata });

    expect(result).toMatchObject({ ok: false });
    if (result.ok) throw new Error('expected validation failure');
    expect(result.diagnostics.join('\n')).toMatch(pattern);
  });

  it('rejects duplicate seed event IDs before reference resolution', () => {
    const result = validateEvalCaseDraft({
      ...validCase(),
      seed: {
        events: [
          baseSeed().events[0],
          {
            ...baseSeed().events[0],
            title: 'Different event with reused ID',
            start: '2026-07-18T12:00:00',
            end: '2026-07-18T12:30:00',
          },
        ],
      },
    });

    expect(result).toMatchObject({ ok: false });
    if (result.ok) throw new Error('expected validation failure');
    expect(result.diagnostics.join('\n')).toMatch(
      /seed\.events #1\.id.*duplicate.*review/is,
    );
  });

  it.each([
    [
      'malformed local timestamp',
      { start: '2026-02-30T09:00:00', end: '2026-07-18T09:30:00' },
      /seed\.events #0\.start.*valid local timestamp/is,
    ],
    [
      'reversed interval',
      { start: '2026-07-18T10:00:00', end: '2026-07-18T09:30:00' },
      /seed\.events #0.*end.*after start/is,
    ],
  ])('rejects %s in seed events', (_label, times, pattern) => {
    const result = validateEvalCaseDraft({
      ...validCase(),
      seed: {
        events: [{ ...baseSeed().events[0], ...times }],
      },
    });

    expect(result).toMatchObject({ ok: false });
    if (result.ok) throw new Error('expected validation failure');
    expect(result.diagnostics.join('\n')).toMatch(pattern);
  });
});

describe('eval stores', () => {
  beforeEach(async () => {
    await idbClear('cases');
    await idbClear('traces');
  });

  it('saves, lists, replaces, and deletes complete cases', async () => {
    const first = validCase('case-a');
    const second = { ...validCase('case-b'), note: 'second' };

    await saveCase(first);
    await saveCase(second);
    await saveCase({ ...first, note: 'updated' });

    expect(await allCases()).toEqual([
      { ...first, note: 'updated' },
      second,
    ]);

    await deleteCase('case-a');
    expect(await allCases()).toEqual([second]);
  });

  it('uses shared validation before writing a case', async () => {
    const invalid = {
      ...validCase('invalid'),
      expected: [{ op: 'delete_event', target: 'missing' }] as RawOp[],
    };
    const direct = validateEvalCaseDraft(invalid);
    if (direct.ok) throw new Error('expected validation failure');

    await expect(saveCase(invalid)).rejects.toMatchObject({
      name: 'EvalCaseValidationError',
      diagnostics: direct.diagnostics,
    });
    expect(await allCases()).toEqual([]);
  });

  it('validates and persists imported case batches atomically', async () => {
    const existing = validCase('existing');
    await saveCase(existing);
    const invalid = {
      ...validCase('invalid'),
      expected: [{ op: 'delete_event', target: 'missing' }] as RawOp[],
    };

    await expect(
      saveCases([validCase('new-case'), invalid]),
    ).rejects.toBeInstanceOf(EvalCaseValidationError);

    expect(await allCases()).toEqual([existing]);
  });

  it('preserves complete final trace evidence', async () => {
    const trace: StoredTrace = {
      id: 'trace-1',
      providerId: 'openai',
      model: 'gpt-4o',
      createdAt: '2026-07-18T10:01:00.000Z',
      request: {
        system: 'final system prompt',
        body: { model: 'gpt-4o', response_format: { type: 'json_schema' } },
      },
      system: 'final system prompt',
      raw: '{"ops":[]}',
      rawOps: [],
      resolved: [],
      shapeErrors: [],
      resolveErrors: [],
      conflicts: [],
      usage: { inputTokens: 120, outputTokens: 10 },
      latencyMs: 42,
      repaired: true,
      fewShotCount: 3,
    };

    await saveTrace(trace);

    expect(await allTraces()).toEqual([trace]);
  });

  it('exports a validation error class with indexed diagnostics', () => {
    const error = new EvalCaseValidationError(['shape #2: bad']);
    expect(error).toBeInstanceOf(Error);
    expect(error.diagnostics).toEqual(['shape #2: bad']);
  });
});
