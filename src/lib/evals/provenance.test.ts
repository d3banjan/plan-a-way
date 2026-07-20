import { describe, expect, it } from 'vitest';
import type { Provider } from '../llm/types';
import type { ModelCatalogState, ModelOption } from '../llm/models/types';
import { MODEL_POLICY_SET, PLANNER_COST_PROFILE } from '../llm/models/policy';
import type { RawOp } from '../sandbox/resolve';
import type { SandboxState } from '../sandbox/types';
import type { EvalExecutionSnapshot } from './types';
import {
  createEvalExecutionSnapshot,
  evalRowTrace,
  semanticExampleFingerprint,
} from './provenance';

const buildInfo = Object.freeze({
  appBuildId: 'test-fixture:tree-hash',
  promptHash: 'prompt-hash',
  operationSchemaHash: 'schema-hash',
  modelPolicyHash: 'policy-source-hash',
  sourceSnapshotId: 'source-tree-hash',
});
const lockedPolicy = MODEL_POLICY_SET.policies.find((entry) => (
  entry.providerId === 'openai' && entry.id === 'gpt-5.6-luna'
));
if (!lockedPolicy?.price) throw new Error('Test requires priced gpt-5.6-luna policy');
const lockedPrice = lockedPolicy.price;

function provider(): Provider {
  return {
    id: 'openai',
    label: 'OpenAI',
    fallbackModels: ['gpt-5.6-luna'],
    async discoverModels() { return []; },
    generationConfigEvidence(model) {
      return {
        endpoint: 'v1/chat/completions',
        apiRevision: 'v1',
        behaviorHeaders: { 'x-model-channel': model },
        responseFormat: 'json_schema',
        maxOutputTokens: 'provider-default/unknown',
        temperature: 'provider-default/unknown',
        topP: 'provider-default/unknown',
        reasoning: 'provider-default/unknown',
        seed: 'unsupported',
      };
    },
    async plan() { throw new Error('not used'); },
  };
}

function model(overrides: Partial<ModelOption> = {}): ModelOption {
  return {
    id: 'gpt-5.6-luna',
    displayName: 'GPT-5.6 Luna',
    providerId: 'openai',
    revision: 'revision-2026-07-18',
    lifecycle: 'stable',
    plannerCompatible: true,
    selectable: true,
    currentLineup: true,
    group: 'recommended',
    estimatedPlannerCostUsd: 0.0022,
    price: { ...lockedPrice },
    ...overrides,
  };
}

function catalog(selected: ModelOption): ModelCatalogState {
  return {
    providerId: selected.providerId,
    status: 'ready',
    source: 'live',
    models: [selected],
    selectedModel: selected.id,
    stale: false,
    accountVerified: true,
    fetchedAt: '2026-07-18T10:00:00.000Z',
  };
}

function snapshot(overrides: Partial<ModelOption> = {}): EvalExecutionSnapshot {
  const selected = model(overrides);
  return createEvalExecutionSnapshot({
    provider: provider(),
    model: selected,
    catalog: catalog(selected),
    runStartedAt: '2026-07-18T11:00:00.000Z',
    buildInfo,
  });
}

