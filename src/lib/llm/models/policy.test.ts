import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  MODEL_POLICY_SET,
  PLANNER_COST_PROFILE,
  catalogFromDiscovery,
  estimatedPlannerCost,
  fallbackCatalog,
  modelPolicy,
} from './policy';
import type {
  DiscoveredModel,
  GenerationConfigEvidence,
  ModelCatalogState,
  ModelOption,
  ModelPolicy,
  ModelPolicySet,
  ProviderId,
} from './types';

function discovered(
  providerId: ProviderId,
  id: string,
  displayName = id,
): DiscoveredModel {
  return { providerId, id, displayName };
}

describe('MODEL_POLICY_SET', () => {
  it('keeps the public evidence and catalog collections readonly and exact', () => {
    expectTypeOf<ModelPolicySet['policies']>()
      .toEqualTypeOf<readonly ModelPolicy[]>();
    expectTypeOf<ModelCatalogState['models']>()
      .toEqualTypeOf<readonly ModelOption[]>();
    expectTypeOf<GenerationConfigEvidence>().toEqualTypeOf<{
      endpoint: string;
      apiRevision: string;
      behaviorHeaders: Readonly<Record<string, string>>;
      responseFormat: string;
      maxOutputTokens: string | number | boolean;
      temperature: string | number | boolean;
      topP: string | number | boolean;
      reasoning: string | number | boolean;
      seed: string | number | boolean;
    }>();
    expectTypeOf(catalogFromDiscovery).parameter(1)
      .toEqualTypeOf<readonly DiscoveredModel[]>();
    expectTypeOf(fallbackCatalog).parameter(1)
      .toEqualTypeOf<readonly string[]>();
  });

  it('locks the dated policy and planner cost profile', () => {
    expect(MODEL_POLICY_SET.version).toBe('model-policy-2026-07-18.1');
    expect(MODEL_POLICY_SET.asOf).toBe('2026-07-18');
    expect(PLANNER_COST_PROFILE).toEqual({
      version: 'planner-cost-profile-2026-07-18.1',
      inputTokens: 1_000,
      outputTokens: 200,
    });
    expect(Object.isFrozen(MODEL_POLICY_SET)).toBe(true);
    expect(Object.isFrozen(MODEL_POLICY_SET.policies)).toBe(true);
    expect(MODEL_POLICY_SET.policies.every(Object.isFrozen)).toBe(true);
    expect(MODEL_POLICY_SET.policies
      .filter((policy) => policy.price !== undefined)
      .every((policy) => Object.isFrozen(policy.price))).toBe(true);
  });

  it('looks policies up by provider and exact model ID', () => {
    expect(modelPolicy('openai', 'gpt-5.6-luna')).toMatchObject({
      id: 'gpt-5.6-luna',
      providerId: 'openai',
      plannerCompatible: true,
      lifecycle: 'stable',
      currentLineup: true,
    });
    expect(modelPolicy('gemini', 'gpt-5.6-luna')).toBeUndefined();
    expect(modelPolicy('openai', ' GPT-5.6-LUNA ')).toBeUndefined();
  });

  it('records exact provider-qualified rates and planner estimates', () => {
    const google = modelPolicy('gemini', 'gemini-3.1-flash-lite');
    const openai = modelPolicy('openai', 'gpt-5.6-luna');
    const anthropic = modelPolicy('anthropic', 'claude-haiku-4-5-20251001');

    expect(google?.price).toMatchObject({
      inputUsdPerMillion: 0.25,
      outputUsdPerMillion: 1.5,
      units: 'usd_per_million_tokens',
      asOf: '2026-07-18',
      source: 'https://ai.google.dev/gemini-api/docs/pricing',
    });
    expect(openai?.price?.source).toBe(
      'https://developers.openai.com/api/docs/models/compare',
    );
    expect(modelPolicy('openai', 'gpt-5.4-nano')?.price?.source).toBe(
      'https://developers.openai.com/api/docs/models/gpt-5.4-nano',
    );
    expect(anthropic?.price?.source).toBe(
      'https://platform.claude.com/docs/en/about-claude/pricing',
    );
    expect(estimatedPlannerCost(google!)).toBe(0.00055);
    expect(estimatedPlannerCost(openai!)).toBe(0.0022);
    expect(estimatedPlannerCost(anthropic!)).toBe(0.002);
  });

  it('keeps hosted Gemma 4 visible in policy but planner-incompatible', () => {
    expect(modelPolicy('gemini', 'gemma-4-26b-a4b-it')).toMatchObject({
      plannerCompatible: false,
      lifecycle: 'stable',
      currentLineup: true,
      price: {
        inputUsdPerMillion: 0,
        outputUsdPerMillion: 0,
      },
    });
    expect(modelPolicy('gemini', 'gemma-4-31b-it')?.plannerCompatible).toBe(false);
  });

  it('does not expose mutable policy prices through catalog options', () => {
    const catalog = catalogFromDiscovery(
      'openai',
      [discovered('openai', 'gpt-5.6-luna')],
      null,
      '2026-07-18T12:00:00.000Z',
    );
    const optionPrice = catalog.models[0].price;

    expect(optionPrice).toBe(modelPolicy('openai', 'gpt-5.6-luna')?.price);
    expect(Object.isFrozen(optionPrice)).toBe(true);
    expect(Reflect.set(optionPrice!, 'inputUsdPerMillion', 999)).toBe(false);
    expect(modelPolicy('openai', 'gpt-5.6-luna')?.price?.inputUsdPerMillion)
      .toBe(1);
    expect(catalogFromDiscovery(
      'openai',
      [discovered('openai', 'gpt-5.6-luna')],
      null,
      '2026-07-18T12:00:00.000Z',
    ).selectedModel).toBe('gpt-5.6-luna');
  });
});

