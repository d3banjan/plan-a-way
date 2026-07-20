import { describe, expect, it } from 'vitest';
import type {
  PlanOpts,
  PlanRequest,
  PlanResult,
  Provider,
} from '../llm/types';
import type { RawOp } from '../sandbox/resolve';
import type { SandboxState } from '../sandbox/types';
import { estimateCostUsd } from './cost';
import { runSet } from './harness';
import type {
  CapturedFewShot,
  EvalEntry,
  EvalExecutionSnapshot,
  EvalTarget,
  FrozenPriceEvidence,
} from './types';

type Responder = (
  request: PlanRequest,
  options: PlanOpts,
  callIndex: number,
) => PlanResult | Promise<PlanResult>;

function stubProvider(
  id: Provider['id'],
  responder: Responder,
): {
  provider: Provider;
  requests: PlanRequest[];
  options: PlanOpts[];
} {
  const requests: PlanRequest[] = [];
  const options: PlanOpts[] = [];

  return {
    requests,
    options,
    provider: {
      id,
      label: `stub-${id}`,
      fallbackModels: ['stub-model', 'second-model'],
      async discoverModels() {
        return [{ providerId: id, id: 'stub-model', displayName: 'stub-model' }];
      },
      generationConfigEvidence() {
        return {
          endpoint: 'test',
          apiRevision: 'test',
          behaviorHeaders: {},
          responseFormat: 'test',
          maxOutputTokens: 'provider-default/unknown',
          temperature: 'provider-default/unknown',
          topP: 'provider-default/unknown',
          reasoning: 'provider-default/unknown',
          seed: 'unsupported',
        };
      },
      async plan(request, planOptions) {
        requests.push(request);
        options.push(planOptions);
        return responder(request, planOptions, requests.length - 1);
      },
    },
  };
}

function planResult(
  ops: RawOp[],
  overrides: Partial<PlanResult> = {},
): PlanResult {
  return {
    ops,
    shapeErrors: [],
    raw: JSON.stringify({ ops }),
    request: { system: 'stub system', body: { ops } },
    latencyMs: 7,
    ...overrides,
  };
}

function frozenPrice(
  providerId: Provider['id'],
  modelId: string,
  inputUsdPerMillion = 2.5,
  outputUsdPerMillion = 10,
): FrozenPriceEvidence {
  return {
    providerId,
    modelId,
    inputUsdPerMillion,
    outputUsdPerMillion,
    units: 'usd_per_million_tokens',
    asOf: '2026-07-18',
    source: 'https://example.test/frozen-price',
    costProfile: {
      version: 'planner-cost-profile-2026-07-18.1',
      inputTokens: 1_000,
      outputTokens: 200,
    },
  };
}

function execution(
  provider: Provider,
  modelId: string,
  price?: FrozenPriceEvidence,
): EvalExecutionSnapshot {
  return {
    evalContractVersion: 'eval-contract-2026-07-18.1',
    runStartedAt: '2026-07-18T12:00:00.000Z',
    providerId: provider.id,
    modelId,
    providerRevision: 'test-revision',
    catalog: {
      source: 'live',
      fetchedAt: '2026-07-18T11:59:00.000Z',
      stale: false,
      accountVerified: true,
    },
    policy: {
      version: 'test-policy-v1',
      asOf: '2026-07-18',
      hash: 'test-policy-hash',
      entry: {
        id: modelId,
        providerId: provider.id,
        plannerCompatible: true,
        lifecycle: 'stable',
        currentLineup: true,
        ...(price ? {
          price: {
            inputUsdPerMillion: price.inputUsdPerMillion,
            outputUsdPerMillion: price.outputUsdPerMillion,
            units: price.units,
            asOf: price.asOf,
            source: price.source,
          },
        } : {}),
        tieBreakRank: 0,
      },
    },
    ...(price ? { price } : {}),
    generation: provider.generationConfigEvidence(modelId),
    promptHash: 'prompt-hash',
    operationSchemaHash: 'schema-hash',
    appBuildId: 'test-fixture:tree-hash',
    sourceSnapshotId: 'source-tree-hash',
    nondeterminismCaveat: 'One stochastic pass; results may vary.',
  };
}