describe('createEvalExecutionSnapshot', () => {
  it('freezes exact provider, catalog, policy, price, generation, and source evidence', () => {
    const selected = model();
    const sourceCatalog = catalog(selected);
    const evidence = createEvalExecutionSnapshot({
      provider: provider(),
      model: selected,
      catalog: sourceCatalog,
      runStartedAt: '2026-07-18T11:00:00.000Z',
      buildInfo,
    });

    expect(evidence).toMatchObject({
      evalContractVersion: 'eval-contract-2026-07-18.1',
      runStartedAt: '2026-07-18T11:00:00.000Z',
      providerId: 'openai',
      modelId: 'gpt-5.6-luna',
      providerRevision: 'revision-2026-07-18',
      catalog: {
        source: 'live',
        fetchedAt: '2026-07-18T10:00:00.000Z',
        stale: false,
        accountVerified: true,
      },
      policy: {
        version: MODEL_POLICY_SET.version,
        asOf: MODEL_POLICY_SET.asOf,
        hash: 'policy-source-hash',
        entry: expect.objectContaining({
          providerId: 'openai',
          id: 'gpt-5.6-luna',
          currentLineup: true,
        }),
      },
      price: {
        providerId: 'openai',
        modelId: 'gpt-5.6-luna',
        inputUsdPerMillion: 1,
        outputUsdPerMillion: 6,
        units: 'usd_per_million_tokens',
        asOf: '2026-07-18',
        source: lockedPrice.source,
        costProfile: PLANNER_COST_PROFILE,
      },
      generation: {
        endpoint: 'v1/chat/completions',
        apiRevision: 'v1',
        behaviorHeaders: { 'x-model-channel': 'gpt-5.6-luna' },
        responseFormat: 'json_schema',
        maxOutputTokens: 'provider-default/unknown',
        temperature: 'provider-default/unknown',
        topP: 'provider-default/unknown',
        reasoning: 'provider-default/unknown',
        seed: 'unsupported',
      },
      promptHash: 'prompt-hash',
      operationSchemaHash: 'schema-hash',
      appBuildId: 'test-fixture:tree-hash',
      sourceSnapshotId: 'source-tree-hash',
      nondeterminismCaveat: expect.stringMatching(/stochastic|nondetermin/i),
    });
    expect(Object.isFrozen(evidence)).toBe(true);
    expect(Object.isFrozen(evidence.policy.entry)).toBe(true);
    expect(Object.isFrozen(evidence.generation.behaviorHeaders)).toBe(true);

    selected.revision = 'mutated';
    selected.price = undefined;
    sourceCatalog.models = [];
    sourceCatalog.stale = true;
    expect(evidence.providerRevision).toBe('revision-2026-07-18');
    expect(evidence.price?.source).toBe(lockedPrice.source);
    expect(evidence.catalog.stale).toBe(false);
  });

  it('labels missing provider revision as unknown with a moving-alias caveat', () => {
    const evidence = snapshot({ revision: undefined });
    expect(evidence.providerRevision).toBe('unknown');
    expect(evidence.movingAliasCaveat).toMatch(/revision|alias/i);
  });

  it('freezes price from the matched policy rather than mutable catalog metadata', () => {
    const evidence = snapshot({
      price: {
        inputUsdPerMillion: 999,
        outputUsdPerMillion: 999,
        units: 'usd_per_million_tokens',
        asOf: '2099-01-01',
        source: 'https://attacker.invalid/price',
      },
    });

    expect(evidence.price).toMatchObject({
      inputUsdPerMillion: lockedPrice.inputUsdPerMillion,
      outputUsdPerMillion: lockedPrice.outputUsdPerMillion,
      asOf: lockedPrice.asOf,
      source: lockedPrice.source,
    });
  });
});

describe('evalRowTrace', () => {
  it('deep-clones, freezes, and redacts raw and URL-encoded key echoes in every string leaf', () => {
    const key = 'secret +/=';
    const encoded = encodeURIComponent(key);
    const result = {
      ops: [] as RawOp[],
      shapeErrors: [],
      raw: `raw ${key} and ${encoded}`,
      request: {
        system: `system ${key}`,
        body: { nested: [`url=${encoded}`, { key }] },
      },
      usage: { inputTokens: 12, outputTokens: 3 },
      latencyMs: 9,
    };

    const trace = evalRowTrace([
      { status: 'completed', result },
      { status: 'failed', error: new Error(`retry leaked ${key} ${encoded}`) },
    ], key, '2026-07-18T11:01:00.000Z');
    const serialized = JSON.stringify(trace);

    expect(trace).toMatchObject({
      repaired: true,
      capturedAt: '2026-07-18T11:01:00.000Z',
      attempts: [
        {
          attempt: 1,
          status: 'completed',
          request: expect.any(Object),
          rawResponse: expect.any(String),
          usage: { inputTokens: 12, outputTokens: 3 },
          latencyMs: 9,
        },
        {
          attempt: 2,
          status: 'failed',
          error: expect.stringContaining('[redacted]'),
          unavailableEvidence: 'Provider threw before returning safe request/response metadata.',
        },
      ],
    });
    expect(serialized).not.toContain(key);
    expect(serialized).not.toContain(encoded);
    expect(serialized).toContain('[redacted]');
    expect(trace.attempts[1]).not.toHaveProperty('request');
    expect(trace.attempts[1]).not.toHaveProperty('usage');
    expect(trace.attempts[1]).not.toHaveProperty('latencyMs');
    expect(Object.isFrozen(trace)).toBe(true);
    expect(Object.isFrozen(trace.attempts)).toBe(true);

    (result.request as { system: string; body: unknown }).body = { changed: true };
    expect(JSON.stringify(trace)).toBe(serialized);
  });
});

