export type ProviderId = 'anthropic' | 'openai' | 'gemini';

export type ModelLifecycle = 'stable' | 'preview' | 'legacy';

export type CatalogStatus = 'idle' | 'loading' | 'ready' | 'error';

export type CatalogSource = 'fallback' | 'live';

export type ModelGroup =
  | 'recommended'
  | 'compatible'
  | 'unpriced'
  | 'preview'
  | 'unavailable';

export interface DiscoveredModel {
  id: string;
  displayName: string;
  providerId: ProviderId;
  createdAt?: string;
  inputTokenLimit?: number;
  outputTokenLimit?: number;
  revision?: string;
}

export interface ModelDiscoveryOptions {
  apiKey: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

export interface ModelPrice {
  readonly inputUsdPerMillion: number;
  readonly outputUsdPerMillion: number;
  readonly units: 'usd_per_million_tokens';
  readonly asOf: string;
  readonly source: string;
}

export interface ModelPolicy {
  readonly id: string;
  readonly providerId: ProviderId;
  readonly plannerCompatible: boolean;
  readonly lifecycle: ModelLifecycle;
  readonly currentLineup: boolean;
  readonly price?: ModelPrice;
  readonly tieBreakRank: number;
}

export interface ModelPolicySet {
  readonly version: string;
  readonly asOf: string;
  readonly policies: readonly ModelPolicy[];
}

export interface ModelOption extends DiscoveredModel {
  lifecycle: ModelLifecycle | 'unknown';
  plannerCompatible: boolean;
  selectable: boolean;
  currentLineup: boolean;
  group: ModelGroup;
  estimatedPlannerCostUsd?: number;
  price?: ModelPrice;
}

export interface ModelCatalogState {
  providerId: ProviderId;
  status: CatalogStatus;
  source: CatalogSource;
  models: readonly ModelOption[];
  selectedModel: string | null;
  stale: boolean;
  accountVerified: boolean;
  fetchedAt?: string;
  error?: string;
}

export type GenerationEvidenceValue =
  | string
  | number
  | boolean
  | 'unsupported'
  | 'provider-default/unknown';

export interface GenerationConfigEvidence {
  endpoint: string;
  apiRevision: string;
  behaviorHeaders: Readonly<Record<string, string>>;
  responseFormat: string;
  maxOutputTokens: GenerationEvidenceValue;
  temperature: GenerationEvidenceValue;
  topP: GenerationEvidenceValue;
  reasoning: GenerationEvidenceValue;
  seed: GenerationEvidenceValue;
}
