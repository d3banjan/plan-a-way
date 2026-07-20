import type { FewShot } from '../llm/prompt';
import type { TurnTrace } from '../llm/planTurn';
import { PLANNER_COST_PROFILE } from '../llm/models/policy';
import type {
  CatalogSource,
  GenerationConfigEvidence,
  ModelPolicy,
  ModelPrice,
  ProviderId,
} from '../llm/models/types';
import type {
  ChatMessage,
  PlanOpts,
  Provider,
} from '../llm/types';
import type { RawOp } from '../sandbox/resolve';
import type { ResolvedOp, SandboxState } from '../sandbox/types';

export interface EvalEntry {
  id: string;
  transcript: string;
  messages?: ChatMessage[];
  seed: SandboxState;
  expected: RawOp[];
}

export interface EvalCase extends EvalEntry {
  note?: string;
  createdAt: string;
}

export interface EvalCapture {
  transcript: string;
  messages?: ChatMessage[];
  seed: SandboxState;
  produced: RawOp[];
}

export interface SaveCaseIntent {
  transcript: string;
  messages?: ChatMessage[];
  seed: SandboxState;
  expected: RawOp[];
  note?: string;
}

export interface StoredTrace extends TurnTrace {
  id: string;
  providerId: Provider['id'];
  model: string;
  createdAt: string;
}

export interface FrozenPriceEvidence extends ModelPrice {
  providerId: ProviderId;
  modelId: string;
  costProfile: typeof PLANNER_COST_PROFILE;
}

export interface EvalExecutionSnapshot {
  evalContractVersion: 'eval-contract-2026-07-18.1';
  runStartedAt: string;
  providerId: ProviderId;
  modelId: string;
  providerRevision: string | 'unknown';
  movingAliasCaveat?: string;
  catalog: {
    source: CatalogSource;
    fetchedAt?: string;
    stale: boolean;
    accountVerified: boolean;
  };
  policy: {
    version: string;
    asOf: string;
    hash: string;
    entry: ModelPolicy;
  };
  price?: FrozenPriceEvidence;
  generation: GenerationConfigEvidence;
  promptHash: string;
  operationSchemaHash: string;
  appBuildId: string;
  sourceSnapshotId: string;
  nondeterminismCaveat: string;
}

export interface EvalAttemptEvidence {
  attempt: number;
  status: 'completed' | 'failed';
  request?: { system: string; body: unknown };
  rawResponse?: string;
  usage?: { inputTokens?: number; outputTokens?: number };
  latencyMs?: number;
  error?: string;
  unavailableEvidence?: string;
}

export interface EvalRowTrace {
  attempts: readonly EvalAttemptEvidence[];
  repaired: boolean;
  capturedAt: string;
}

export interface EvalTarget {
  provider: Provider;
  options: PlanOpts;
  execution: EvalExecutionSnapshot;
}

export interface CapturedFewShot extends FewShot {
  caseId: string;
  seed: SandboxState;
}

export interface RunSetOptions {
  suite: 'golden' | 'captured';
  entries: EvalEntry[];
  targets: EvalTarget[];
  capturedFewShot?: CapturedFewShot[];
  nextId?: (entry: EvalEntry, target: EvalTarget) => () => string;
  monotonicNow?: () => number;
}

export interface RunResult {
  suite: 'golden' | 'captured';
  caseId: string;
  providerId: Provider['id'];
  model: string;
  execution: EvalExecutionSnapshot;
  passed: boolean;
  rawOps: RawOp[];
  resolved: ResolvedOp[];
  expectedResolved: ResolvedOp[];
  latencyMs: number;
  usage?: { inputTokens?: number; outputTokens?: number };
  estimatedCostUsd?: number;
  trace?: EvalRowTrace;
  telemetryStatus: 'complete' | 'known-lower-bound' | 'unavailable';
  fewShotCount: number;
  error?: string;
}