const seeded = (id: string): SandboxState => ({
  events: [{
    id,
    kind: 'event',
    title: '  Team   Sync ',
    start: '2026-07-18T09:00:00',
    end: '2026-07-18T09:30:00',
    location: 'Room 1',
  }],
});

describe('semanticExampleFingerprint', () => {
  it('normalizes transcript NFKC/case/whitespace and seed-local IDs', () => {
    const first = semanticExampleFingerprint({
      transcript: '  ＭＯＶＥ   TEAM sync  ',
      seed: seeded('seed-id-a'),
      expected: [{
        op: 'move_event',
        target: 'team sync',
        start: '2026-07-18T10:00',
        end: '2026-07-18T10:30',
        reason: 'first wording',
      }],
    });
    const second = semanticExampleFingerprint({
      transcript: 'move team SYNC',
      seed: seeded('different-internal-id'),
      expected: [{
        op: 'move_event',
        target: ' TEAM   SYNC ',
        start: '2026-07-18T10:00:00',
        end: '2026-07-18T10:30:00',
        reason: 'ignored wording',
      }],
    });

    expect(first).toEqual(second);
    expect(first.operations).not.toContain('seed-id-a');
    expect(first.operations).not.toContain('different-internal-id');
  });

  it('makes operation order, generated IDs, reason, emoji, and minute spelling non-meaningful', () => {
    const first = semanticExampleFingerprint({
      transcript: 'first wording',
      seed: { events: [] },
      expected: [
        {
          op: 'block_time', label: 'Focus',
          start: '2026-07-18T14:00', end: '2026-07-18T15:00', emoji: '🧠', reason: 'one',
        },
        {
          op: 'add_note', text: 'Call Sam',
          anchor: { relation: 'at', time: '2026-07-18T16:00' }, reason: 'two',
        },
      ],
    });
    const reversed = semanticExampleFingerprint({
      transcript: 'paraphrased wording',
      seed: { events: [] },
      expected: [
        {
          op: 'add_note', text: ' call   sam ',
          anchor: { relation: 'at', time: '2026-07-18T16:00:00' }, emoji: '☎️',
        },
        {
          op: 'block_time', label: ' focus ',
          start: '2026-07-18T14:00:00', end: '2026-07-18T15:00:00', reason: 'changed',
        },
      ],
    });

    expect(first.transcript).not.toBe(reversed.transcript);
    expect(first.operations).toBe(reversed.operations);
  });

  it('preserves the explicit OR duplicate boundary and rejects invalid evidence', () => {
    const sameTranscriptDifferentAnswer = [
      semanticExampleFingerprint({
        transcript: 'same prompt', seed: { events: [] }, expected: [{ ...blockAt(9) }],
      }),
      semanticExampleFingerprint({
        transcript: ' SAME   PROMPT ', seed: { events: [] }, expected: [{ ...blockAt(11) }],
      }),
    ];
    expect(sameTranscriptDifferentAnswer[0].transcript)
      .toBe(sameTranscriptDifferentAnswer[1].transcript);
    expect(sameTranscriptDifferentAnswer[0].operations)
      .not.toBe(sameTranscriptDifferentAnswer[1].operations);

    expect(() => semanticExampleFingerprint({
      transcript: 'invalid',
      seed: { events: [] },
      expected: [{ op: 'delete_event', target: 'missing' }],
    })).toThrow(/resolve|invalid|missing/i);
  });
});

function blockAt(hour: number): RawOp {
  const start = String(hour).padStart(2, '0');
  const end = String(hour + 1).padStart(2, '0');
  return {
    op: 'block_time',
    label: 'Focus',
    start: `2026-07-18T${start}:00:00`,
    end: `2026-07-18T${end}:00:00`,
  };
}
