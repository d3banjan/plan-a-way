import type {
  DiscoveredModel,
  ModelCatalogState,
  ModelGroup,
  ModelOption,
  ModelPolicy,
  ModelPolicySet,
  ModelPrice,
  ProviderId,
} from './types';

const POLICY_AS_OF = '2026-07-18';
const GOOGLE_PRICING = 'https://ai.google.dev/gemini-api/docs/pricing';
const OPENAI_CURRENT_PRICING = 'https://developers.openai.com/api/docs/models/compare';
const OPENAI_NANO_PRICING = 'https://developers.openai.com/api/docs/models/gpt-5.4-nano';
const ANTHROPIC_PRICING = 'https://platform.claude.com/docs/en/about-claude/pricing';

function price(
  inputUsdPerMillion: number,
  outputUsdPerMillion: number,
  source: string,
): ModelPrice {
  return Object.freeze({
    inputUsdPerMillion,
    outputUsdPerMillion,
    units: 'usd_per_million_tokens',
    asOf: POLICY_AS_OF,
    source,
  });
}

function frozenPolicy(policy: ModelPolicy): ModelPolicy {
  return Object.freeze(policy);
}

export const MODEL_POLICY_SET: ModelPolicySet = Object.freeze({
  version: 'model-policy-2026-07-18.1',
  asOf: POLICY_AS_OF,
  policies: Object.freeze([
    frozenPolicy({
      id: 'gemma-4-26b-a4b-it',
      providerId: 'gemini',
      plannerCompatible: false,
      lifecycle: 'stable',
      currentLineup: true,
      price: price(0, 0, GOOGLE_PRICING),
      tieBreakRank: 0,
    }),
    frozenPolicy({
      id: 'gemma-4-31b-it',
      providerId: 'gemini',
      plannerCompatible: false,
      lifecycle: 'stable',
      currentLineup: true,
      price: price(0, 0, GOOGLE_PRICING),
      tieBreakRank: 1,
    }),
    frozenPolicy({
      id: 'gemini-3.1-flash-lite',
      providerId: 'gemini',
      plannerCompatible: true,
      lifecycle: 'stable',
      currentLineup: true,
      price: price(0.25, 1.5, GOOGLE_PRICING),
      tieBreakRank: 0,
    }),
    frozenPolicy({
      id: 'gemini-3.5-flash',
      providerId: 'gemini',
      plannerCompatible: true,
      lifecycle: 'stable',
      currentLineup: true,
      price: price(1.5, 9, GOOGLE_PRICING),
      tieBreakRank: 1,
    }),
    frozenPolicy({
      id: 'gemini-3.1-pro-preview',
      providerId: 'gemini',
      plannerCompatible: true,
      lifecycle: 'preview',
      currentLineup: false,
      price: price(2, 12, GOOGLE_PRICING),
      tieBreakRank: 20,
    }),
    frozenPolicy({
      id: 'gpt-5.6-luna',
      providerId: 'openai',
      plannerCompatible: true,
      lifecycle: 'stable',
      currentLineup: true,
      price: price(1, 6, OPENAI_CURRENT_PRICING),
      tieBreakRank: 0,
    }),
    frozenPolicy({
      id: 'gpt-5.6-terra',
      providerId: 'openai',
      plannerCompatible: true,
      lifecycle: 'stable',
      currentLineup: true,
      price: price(2.5, 15, OPENAI_CURRENT_PRICING),
      tieBreakRank: 1,
    }),
    frozenPolicy({
      id: 'gpt-5.6-sol',
      providerId: 'openai',
      plannerCompatible: true,
      lifecycle: 'stable',
      currentLineup: true,
      price: price(5, 30, OPENAI_CURRENT_PRICING),
      tieBreakRank: 2,
    }),
    frozenPolicy({
      id: 'gpt-5.4-nano',
      providerId: 'openai',
      plannerCompatible: true,
      lifecycle: 'stable',
      currentLineup: false,
      price: price(0.2, 1.25, OPENAI_NANO_PRICING),
      tieBreakRank: 10,
    }),
    frozenPolicy({
      id: 'claude-haiku-4-5-20251001',
      providerId: 'anthropic',
      plannerCompatible: true,
      lifecycle: 'stable',
      currentLineup: true,
      price: price(1, 5, ANTHROPIC_PRICING),
      tieBreakRank: 0,
    }),
    frozenPolicy({
      id: 'claude-sonnet-5',
      providerId: 'anthropic',
      plannerCompatible: true,
      lifecycle: 'stable',
      currentLineup: true,
      price: price(2, 10, ANTHROPIC_PRICING),
      tieBreakRank: 1,
    }),
    frozenPolicy({
      id: 'claude-opus-4-8',
      providerId: 'anthropic',
      plannerCompatible: true,
      lifecycle: 'stable',
      currentLineup: true,
      price: price(5, 25, ANTHROPIC_PRICING),
      tieBreakRank: 2,
    }),
  ]),
});

export const PLANNER_COST_PROFILE = Object.freeze({
  version: 'planner-cost-profile-2026-07-18.1',
  inputTokens: 1_000,
  outputTokens: 200,
} as const);

const POLICY_BY_PROVIDER_AND_ID = new Map(
  MODEL_POLICY_SET.policies.map((policy) => [
    `${policy.providerId}\u0000${policy.id}`,
    policy,
  ]),
);

