import type { BuildInfo } from '../buildInfo';
import {
  MODEL_POLICY_SET,
  PLANNER_COST_PROFILE,
  modelPolicy,
} from '../llm/models/policy';
import type {
  ModelCatalogState,
  ModelOption,
  ModelPolicy,
} from '../llm/models/types';
import {
  redactSecret,
} from '../llm/providers/discovery';
import type { PlanResult, Provider } from '../llm/types';
import { resolveOps, type RawOp } from '../sandbox/resolve';
import type {
  CalEvent,
  ResolvedOp,
  SandboxState,
} from '../sandbox/types';
import { validateResolved } from '../sandbox/validate';
import { normalizeOp } from './opEquality';
import type {
  EvalAttemptEvidence,
  EvalExecutionSnapshot,
  EvalRowTrace,
  FrozenPriceEvidence,
} from './types';
import { validateEvalCaseDraft } from './validate';

type EvalAttempt =
  | { status: 'completed'; result?: PlanResult; error?: unknown }
  | { status: 'failed'; result?: PlanResult; error?: unknown };

function cloneAndFreeze<T>(value: T): T {
  if (Array.isArray(value)) {
    return Object.freeze(value.map((item) => cloneAndFreeze(item))) as T;
  }
  if (typeof value === 'object' && value !== null) {
    const clone = Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, cloneAndFreeze(item)]),
    );
    return Object.freeze(clone) as T;
  }
  return value;
}

function snapshotPrice(policy: ModelPolicy): FrozenPriceEvidence | undefined {
  if (!policy.price) return undefined;
  return {
    ...policy.price,
    providerId: policy.providerId,
    modelId: policy.id,
    costProfile: { ...PLANNER_COST_PROFILE },
  };
}

export function createEvalExecutionSnapshot(input: {
  provider: Provider;
  model: ModelOption;
  catalog: ModelCatalogState;
  runStartedAt: string;
  buildInfo: Readonly<BuildInfo>;
}): EvalExecutionSnapshot {
  if (
    input.provider.id !== input.model.providerId
    || input.catalog.providerId !== input.model.providerId
    || input.catalog.selectedModel !== input.model.id
    || !input.catalog.models.some((model) => (
      model.id === input.model.id && model.providerId === input.model.providerId
    ))
  ) {
    throw new Error('Selected model does not match the provider catalog');
  }
  const policy = modelPolicy(input.model.providerId, input.model.id);
  if (!policy) {
    throw new Error(
      `No model policy for ${input.model.providerId}/${input.model.id}`,
    );
  }

  const revision = input.model.revision?.trim() || 'unknown';
  const snapshot: EvalExecutionSnapshot = {
    evalContractVersion: 'eval-contract-2026-07-18.1',
    runStartedAt: input.runStartedAt,
    providerId: input.provider.id,
    modelId: input.model.id,
    providerRevision: revision,
    ...(revision === 'unknown'
      ? {
          movingAliasCaveat:
            'The provider supplied no immutable revision; this model ID may be a moving alias.',
        }
      : {}),
    catalog: {
      source: input.catalog.source,
      ...(input.catalog.fetchedAt === undefined
        ? {}
        : { fetchedAt: input.catalog.fetchedAt }),
      stale: input.catalog.stale,
      accountVerified: input.catalog.accountVerified,
    },
    policy: {
      version: MODEL_POLICY_SET.version,
      asOf: MODEL_POLICY_SET.asOf,
      hash: input.buildInfo.modelPolicyHash,
      entry: { ...policy },
    },
    ...(policy.price ? { price: snapshotPrice(policy) } : {}),
    generation: input.provider.generationConfigEvidence(input.model.id),
    promptHash: input.buildInfo.promptHash,
    operationSchemaHash: input.buildInfo.operationSchemaHash,
    appBuildId: input.buildInfo.appBuildId,
    sourceSnapshotId: input.buildInfo.sourceSnapshotId,
    nondeterminismCaveat:
      'This is one stochastic model pass; results may vary between runs.',
  };
  return cloneAndFreeze(snapshot);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function redactedClone(value: unknown, apiKey: string): unknown {
  if (typeof value === 'string') return redactSecret(value, apiKey);
  if (Array.isArray(value)) {
    return value.map((item) => redactedClone(item, apiKey));
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [
      redactSecret(key, apiKey),
      redactedClone(item, apiKey),
    ]));
  }
  return value;
}

