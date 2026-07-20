// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RunResult } from './types';
import { evalRowTrace } from './provenance';
import { downloadResultsJson, exportResultsJson } from './resultsIo';

const secret = 'eval key +/=';

function result(): RunResult {
  return {
    suite: 'captured',
    caseId: 'case-1',
    providerId: 'openai',
    model: 'gpt-5.6-luna',
    execution: {
      evalContractVersion: 'eval-contract-2026-07-18.1',
      runStartedAt: '2026-07-18T12:00:00.000Z',
      providerId: 'openai',
      modelId: 'gpt-5.6-luna',
      providerRevision: 'unknown',
      movingAliasCaveat: 'The provider supplied no immutable revision; this model ID may be a moving alias.',
      catalog: {
        source: 'live',
        fetchedAt: '2026-07-18T11:59:00.000Z',
        stale: false,
        accountVerified: true,
      },
      policy: {
        version: 'model-policy-2026-07-18.1',
        asOf: '2026-07-18',
        hash: 'policy-hash',
        entry: {
          id: 'gpt-5.6-luna',
          providerId: 'openai',
          plannerCompatible: true,
          lifecycle: 'stable',
          currentLineup: true,
          price: {
            inputUsdPerMillion: 1,
            outputUsdPerMillion: 6,
            units: 'usd_per_million_tokens',
            asOf: '2026-07-18',
            source: 'https://example.test/pricing',
          },
          tieBreakRank: 0,
        },
      },
      price: {
        providerId: 'openai',
        modelId: 'gpt-5.6-luna',
        inputUsdPerMillion: 1,
        outputUsdPerMillion: 6,
        units: 'usd_per_million_tokens',
        asOf: '2026-07-18',
        source: 'https://example.test/pricing',
        costProfile: {
          version: 'planner-cost-profile-2026-07-18.1',
          inputTokens: 1_000,
          outputTokens: 200,
        },
      },
      generation: {
        endpoint: 'v1/chat/completions',
        apiRevision: 'v1',
        behaviorHeaders: {},
        responseFormat: 'json_schema',
        maxOutputTokens: 'provider-default/unknown',
        temperature: 'provider-default/unknown',
        topP: 'provider-default/unknown',
        reasoning: 'provider-default/unknown',
        seed: 'unsupported',
      },
      promptHash: 'prompt-hash',
      operationSchemaHash: 'schema-hash',
      appBuildId: 'local-uncommitted:tree-hash',
      sourceSnapshotId: 'source-tree-hash',
      nondeterminismCaveat: 'This is one stochastic model pass; results may vary between runs.',
    },
    passed: true,
    rawOps: [],
    resolved: [],
    expectedResolved: [],
    latencyMs: 13,
    usage: { inputTokens: 10, outputTokens: 2 },
    estimatedCostUsd: 0.000022,
    trace: evalRowTrace([{
      status: 'completed',
      result: {
        ops: [],
        shapeErrors: [],
        raw: `raw ${secret} ${encodeURIComponent(secret)}`,
        request: {
          system: `system ${secret}`,
          body: { credentialEcho: encodeURIComponent(secret) },
        },
        usage: { inputTokens: 10, outputTokens: 2 },
        latencyMs: 13,
      },
    }], secret, '2026-07-18T12:00:01.000Z'),
    telemetryStatus: 'complete',
    fewShotCount: 1,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('eval result evidence export', () => {
  it('round-trips exact immutable snapshot, rates, trace, hashes, and caveats', () => {
    const source = result();
    const raw = exportResultsJson([source], '2026-07-18T13:00:00.000Z');
    const parsed = JSON.parse(raw);

    expect(parsed).toEqual({
      version: 1,
      exportedAt: '2026-07-18T13:00:00.000Z',
      results: [source],
    });
    expect(parsed.results[0].execution.price).toEqual(source.execution.price);
    expect(parsed.results[0].execution.promptHash).toBe('prompt-hash');
    expect(parsed.results[0].execution.operationSchemaHash).toBe('schema-hash');
    expect(parsed.results[0].execution.nondeterminismCaveat).toMatch(/stochastic/i);
    expect(parsed.results[0].trace.attempts[0].request).toBeTruthy();
    expect(raw).not.toContain(secret);
    expect(raw).not.toContain(encodeURIComponent(secret));
  });

  it('rejects an empty result set', () => {
    expect(() => exportResultsJson([], '2026-07-18T13:00:00.000Z'))
      .toThrow(/no eval results/i);
    expect(() => downloadResultsJson([], '2026-07-18T13:00:00.000Z'))
      .toThrow(/no eval results/i);
  });

  it('downloads evidence with the dedicated filename and always revokes object URLs', () => {
    const createObjectURL = vi.spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:eval-results');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    downloadResultsJson([result()], '2026-07-18T13:00:00.000Z');

    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(click).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:eval-results');
    expect(document.querySelector('a')).toBeNull();
  });

  it('revokes and removes the anchor even when the browser click fails', () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:eval-results');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {
      throw new Error('download blocked');
    });

    expect(() => downloadResultsJson(
      [result()],
      '2026-07-18T13:00:00.000Z',
      'custom-results.json',
    )).toThrow('download blocked');
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:eval-results');
    expect(document.querySelector('a')).toBeNull();
  });
});