const GROUP_ORDER: Record<ModelGroup, number> = {
  recommended: 0,
  compatible: 1,
  unpriced: 2,
  preview: 3,
  unavailable: 4,
};

export function modelPolicy(
  providerId: ProviderId,
  id: string,
): ModelPolicy | undefined {
  return POLICY_BY_PROVIDER_AND_ID.get(`${providerId}\u0000${id}`);
}

export function estimatedPlannerCost(policy: ModelPolicy): number | undefined {
  if (!policy.price) return undefined;
  return (
    (policy.price.inputUsdPerMillion * PLANNER_COST_PROFILE.inputTokens)
    + (policy.price.outputUsdPerMillion * PLANNER_COST_PROFILE.outputTokens)
  ) / 1_000_000;
}

function groupFor(policy: ModelPolicy | undefined, selectable: boolean): ModelGroup {
  if (!policy || !selectable) return 'unavailable';
  if (policy.lifecycle === 'preview') return 'preview';
  if (!policy.price) return 'unpriced';
  return 'compatible';
}

function optionFromDiscovery(
  catalogProviderId: ProviderId,
  discovered: DiscoveredModel,
): ModelOption {
  const policy = discovered.providerId === catalogProviderId
    ? modelPolicy(discovered.providerId, discovered.id)
    : undefined;
  const plannerCompatible = policy?.plannerCompatible ?? false;
  const selectable = plannerCompatible && policy?.lifecycle !== 'legacy';
  const estimate = policy ? estimatedPlannerCost(policy) : undefined;

  return {
    ...discovered,
    lifecycle: policy?.lifecycle ?? 'unknown',
    plannerCompatible,
    selectable,
    currentLineup: policy?.currentLineup ?? false,
    group: groupFor(policy, selectable),
    ...(estimate === undefined ? {} : { estimatedPlannerCostUsd: estimate }),
    ...(policy?.price ? { price: policy.price } : {}),
  };
}

function normalizedDiscovery(models: readonly DiscoveredModel[]): DiscoveredModel[] {
  const seen = new Set<string>();
  const normalized: DiscoveredModel[] = [];

  for (const model of models) {
    const id = model.id.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    normalized.push({ ...model, id });
  }

  return normalized;
}

function policyRank(model: ModelOption): number {
  return modelPolicy(model.providerId, model.id)?.tieBreakRank
    ?? Number.POSITIVE_INFINITY;
}

function compareOptions(left: ModelOption, right: ModelOption): number {
  return (
    GROUP_ORDER[left.group] - GROUP_ORDER[right.group]
    || (left.estimatedPlannerCostUsd ?? Number.POSITIVE_INFINITY)
      - (right.estimatedPlannerCostUsd ?? Number.POSITIVE_INFINITY)
    || policyRank(left) - policyRank(right)
    || left.id.localeCompare(right.id)
  );
}

function automaticSelection(models: ModelOption[]): string | null {
  const candidates = models
    .filter((model) => {
      const policy = modelPolicy(model.providerId, model.id);
      return Boolean(
        model.selectable
        && policy?.plannerCompatible
        && policy.lifecycle === 'stable'
        && policy.currentLineup
        && policy.price,
      );
    })
    .sort((left, right) => (
      (left.estimatedPlannerCostUsd ?? Number.POSITIVE_INFINITY)
        - (right.estimatedPlannerCostUsd ?? Number.POSITIVE_INFINITY)
      || policyRank(left) - policyRank(right)
      || left.id.localeCompare(right.id)
    ));

  return candidates[0]?.id ?? null;
}

function selectedModel(
  models: ModelOption[],
  preferredModel: string | null,
): string | null {
  const preferredId = preferredModel?.trim() ?? '';
  const preferred = models.find((model) => (
    model.id === preferredId
    && model.selectable
    && model.lifecycle !== 'legacy'
  ));
  return preferred?.id ?? automaticSelection(models);
}

function catalogModels(
  providerId: ProviderId,
  discoveredModels: readonly DiscoveredModel[],
): ModelOption[] {
  const models = normalizedDiscovery(discoveredModels)
    .map((model) => optionFromDiscovery(providerId, model));
  const recommendedId = automaticSelection(models);
  return models
    .map((model) => (
      model.id === recommendedId
        ? { ...model, group: 'recommended' as const }
        : model
    ))
    .sort(compareOptions);
}

export function catalogFromDiscovery(
  providerId: ProviderId,
  discoveredModels: readonly DiscoveredModel[],
  preferredModel: string | null,
  fetchedAt: string,
): ModelCatalogState {
  const models = catalogModels(providerId, discoveredModels);
  return {
    providerId,
    status: 'ready',
    source: 'live',
    models,
    selectedModel: selectedModel(models, preferredModel),
    stale: false,
    accountVerified: true,
    fetchedAt,
  };
}

export function fallbackCatalog(
  providerId: ProviderId,
  modelIds: readonly string[],
  preferredModel: string | null,
  error?: string,
): ModelCatalogState {
  const models = catalogModels(
    providerId,
    modelIds.map((id) => ({ providerId, id, displayName: id.trim() })),
  );
  return {
    providerId,
    status: 'idle',
    source: 'fallback',
    models,
    selectedModel: selectedModel(models, preferredModel),
    stale: true,
    accountVerified: false,
    ...(error === undefined ? {} : { error }),
  };
}