export function evalRowTrace(
  attempts: readonly EvalAttempt[],
  apiKey: string,
  capturedAt: string,
): EvalRowTrace {
  const evidence: EvalAttemptEvidence[] = attempts.map((attempt, index) => {
    if (attempt.status === 'failed') {
      return {
        attempt: index + 1,
        status: 'failed',
        error: redactSecret(errorMessage(attempt.error), apiKey),
        unavailableEvidence:
          'Provider threw before returning safe request/response metadata.',
      };
    }
    if (!attempt.result) {
      throw new Error(`Completed eval attempt ${index + 1} is missing result evidence`);
    }

    const result = attempt.result;
    return {
      attempt: index + 1,
      status: 'completed',
      request: redactedClone({
        system: result.request.system,
        body: result.request.body,
      }, apiKey) as { system: string; body: unknown },
      rawResponse: redactSecret(result.raw, apiKey),
      ...(result.usage ? { usage: { ...result.usage } } : {}),
      latencyMs: result.latencyMs,
    };
  });

  return cloneAndFreeze({
    attempts: evidence,
    repaired: evidence.length > 1,
    capturedAt,
  });
}

function normalizedText(value: string): string {
  return value.normalize('NFKC').trim().toLowerCase().replace(/\s+/gu, ' ');
}

function canonicalMinute(value: string | null): string | null {
  if (value === null) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value);
  if (!match) throw new Error(`Invalid timestamp: ${value}`);
  const [, year, month, day, hour, minute, second = '00'] = match;
  const date = new Date(0);
  date.setUTCFullYear(Number(year), Number(month) - 1, Number(day));
  date.setUTCHours(Number(hour), Number(minute), Number(second), 0);
  if (
    date.getUTCFullYear() !== Number(year)
    || date.getUTCMonth() + 1 !== Number(month)
    || date.getUTCDate() !== Number(day)
    || date.getUTCHours() !== Number(hour)
    || date.getUTCMinutes() !== Number(minute)
    || date.getUTCSeconds() !== Number(second)
  ) {
    throw new Error(`Invalid timestamp: ${value}`);
  }
  return `${year}-${month}-${day}T${hour}:${minute}`;
}

function normalizedOptional(value: string | undefined): string | null {
  return value === undefined ? null : normalizedText(value);
}

function seedEventIdentity(event: CalEvent): string {
  return JSON.stringify([
    normalizedText(event.kind),
    normalizedText(event.title),
    canonicalMinute(event.start),
    canonicalMinute(event.end),
    normalizedOptional(event.location),
    normalizedOptional(event.body),
  ]);
}

function normalizedResolvedOp(
  operation: ResolvedOp,
  seedEvents: ReadonlyMap<string, CalEvent>,
): ResolvedOp {
  switch (operation.op) {
    case 'add_event':
      return {
        op: 'add_event',
        id: 'generated',
        title: normalizedText(operation.title),
        start: operation.start,
        end: operation.end,
        ...(operation.location === undefined
          ? {}
          : { location: normalizedText(operation.location) }),
      };
    case 'block_time':
      return {
        op: 'block_time',
        id: 'generated',
        title: normalizedText(operation.title),
        start: operation.start,
        end: operation.end,
      };
    case 'add_note':
      return {
        op: 'add_note',
        id: 'generated',
        title: normalizedText(operation.title),
        start: operation.start,
        ...(operation.body === undefined
          ? {}
          : { body: normalizedText(operation.body) }),
      };
    case 'move_event': {
      const event = seedEvents.get(operation.id);
      if (!event) throw new Error(`Invalid resolved move target: ${operation.id}`);
      return {
        op: 'move_event',
        id: seedEventIdentity(event),
        start: operation.start,
        end: operation.end,
      };
    }
    case 'delete_event': {
      const event = seedEvents.get(operation.id);
      if (!event) throw new Error(`Invalid resolved delete target: ${operation.id}`);
      return { op: 'delete_event', id: seedEventIdentity(event) };
    }
  }
}

export interface SemanticExampleFingerprint {
  transcript: string;
  operations: string;
}

export function semanticExampleFingerprint(input: {
  transcript: string;
  seed: SandboxState;
  expected: readonly RawOp[];
}): SemanticExampleFingerprint {
  const validation = validateEvalCaseDraft({
    transcript: input.transcript,
    seed: input.seed,
    expected: input.expected,
  });
  if (!validation.ok) {
    throw new Error(`Invalid semantic example: ${validation.diagnostics.join('; ')}`);
  }

  let generated = 0;
  const resolution = resolveOps(
    validation.value.seed,
    validation.value.expected,
    () => `semantic-generated-${++generated}`,
  );
  if (resolution.errors.length > 0) {
    throw new Error(
      `Invalid semantic example resolution: ${resolution.errors.map((error) => error.message).join('; ')}`,
    );
  }
  const conflicts = validateResolved(validation.value.seed, resolution.resolved);
  if (conflicts.length > 0) {
    throw new Error(
      `Invalid semantic example conflicts: ${conflicts.map((conflict) => conflict.message).join('; ')}`,
    );
  }

  const seedEvents = new Map(
    validation.value.seed.events.map((event) => [event.id, event]),
  );
  const operations = resolution.resolved
    .map((operation) => normalizeOp(normalizedResolvedOp(operation, seedEvents)))
    .sort();
  return {
    transcript: normalizedText(validation.value.transcript),
    operations: JSON.stringify(operations),
  };
}
