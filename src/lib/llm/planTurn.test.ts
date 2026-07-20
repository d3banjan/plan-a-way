import { describe, expect, it } from 'vitest';
import type { FewShot } from './prompt';
import { planTurn } from './planTurn';
import type {
  PlanRequest,
  PlanResult,
  Provider,
  ShapeError,
} from './types';
import type { RawOp } from '../sandbox/resolve';

interface Attempt {
  ops?: RawOp[];
  shapeErrors?: ShapeError[];
  raw?: string;
  request?: PlanResult['request'];
  usage?: PlanResult['usage'];
  latencyMs?: number;
}

function counter(): () => string {
  let value = 0;
  return () => `id${++value}`;
}

function stubProvider(sequence: Attempt[]): {
  provider: Provider;
  requests: PlanRequest[];
  calls: () => number;
} {
  const requests: PlanRequest[] = [];
  let callCount = 0;

  const provider: Provider = {
    id: 'anthropic',
    label: 'stub',
    fallbackModels: ['m'],
    async discoverModels() {
      return [{ providerId: 'anthropic', id: 'm', displayName: 'm' }];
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
    async plan(request): Promise<PlanResult> {
      requests.push(request);
      const attempt = sequence[Math.min(callCount, sequence.length - 1)];
      callCount += 1;
      const ops = attempt.ops ?? [];

      return {
        ops,
        shapeErrors: attempt.shapeErrors ?? [],
        raw: attempt.raw ?? JSON.stringify({ ops }),
        request: attempt.request ?? {
          system: `system-${callCount}`,
          body: { attempt: callCount },
        },
        usage: attempt.usage,
        latencyMs: attempt.latencyMs ?? 5,
      };
    },
  };

  return { provider, requests, calls: () => callCount };
}

const state = {
  events: [
    {
      id: 'lunch',
      kind: 'event' as const,
      title: 'Lunch',
      start: '2026-07-18T12:30:00',
      end: '2026-07-18T13:30:00',
    },
  ],
};

const request: PlanRequest = {
  messages: [{ role: 'user', content: 'plan this' }],
  state,
};

const options = { apiKey: 'k', model: 'm', now: 0 };

describe('planTurn', () => {
  it('resolves a clean first attempt without repair', async () => {
    const rawOps: RawOp[] = [
      {
        op: 'block_time',
        label: 'Deep work',
        start: '2026-07-18T14:00:00',
        end: '2026-07-18T15:00:00',
      },
    ];
    const { provider, calls } = stubProvider([
      {
        ops: rawOps,
        raw: 'first raw',
        request: { system: 'first system', body: { schema: 'first' } },
      },
    ]);

    const trace = await planTurn(provider, request, options, counter());

    expect(calls()).toBe(1);
    expect(trace).toMatchObject({
      request: { system: 'first system', body: { schema: 'first' } },
      system: 'first system',
      raw: 'first raw',
      rawOps,
      shapeErrors: [],
      resolveErrors: [],
      conflicts: [],
      repaired: false,
      fewShotCount: 0,
    });
    expect(trace.resolved).toEqual([
      expect.objectContaining({ op: 'block_time', id: 'id1', title: 'Deep work' }),
    ]);
  });

  it('repairs shape errors exactly once without resolving malformed ops', async () => {
    const { provider, requests, calls } = stubProvider([
      {
        ops: [
          {
            op: 'add_event',
            title: 'Must not resolve',
            start: '2026-07-18T13:00:00',
            end: '2026-07-18T14:00:00',
          },
        ],
        shapeErrors: [
          { index: 0, op: 'add_event', message: 'missing title' },
        ],
        raw: 'BAD RAW',
      },
      {
        ops: [
          {
            op: 'add_event',
            title: 'Dentist',
            start: '2026-07-18T15:00:00',
            end: '2026-07-18T16:00:00',
          },
        ],
      },
    ]);

    const trace = await planTurn(provider, request, options, counter());

    expect(calls()).toBe(2);
    expect(trace.repaired).toBe(true);
    expect(trace.shapeErrors).toEqual([]);
    expect(trace.resolved[0]).toMatchObject({ op: 'add_event', id: 'id1' });
    expect(requests[1].messages.at(-2)).toEqual({
      role: 'assistant',
      content: 'BAD RAW',
    });
    expect(requests[1].messages.at(-1)?.content).toMatch(/BAD RAW/);
    expect(requests[1].messages.at(-1)?.content).toMatch(/shape.*#0.*missing title/is);
  });

  it('repairs indexed resolve errors exactly once', async () => {
    const { provider, requests, calls } = stubProvider([
      {
        ops: [{ op: 'delete_event', target: 'missing' }],
        raw: 'unresolved raw',
      },
      {
        ops: [
          {
            op: 'move_event',
            target: 'lunch',
            start: '2026-07-18T15:00:00',
            end: '2026-07-18T16:00:00',
          },
        ],
      },
    ]);

    const trace = await planTurn(provider, request, options, counter());

    expect(calls()).toBe(2);
    expect(trace.repaired).toBe(true);
    expect(trace.resolveErrors).toEqual([]);
    expect(trace.resolved[0]).toMatchObject({ op: 'move_event', id: 'lunch' });
    expect(requests[1].messages.at(-1)?.content).toMatch(
      /resolve.*#0.*no event matches/is,
    );
  });

  it('repairs indexed semantic conflicts exactly once', async () => {
    const { provider, requests, calls } = stubProvider([
      {
        ops: [
          {
            op: 'add_event',
            title: 'Overlapping call',
            start: '2026-07-18T13:00:00',
            end: '2026-07-18T14:00:00',
          },
        ],
        raw: 'conflicting raw',
      },
      {
        ops: [
          {
            op: 'add_event',
            title: 'Moved call',
            start: '2026-07-18T15:00:00',
            end: '2026-07-18T16:00:00',
          },
        ],
      },
    ]);

    const trace = await planTurn(provider, request, options, counter());

    expect(calls()).toBe(2);
    expect(trace.repaired).toBe(true);
    expect(trace.conflicts).toEqual([]);
    expect(requests[1].messages.at(-1)?.content).toMatch(
      /semantic.*#0.*overlap/is,
    );
  });

  it('returns the second invalid attempt and never makes a third call', async () => {
    const secondErrors: ShapeError[] = [
      { index: 2, op: 'move_event', message: 'still malformed' },
    ];
    const { provider, calls } = stubProvider([
      {
        shapeErrors: [{ index: 0, op: 'add_event', message: 'malformed' }],
        raw: 'bad one',
      },
      { shapeErrors: secondErrors, raw: 'bad two' },
    ]);

    const trace = await planTurn(provider, request, options, counter());

    expect(calls()).toBe(2);
    expect(trace).toMatchObject({
      raw: 'bad two',
      shapeErrors: secondErrors,
      resolved: [],
      resolveErrors: [],
      conflicts: [],
      repaired: true,
    });
  });

  it('returns cumulative usage and latency with final attempt metadata', async () => {
    const { provider } = stubProvider([
      {
        shapeErrors: [{ index: 0, op: 'unknown', message: 'not an op' }],
        raw: 'bad raw',
        request: { system: 'first system', body: { attempt: 1 } },
        usage: { inputTokens: 10, outputTokens: 4 },
        latencyMs: 5,
      },
      {
        ops: [
          {
            op: 'block_time',
            label: 'Focus',
            start: '2026-07-18T15:00:00',
            end: '2026-07-18T16:00:00',
          },
        ],
        raw: 'final raw',
        request: {
          system: 'final system',
          body: { attempt: 2, schema: 'final' },
        },
        usage: { inputTokens: 7, outputTokens: 3 },
        latencyMs: 8,
      },
    ]);

    const trace = await planTurn(provider, request, options, counter());

    expect(trace).toMatchObject({
      request: {
        system: 'final system',
        body: { attempt: 2, schema: 'final' },
      },
      system: 'final system',
      raw: 'final raw',
      usage: { inputTokens: 17, outputTokens: 7 },
      latencyMs: 13,
    });
  });

  it('records how many few-shot examples were injected', async () => {
    const fewShot: FewShot[] = [
      { transcript: 'first', expected: [] },
      { transcript: 'second', expected: [] },
    ];
    const { provider } = stubProvider([{ ops: [] }]);

    const trace = await planTurn(
      provider,
      { ...request, fewShot },
      options,
      counter(),
    );

    expect(trace.fewShotCount).toBe(2);
  });
});