describe('catalogFromDiscovery', () => {
  it.each([
    [
      'gemini',
      [
        'gemma-4-31b-it',
        'gemma-4-26b-a4b-it',
        'gemini-3.5-flash',
        'gemini-3.1-flash-lite',
      ],
      'gemini-3.1-flash-lite',
    ],
    [
      'openai',
      ['gpt-5.4-nano', 'gpt-5.6-terra', 'gpt-5.6-luna'],
      'gpt-5.6-luna',
    ],
    [
      'anthropic',
      ['claude-opus-4-8', 'claude-sonnet-5', 'claude-haiku-4-5-20251001'],
      'claude-haiku-4-5-20251001',
    ],
  ] as const)(
    'chooses the cheapest current-lineup %s model',
    (providerId, ids, expected) => {
      const catalog = catalogFromDiscovery(
        providerId,
        ids.map((id) => discovered(providerId, id)),
        null,
        '2026-07-18T12:00:00.000Z',
      );

      expect(catalog.selectedModel).toBe(expected);
      expect(catalog).toMatchObject({
        providerId,
        status: 'ready',
        source: 'live',
        stale: false,
        accountVerified: true,
        fetchedAt: '2026-07-18T12:00:00.000Z',
      });
    },
  );

  it('preserves an explicitly selected eligible current model', () => {
    const catalog = catalogFromDiscovery(
      'openai',
      ['gpt-5.6-luna', 'gpt-5.6-terra'].map((id) => discovered('openai', id)),
      'gpt-5.6-terra',
      '2026-07-18T12:00:00.000Z',
    );

    expect(catalog.selectedModel).toBe('gpt-5.6-terra');
    expect(catalog.models.map(({ id, group }) => ({ id, group }))).toEqual([
      { id: 'gpt-5.6-luna', group: 'recommended' },
      { id: 'gpt-5.6-terra', group: 'compatible' },
    ]);
  });

  it('preserves an explicitly selected compatible preview or earlier stable model', () => {
    const preview = catalogFromDiscovery(
      'gemini',
      [
        discovered('gemini', 'gemini-3.1-flash-lite'),
        discovered('gemini', 'gemini-3.1-pro-preview'),
      ],
      'gemini-3.1-pro-preview',
      '2026-07-18T12:00:00.000Z',
    );
    const earlier = catalogFromDiscovery(
      'openai',
      [
        discovered('openai', 'gpt-5.4-nano'),
        discovered('openai', 'gpt-5.6-luna'),
      ],
      'gpt-5.4-nano',
      '2026-07-18T12:00:00.000Z',
    );

    expect(preview.selectedModel).toBe('gemini-3.1-pro-preview');
    expect(earlier.selectedModel).toBe('gpt-5.4-nano');
  });

  it('does not automatically choose a cheaper earlier generation', () => {
    const catalog = catalogFromDiscovery(
      'openai',
      [
        discovered('openai', 'gpt-5.4-nano'),
        discovered('openai', 'gpt-5.6-luna'),
      ],
      null,
      '2026-07-18T12:00:00.000Z',
    );

    expect(catalog.selectedModel).toBe('gpt-5.6-luna');
  });

  it('shows returned Gemma rows but never selects them', () => {
    const catalog = catalogFromDiscovery(
      'gemini',
      [
        discovered('gemini', 'gemma-4-26b-a4b-it', 'Gemma 4 26B'),
        discovered('gemini', 'gemma-4-31b-it', 'Gemma 4 31B'),
        discovered('gemini', 'gemini-3.1-flash-lite', 'Gemini 3.1 Flash-Lite'),
      ],
      'gemma-4-26b-a4b-it',
      '2026-07-18T12:00:00.000Z',
    );

    expect(catalog.selectedModel).toBe('gemini-3.1-flash-lite');
    expect(catalog.models.filter((model) => model.id.startsWith('gemma-')))
      .toEqual([
        expect.objectContaining({
          id: 'gemma-4-26b-a4b-it',
          displayName: 'Gemma 4 26B',
          plannerCompatible: false,
          selectable: false,
          group: 'unavailable',
        }),
        expect.objectContaining({
          id: 'gemma-4-31b-it',
          displayName: 'Gemma 4 31B',
          plannerCompatible: false,
          selectable: false,
          group: 'unavailable',
        }),
      ]);
  });

  it('normalizes IDs, drops blanks, and keeps first valid duplicate metadata', () => {
    const catalog = catalogFromDiscovery(
      'openai',
      [
        discovered('openai', '   ', 'blank'),
        discovered('openai', ' gpt-5.6-luna ', 'First'),
        discovered('openai', 'gpt-5.6-luna', 'Second'),
      ],
      null,
      '2026-07-18T12:00:00.000Z',
    );

    expect(catalog.models).toHaveLength(1);
    expect(catalog.models[0]).toMatchObject({
      id: 'gpt-5.6-luna',
      displayName: 'First',
    });
  });

  it('keeps unknown returned models visible and unselectable', () => {
    const catalog = catalogFromDiscovery(
      'anthropic',
      [discovered('anthropic', 'claude-future-unknown', 'Future Claude')],
      null,
      '2026-07-18T12:00:00.000Z',
    );

    expect(catalog.selectedModel).toBeNull();
    expect(catalog.models).toEqual([
      expect.objectContaining({
        id: 'claude-future-unknown',
        lifecycle: 'unknown',
        plannerCompatible: false,
        selectable: false,
        currentLineup: false,
        group: 'unavailable',
      }),
    ]);
  });
});

describe('fallbackCatalog', () => {
  it('labels fallback rows as stale and not account-verified', () => {
    const catalog = fallbackCatalog(
      'openai',
      ['gpt-5.6-luna', 'gpt-5.6-terra'],
      null,
      'No key',
    );

    expect(catalog).toMatchObject({
      providerId: 'openai',
      status: 'idle',
      source: 'fallback',
      selectedModel: 'gpt-5.6-luna',
      stale: true,
      accountVerified: false,
      error: 'No key',
    });
    expect(catalog.models.map((model) => model.displayName)).toEqual([
      'gpt-5.6-luna',
      'gpt-5.6-terra',
    ]);
  });
});