function target(
  provider: Provider,
  model = 'stub-model',
  price?: FrozenPriceEvidence,
): EvalTarget {
  return {
    provider,
    options: { apiKey: 'test-key', model, now: 0 },
    execution: execution(provider, model, price),
  };
}

const emptySeed = (): SandboxState => ({ events: [] });

const block: RawOp = {
  op: 'block_time',
  label: 'deep work',
  start: '2026-07-18T14:00:00',
  end: '2026-07-18T15:00:00',
};

function blockAt(hour: number): RawOp {
  const start = String(hour).padStart(2, '0');
  const end = String(hour + 1).padStart(2, '0');
  return {
    op: 'block_time',
    label: `focus ${hour}`,
    start: `2026-07-18T${start}:00:00`,
    end: `2026-07-18T${end}:00:00`,
  };
}

function entry(
  id: string,
  expected: RawOp[] = [block],
  seed: SandboxState = emptySeed(),
): EvalEntry {
  return { id, transcript: `transcript ${id}`, seed, expected };
}

describe('runSet', () => {
  it('resolves reference operations against each entry real seed', async () => {
    const seed: SandboxState = {
      events: [
        {
          id: 'real-seed-review',
          kind: 'event',
          title: 'Weekly review',
          start: '2026-07-18T09:00:00',
          end: '2026-07-18T09:30:00',
        },
      ],
    };
    const expected: RawOp[] = [
      {
        op: 'move_event',
        target: 'weekly review',
        start: '2026-07-18T11:00:00',
        end: '2026-07-18T11:30:00',
      },
    ];
    const { provider } = stubProvider('anthropic', () => planResult(expected));

    const [result] = await runSet({
      suite: 'golden',
      entries: [entry('reference', expected, seed)],
      targets: [target(provider)],
    });

    expect(result.passed).toBe(true);
    expect(result.expectedResolved).toEqual([
      expect.objectContaining({ op: 'move_event', id: 'real-seed-review' }),
    ]);
    expect(result.resolved).toEqual([
      expect.objectContaining({ op: 'move_event', id: 'real-seed-review' }),
    ]);
  });

  it('uses contextual messages verbatim and falls back to one transcript message', async () => {
    const contextual = [
      { role: 'user' as const, content: 'move lunch' },
      { role: 'assistant' as const, content: '{"ops":[]}' },
      { role: 'user' as const, content: 'add a buffer' },
    ];
    const { provider, requests } = stubProvider('openai', () => planResult([block]));

    await runSet({
      suite: 'golden',
      entries: [
        { ...entry('context'), messages: contextual },
        entry('fallback'),
      ],
      targets: [target(provider)],
    });

    expect(requests[0].messages).toEqual(contextual);
    expect(requests[1].messages).toEqual([
      { role: 'user', content: 'transcript fallback' },
    ]);
    expect(contextual).toEqual([
      { role: 'user', content: 'move lunch' },
      { role: 'assistant', content: '{"ops":[]}' },
      { role: 'user', content: 'add a buffer' },
    ]);
  });

  it('preserves produced and reference evidence for matching and divergent rows', async () => {
    const divergent: RawOp = {
      ...block,
      start: '2026-07-18T16:00:00',
      end: '2026-07-18T17:00:00',
    };
    const { provider } = stubProvider('gemini', (request) => {
      const output = request.messages[0].content.includes('match') ? block : divergent;
      return planResult([output], {
        raw: `raw:${output.start}`,
        usage: { inputTokens: 20, outputTokens: 5 },
        latencyMs: 13,
      });
    });

    const results = await runSet({
      suite: 'captured',
      entries: [entry('match'), entry('different')],
      targets: [target(provider, 'gpt-4o')],
    });

    expect(results[0]).toMatchObject({
      passed: true,
      rawOps: [block],
      latencyMs: 13,
      usage: { inputTokens: 20, outputTokens: 5 },
    });
    expect(results[0].rawOps).toEqual([block]);
    expect(results[0].resolved).toHaveLength(1);
    expect(results[0].expectedResolved).toHaveLength(1);
    expect(results[1]).toMatchObject({ passed: false, rawOps: [divergent] });
    expect(results[1].error).toBeUndefined();
  });

  it('reports invalid and conflicting references without silently comparing or aborting', async () => {
    const occupied: SandboxState = {
      events: [
        {
          id: 'occupied',
          kind: 'event',
          title: 'Occupied',
          start: '2026-07-18T14:30:00',
          end: '2026-07-18T15:30:00',
        },
      ],
    };
    const { provider, requests } = stubProvider('anthropic', () => planResult([block]));

    const results = await runSet({
      suite: 'golden',
      entries: [
        entry('unresolved', [{ op: 'delete_event', target: 'missing event' }]),
        entry('conflicting', [block], occupied),
        entry('valid'),
      ],
      targets: [target(provider)],
    });

    expect(results).toHaveLength(3);
    expect(results[0]).toMatchObject({ passed: false, expectedResolved: [] });
    expect(results[0].error).toMatch(/expected.*#0.*no event matches/is);
    expect(results[1].passed).toBe(false);
    expect(results[1].expectedResolved).toHaveLength(1);
    expect(results[1].error).toMatch(/expected.*overlap/is);
    expect(results[2].passed).toBe(true);
    expect(requests).toHaveLength(1);
  });

  it('turns provider and exhausted-repair failures into rows and continues', async () => {
    const attempts = new Map<string, number>();
    const { provider } = stubProvider('openai', (request) => {
      const transcript = request.messages[0].content;
      attempts.set(transcript, (attempts.get(transcript) ?? 0) + 1);

      if (transcript.includes('provider-error')) {
        throw new Error('network unavailable');
      }
      if (transcript.includes('repair-error')) {
        return planResult([], {
          raw: 'still malformed',
          shapeErrors: [{ index: 0, op: 'unknown', message: 'bad shape' }],
        });
      }
      return planResult([block]);
    });

    const results = await runSet({
      suite: 'captured',
      entries: [entry('provider-error'), entry('repair-error'), entry('survives')],
      targets: [target(provider)],
    });

    expect(results).toHaveLength(3);
    expect(results[0]).toMatchObject({ passed: false, rawOps: [], resolved: [] });
    expect(results[0].error).toMatch(/provider.*network unavailable/is);
    expect(results[1]).toMatchObject({ passed: false, rawOps: [], resolved: [] });
    expect(results[1].error).toMatch(/plan.*shape.*#0.*bad shape/is);
    expect(attempts.get('transcript repair-error')).toBe(2);
    expect(results[2].passed).toBe(true);
  });

  it('reports attempted captured examples when the provider throws', async () => {
    const examples: CapturedFewShot[] = [
      { caseId: 'captured-one', transcript: 'captured one', seed: emptySeed(), expected: [blockAt(10)] },
      { caseId: 'captured-two', transcript: 'captured two', seed: emptySeed(), expected: [blockAt(12)] },
    ];
    const { provider } = stubProvider('openai', () => {
      throw new Error('provider rejected request');
    });

    const [result] = await runSet({
      suite: 'captured',
      entries: [entry('failed-with-context')],
      targets: [target(provider)],
      capturedFewShot: examples,
    });

    expect(result.passed).toBe(false);
    expect(result.fewShotCount).toBe(2);
  });

  it('measures provider failure latency with an injected monotonic clock', async () => {
    const times = [100, 137];
    const { provider } = stubProvider('gemini', () => {
      throw new Error('timed failure');
    });

    const [result] = await runSet({
      suite: 'golden',
      entries: [entry('timed-provider-failure')],
      targets: [target(provider)],
      monotonicNow: () => times.shift() ?? 137,
    });

    expect(result.passed).toBe(false);
    expect(result.latencyMs).toBe(37);
  });

  it('returns the complete case by target matrix with stable identities', async () => {
    const anthropic = stubProvider('anthropic', () => planResult([block]));
    const gemini = stubProvider('gemini', () => planResult([block]));

    const results = await runSet({
      suite: 'golden',
      entries: [entry('case-a'), entry('case-b')],
      targets: [
        target(anthropic.provider, 'claude-opus-4-8'),
        target(gemini.provider, 'gemini-2.5-flash'),
      ],
    });

    expect(results.map((result) => [result.caseId, result.providerId, result.model])).toEqual([
      ['case-a', 'anthropic', 'claude-opus-4-8'],
      ['case-a', 'gemini', 'gemini-2.5-flash'],
      ['case-b', 'anthropic', 'claude-opus-4-8'],
      ['case-b', 'gemini', 'gemini-2.5-flash'],
    ]);
  });

  it('forces golden to zero learned examples even when captured examples are supplied', async () => {
    const examples: CapturedFewShot[] = [
      { caseId: 'captured', transcript: 'captured', seed: emptySeed(), expected: [blockAt(10)] },
    ];
    const { provider, requests } = stubProvider('anthropic', () => planResult([block]));

    const [result] = await runSet({
      suite: 'golden',
      entries: [entry('golden')],
      targets: [target(provider)],
      capturedFewShot: examples,
    });

    expect(requests[0].fewShot).toBeUndefined();
    expect(result.fewShotCount).toBe(0);
  });

  it('injects only supplied captured examples and reports the actual count', async () => {
    const examples: CapturedFewShot[] = [
      { caseId: 'captured-one', transcript: 'captured one', seed: emptySeed(), expected: [blockAt(10)] },
      { caseId: 'captured-two', transcript: 'captured two', seed: emptySeed(), expected: [blockAt(12)] },
    ];
    const { provider, requests } = stubProvider('gemini', () => planResult([block]));

    const [result] = await runSet({
      suite: 'captured',
      entries: [entry('practice')],
      targets: [target(provider)],
      capturedFewShot: examples,
    });

    expect(requests[0].fewShot).toEqual(examples.map(({ transcript, expected }) => ({
      transcript,
      expected,
    })));
    expect(result.fewShotCount).toBe(2);
  });

  it('never injects an evaluated captured case into its own row', async () => {
    const caseA = blockAt(14);
    const caseB = blockAt(16);
    const examples: CapturedFewShot[] = [
      { caseId: 'case-a', transcript: 'teaching a', seed: emptySeed(), expected: [caseA] },
      { caseId: 'case-b', transcript: 'teaching b', seed: emptySeed(), expected: [caseB] },
    ];
    const { provider, requests } = stubProvider('gemini', () => planResult([block]));

    const results = await runSet({
      suite: 'captured',
      entries: [entry('case-a', [caseA]), entry('case-b', [caseB])],
      targets: [target(provider)],
      capturedFewShot: examples,
    });

    expect(requests[0].fewShot).toEqual([
      { transcript: 'teaching b', expected: [caseB] },
    ]);
    expect(requests[1].fewShot).toEqual([
      { transcript: 'teaching a', expected: [caseA] },
    ]);
    expect(results.map((result) => result.fewShotCount)).toEqual([1, 1]);
  });

  it('excludes semantic duplicates by normalized transcript OR canonical operations', async () => {
    const rowSeed: SandboxState = {
      events: [{
        id: 'row-id', kind: 'event', title: 'Team Sync',
        start: '2026-07-18T09:00:00', end: '2026-07-18T09:30:00',
      }],
    };
    const equivalentSeed: SandboxState = {
      events: [{
        id: 'different-id', kind: 'event', title: ' team   sync ',
        start: '2026-07-18T09:00', end: '2026-07-18T09:30',
      }],
    };
    const rowExpected: RawOp[] = [{
      op: 'move_event', target: 'team sync',
      start: '2026-07-18T10:00', end: '2026-07-18T10:30',
    }];
    const examples: CapturedFewShot[] = [
      {
        caseId: 'same-transcript-different-answer',
        transcript: '  TRANSCRIPT   semantic-row ',
        seed: emptySeed(),
        expected: [blockAt(11)],
      },
      {
        caseId: 'paraphrase-same-answer',
        transcript: 'please reschedule our sync',
        seed: equivalentSeed,
        expected: [{
          op: 'move_event', target: ' TEAM SYNC ',
          start: '2026-07-18T10:00:00', end: '2026-07-18T10:30:00',
          reason: 'ignored',
        }],
      },
      {
        caseId: 'genuinely-different',
        transcript: 'protect a later hour',
        seed: emptySeed(),
        expected: [blockAt(17)],
      },
    ];
    const { provider, requests } = stubProvider('gemini', () => planResult(rowExpected));

    const [result] = await runSet({
      suite: 'captured',
      entries: [{
        id: 'semantic-row',
        transcript: 'transcript semantic-row',
        seed: rowSeed,
        expected: rowExpected,
      }],
      targets: [target(provider)],
      capturedFewShot: examples,
    });

    expect(requests[0].fewShot).toEqual([{
      transcript: 'protect a later hour',
      expected: [blockAt(17)],
    }]);
    expect(result.fewShotCount).toBe(1);
  });

  it('turns an invalid direct captured example into an explicit row error', async () => {
    const examples: CapturedFewShot[] = [{
      caseId: 'invalid-example',
      transcript: 'delete missing',
      seed: emptySeed(),
      expected: [{ op: 'delete_event', target: 'missing event' }],
    }];
    const { provider, requests } = stubProvider('anthropic', () => planResult([block]));

    const [result] = await runSet({
      suite: 'captured',
      entries: [entry('valid-row')],
      targets: [target(provider)],
      capturedFewShot: examples,
    });

    expect(requests).toHaveLength(0);
    expect(result.passed).toBe(false);
    expect(result.error).toMatch(/captured.*resolve|invalid.*captured/i);
    expect(result.telemetryStatus).toBe('unavailable');
  });

  it('isolates nested captured anchors from malicious provider mutation', async () => {
    const referenceSeed: SandboxState = {
      events: [
        {
          id: 'weekly-review', kind: 'event', title: 'Weekly review',
          start: '2026-07-18T09:00:00', end: '2026-07-18T09:30:00',
        },
        {
          id: 'lunch', kind: 'event', title: 'Lunch',
          start: '2026-07-18T12:00:00', end: '2026-07-18T13:00:00',
        },
      ],
    };
    const examples: CapturedFewShot[] = [
      {
        caseId: 'move-after-lunch',
        transcript: 'move after lunch',
        seed: referenceSeed,
        expected: [
          {
            op: 'move_event',
            target: 'weekly review',
            anchor: {
              relation: 'after',
              ref: 'lunch',
              bufferMin: 15,
            },
          },
        ],
      },
      {
        caseId: 'note-before-review',
        transcript: 'note before review',
        seed: referenceSeed,
        expected: [
          {
            op: 'add_note',
            text: 'bring the report',
            anchor: { relation: 'before', ref: 'weekly review' },
          },
        ],
      },
    ];
    const { provider } = stubProvider('anthropic', (request) => {
      const move = request.fewShot?.[0].expected[0];
      const note = request.fewShot?.[1].expected[0];
      if (move?.op === 'move_event' && move.anchor) {
        move.anchor.ref = 'provider-poisoned-move';
        move.anchor.bufferMin = 999;
      }
      if (note?.op === 'add_note') {
        note.anchor.ref = 'provider-poisoned-note';
      }
      return planResult([block]);
    });

    await runSet({
      suite: 'captured',
      entries: [entry('mutation-isolation')],
      targets: [target(provider)],
      capturedFewShot: examples,
    });

    expect(examples).toEqual([
      {
        caseId: 'move-after-lunch',
        transcript: 'move after lunch',
        seed: referenceSeed,
        expected: [
          {
            op: 'move_event',
            target: 'weekly review',
            anchor: {
              relation: 'after',
              ref: 'lunch',
              bufferMin: 15,
            },
          },
        ],
      },
      {
        caseId: 'note-before-review',
        transcript: 'note before review',
        seed: referenceSeed,
        expected: [
          {
            op: 'add_note',
            text: 'bring the report',
            anchor: { relation: 'before', ref: 'weekly review' },
          },
        ],
      },
    ]);
  });

  it('uses deterministic generated IDs without changing case identity', async () => {
    const { provider } = stubProvider('openai', () => planResult([block]));

    const [result] = await runSet({
      suite: 'captured',
      entries: [entry('stable-case')],
      targets: [target(provider)],
      nextId: () => {
        let id = 0;
        return () => `injected-${++id}`;
      },
    });

    expect(result.caseId).toBe('stable-case');
    expect(result.resolved[0]).toMatchObject({ id: 'injected-1' });
  });
});

describe('estimateCostUsd', () => {
  it('estimates only from frozen price evidence with complete token usage', () => {
    const price = frozenPrice('openai', 'gpt-4o');
    expect(estimateCostUsd(price, {
      inputTokens: 1_000_000,
      outputTokens: 1_000_000,
    })).toBeCloseTo(12.5);
    expect(estimateCostUsd(undefined, {
      inputTokens: 1_000,
      outputTokens: 1_000,
    })).toBeUndefined();
    expect(estimateCostUsd(price, { inputTokens: 1_000 })).toBeUndefined();
    expect(estimateCostUsd(price)).toBeUndefined();
  });

  it('adds the estimate to harness rows only when usage is complete', async () => {
    const { provider } = stubProvider('openai', () => planResult([block], {
      usage: { inputTokens: 1_000, outputTokens: 500 },
    }));

    const [result] = await runSet({
      suite: 'captured',
      entries: [entry('priced')],
      targets: [target(provider, 'gpt-4o', frozenPrice('openai', 'gpt-4o'))],
    });

    expect(result.estimatedCostUsd).toBeCloseTo(0.0075);
  });

  it('does not price complementary incomplete usage across repair attempts', async () => {
    const { provider } = stubProvider('openai', (_request, _options, callIndex) => {
      if (callIndex === 0) {
        return planResult([], {
          shapeErrors: [{ index: 0, op: 'unknown', message: 'repair me' }],
          usage: { inputTokens: 1_000 },
        });
      }

      return planResult([block], { usage: { outputTokens: 500 } });
    });

    const [result] = await runSet({
      suite: 'captured',
      entries: [entry('partial-repair-usage')],
      targets: [target(provider, 'gpt-4o')],
    });

    expect(result.passed).toBe(true);
    expect(result.usage).toBeUndefined();
    expect(result.estimatedCostUsd).toBeUndefined();
  });

  it('omits usage when a repair throws after one partial result', async () => {
    const { provider } = stubProvider('openai', (_request, _options, callIndex) => {
      if (callIndex === 0) {
        return planResult([], {
          shapeErrors: [{ index: 0, op: 'unknown', message: 'repair me' }],
          usage: { inputTokens: 1_000 },
        });
      }

      throw new Error('repair provider failed');
    });

    const [result] = await runSet({
      suite: 'captured',
      entries: [entry('partial-then-throw')],
      targets: [target(provider, 'gpt-4o')],
    });

    expect(result.passed).toBe(false);
    expect(result.usage).toBeUndefined();
    expect(result.estimatedCostUsd).toBeUndefined();
  });
});

describe('immutable execution and attempt evidence', () => {
  it('retains ordered complete evidence and reconciled telemetry for a successful repair', async () => {
    const { provider } = stubProvider('openai', (_request, _options, callIndex) => {
      if (callIndex === 0) {
        return planResult([], {
          raw: 'first invalid response',
          shapeErrors: [{ index: 0, op: 'unknown', message: 'repair me' }],
          request: { system: 'first system', body: { attempt: 1 } },
          usage: { inputTokens: 100, outputTokens: 20 },
          latencyMs: 7,
        });
      }
      return planResult([block], {
        raw: 'second valid response',
        request: { system: 'second system', body: { attempt: 2 } },
        usage: { inputTokens: 50, outputTokens: 10 },
        latencyMs: 11,
      });
    });
    const price = frozenPrice('openai', 'gpt-5.6-luna', 1, 2);

    const [result] = await runSet({
      suite: 'captured',
      entries: [entry('complete-repair')],
      targets: [target(provider, 'gpt-5.6-luna', price)],
    });

    expect(result).toMatchObject({
      passed: true,
      telemetryStatus: 'complete',
      usage: { inputTokens: 150, outputTokens: 30 },
      estimatedCostUsd: 0.00021,
      execution: expect.objectContaining({ modelId: 'gpt-5.6-luna' }),
      trace: {
        repaired: true,
        attempts: [
          {
            attempt: 1,
            status: 'completed',
            request: { system: 'first system', body: { attempt: 1 } },
            rawResponse: 'first invalid response',
            usage: { inputTokens: 100, outputTokens: 20 },
            latencyMs: 7,
          },
          {
            attempt: 2,
            status: 'completed',
            request: { system: 'second system', body: { attempt: 2 } },
            rawResponse: 'second valid response',
            usage: { inputTokens: 50, outputTokens: 10 },
            latencyMs: 11,
          },
        ],
      },
    });
  });

  it('keeps first-attempt token/cost evidence as a known lower bound when repair throws', async () => {
    const secret = 'key +/=';
    const { provider } = stubProvider('openai', (_request, _options, callIndex) => {
      if (callIndex === 0) {
        return planResult([], {
          raw: 'first invalid',
          shapeErrors: [{ index: 0, op: 'unknown', message: 'repair me' }],
          usage: { inputTokens: 100, outputTokens: 20 },
          latencyMs: 7,
        });
      }
      throw new Error(`repair failed and echoed ${secret}`);
    });
    const price = frozenPrice('openai', 'gpt-5.6-luna', 1, 2);
    const evalTarget = target(provider, 'gpt-5.6-luna', price);
    evalTarget.options.apiKey = secret;

    const [result] = await runSet({
      suite: 'captured',
      entries: [entry('failed-repair')],
      targets: [evalTarget],
    });

    expect(result.telemetryStatus).toBe('known-lower-bound');
    expect(result.usage).toEqual({ inputTokens: 100, outputTokens: 20 });
    expect(result.estimatedCostUsd).toBeCloseTo(0.00014);
    expect(result.trace?.attempts).toHaveLength(2);
    expect(result.trace?.attempts[0]).toMatchObject({ status: 'completed' });
    expect(result.trace?.attempts[1]).toMatchObject({
      status: 'failed',
      unavailableEvidence: 'Provider threw before returning safe request/response metadata.',
    });
    expect(result.trace?.attempts[1]).not.toHaveProperty('request');
    expect(JSON.stringify(result)).not.toContain(secret);
    expect(JSON.stringify(result)).not.toContain(encodeURIComponent(secret));
  });

  it('retains snapshot plus one failed attempt without fabricating telemetry on first-call failure', async () => {
    const secret = 'first-secret';
    const { provider } = stubProvider('gemini', () => {
      throw new Error(`network rejected ${secret}`);
    });
    const evalTarget = target(provider, 'gemini-3.1-flash-lite');
    evalTarget.options.apiKey = secret;

    const [result] = await runSet({
      suite: 'golden',
      entries: [entry('first-failure')],
      targets: [evalTarget],
    });

    expect(result.execution).toEqual(evalTarget.execution);
    expect(result.telemetryStatus).toBe('unavailable');
    expect(result).not.toHaveProperty('usage');
    expect(result).not.toHaveProperty('estimatedCostUsd');
    expect(result.trace?.attempts).toEqual([
      expect.objectContaining({ attempt: 1, status: 'failed' }),
    ]);
    expect(result.trace?.attempts[0]).not.toHaveProperty('request');
    expect(result.trace?.attempts[0]).not.toHaveProperty('usage');
    expect(result.trace?.attempts[0]).not.toHaveProperty('latencyMs');
    expect(JSON.stringify(result)).not.toContain(secret);
  });

  it('retains execution evidence on invalid expected-reference rows without calling a provider', async () => {
    const { provider, requests } = stubProvider('anthropic', () => planResult([block]));
    const evalTarget = target(provider, 'claude-haiku-4-5-20251001');

    const [result] = await runSet({
      suite: 'golden',
      entries: [entry('bad-reference', [{ op: 'delete_event', target: 'missing' }])],
      targets: [evalTarget],
    });

    expect(requests).toHaveLength(0);
    expect(result.execution).toEqual(evalTarget.execution);
    expect(result.telemetryStatus).toBe('unavailable');
    expect(result.error).toMatch(/expected operations failed/i);
  });

  it('uses the target snapshot price rather than a later/global model lookup', async () => {
    const { provider } = stubProvider('openai', () => planResult([block], {
      usage: { inputTokens: 1_000_000, outputTokens: 1_000_000 },
    }));
    const price = frozenPrice('openai', 'unknown-but-frozen', 3, 7);

    const [result] = await runSet({
      suite: 'captured',
      entries: [entry('frozen-price')],
      targets: [target(provider, 'unknown-but-frozen', price)],
    });

    expect(result.estimatedCostUsd).toBe(10);
    expect(result.execution.price).toEqual(price);
  });
});
