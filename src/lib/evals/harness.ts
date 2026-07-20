import { planTurn, type TurnTrace } from '../llm/planTurn';
import type {
  ChatMessage,
  PlanRequest,
  PlanResult,
  Provider,
} from '../llm/types';
import { redactSecret } from '../llm/providers/discovery';
import { resolveOps, type RawOp } from '../sandbox/resolve';
import type { ResolvedOp, SandboxState } from '../sandbox/types';
import { validateResolved } from '../sandbox/validate';
import { estimateCostUsd } from './cost';
import { opsEqual } from './opEquality';
import {
  evalRowTrace,
  semanticExampleFingerprint,
} from './provenance';
import type {
  EvalEntry,
  EvalTarget,
  RunResult,
  RunSetOptions,
} from './types';

interface ExpectedEvaluation {
  resolved: ResolvedOp[];
  error?: string;
}

type EvalAttempt =
  | { status: 'completed'; result: PlanResult }
  | { status: 'failed'; error: unknown };

type CompleteUsage = Required<NonNullable<PlanResult['usage']>>;

interface Telemetry {
  status: RunResult['telemetryStatus'];
  usage?: CompleteUsage;
}

function cloneState(state: SandboxState): SandboxState {
  return { events: state.events.map((event) => ({ ...event })) };
}

function messagesFor(entry: EvalEntry): ChatMessage[] {
  return entry.messages
    ? entry.messages.map((message) => ({ ...message }))
    : [{ role: 'user', content: entry.transcript }];
}

function cloneRawOp(operation: RawOp): RawOp {
  switch (operation.op) {
    case 'move_event':
      return operation.anchor
        ? { ...operation, anchor: { ...operation.anchor } }
        : { ...operation };
    case 'add_note':
      return { ...operation, anchor: { ...operation.anchor } };
    default:
      return { ...operation };
  }
}

function expectedFor(entry: EvalEntry): ExpectedEvaluation {
  let id = 0;
  const result = resolveOps(
    cloneState(entry.seed),
    entry.expected,
    () => `expected-${entry.id}-${++id}`,
  );

  if (result.errors.length > 0) {
    const diagnostics = result.errors
      .map((error) => `#${error.index} ${error.op}: ${error.message}`)
      .join('; ');
    return {
      resolved: result.resolved,
      error: `Expected operations failed to resolve: ${diagnostics}`,
    };
  }

  const conflicts = validateResolved(cloneState(entry.seed), result.resolved);
  if (conflicts.length > 0) {
    const diagnostics = conflicts
      .map((conflict, index) => {
        const operation = conflict.opIndex === undefined
          ? ''
          : ` op #${conflict.opIndex}`;
        return `#${index}${operation} ${conflict.kind}: ${conflict.message}`;
      })
      .join('; ');
    return {
      resolved: result.resolved,
      error: `Expected operations are semantically invalid: ${diagnostics}`,
    };
  }

  return { resolved: result.resolved };
}

function planError(trace: TurnTrace): string | undefined {
  const diagnostics = [
    ...trace.shapeErrors.map(
      (error) => `shape #${error.index} ${error.op}: ${error.message}`,
    ),
    ...trace.resolveErrors.map(
      (error) => `resolve #${error.index} ${error.op}: ${error.message}`,
    ),
    ...trace.conflicts.map((conflict, index) => {
      const operation = conflict.opIndex === undefined
        ? ''
        : ` op #${conflict.opIndex}`;
      return `semantic #${index}${operation} ${conflict.kind}: ${conflict.message}`;
    }),
  ];

  return diagnostics.length > 0
    ? `Plan remained invalid after evaluation: ${diagnostics.join('; ')}`
    : undefined;
}

function defaultNextId(entry: EvalEntry, target: EvalTarget): () => string {
  let id = 0;
  return () => [
    'eval',
    entry.id,
    target.provider.id,
    target.options.model,
    ++id,
  ].join('-');
}

function trackingProvider(
  provider: Provider,
  attempts: EvalAttempt[],
): Provider {
  return {
    ...provider,
    async plan(request, options) {
      try {
        const result = await provider.plan(request, options);
        attempts.push({ status: 'completed', result });
        return result;
      } catch (error) {
        attempts.push({ status: 'failed', error });
        throw error;
      }
    },
  };
}

function isTokenCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function completeUsage(attempt: EvalAttempt): CompleteUsage | undefined {
  if (
    attempt.status !== 'completed'
    || !isTokenCount(attempt.result.usage?.inputTokens)
    || !isTokenCount(attempt.result.usage.outputTokens)
  ) {
    return undefined;
  }
  return {
    inputTokens: attempt.result.usage.inputTokens,
    outputTokens: attempt.result.usage.outputTokens,
  };
}

function telemetryFor(attempts: readonly EvalAttempt[]): Telemetry {
  const complete = attempts
    .map(completeUsage)
    .filter((usage): usage is CompleteUsage => usage !== undefined);
  if (complete.length === 0) return { status: 'unavailable' };

  const usage = complete.reduce<CompleteUsage>(
    (total, current) => ({
      inputTokens: total.inputTokens + current.inputTokens,
      outputTokens: total.outputTokens + current.outputTokens,
    }),
    { inputTokens: 0, outputTokens: 0 },
  );
  return {
    status: complete.length === attempts.length
      ? 'complete'
      : 'known-lower-bound',
    usage,
  };
}

function baseResult(
  options: RunSetOptions,
  entry: EvalEntry,
  target: EvalTarget,
  expectedResolved: ResolvedOp[],
): Pick<
  RunResult,
  | 'suite'
  | 'caseId'
  | 'providerId'
  | 'model'
  | 'execution'
  | 'expectedResolved'
> {
  return {
    suite: options.suite,
    caseId: entry.id,
    providerId: target.provider.id,
    model: target.options.model,
    execution: target.execution,
    expectedResolved,
  };
}

function capturedFewShotFor(
  options: RunSetOptions,
  entry: EvalEntry,
): PlanRequest['fewShot'] {
  if (options.suite !== 'captured' || !options.capturedFewShot) {
    return undefined;
  }

  const rowFingerprint = semanticExampleFingerprint({
    transcript: entry.transcript,
    seed: entry.seed,
    expected: entry.expected,
  });

  return options.capturedFewShot
    .filter((example) => example.caseId !== entry.id)
    .filter((example) => {
      let candidate;
      try {
        candidate = semanticExampleFingerprint(example);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`Invalid captured example ${example.caseId}: ${message}`);
      }
      return candidate.transcript !== rowFingerprint.transcript
        && candidate.operations !== rowFingerprint.operations;
    })
    .map(({ transcript, expected }) => ({
      transcript,
      expected: expected.map(cloneRawOp),
    }));
}

async function runRow(
  options: RunSetOptions,
  entry: EvalEntry,
  target: EvalTarget,
): Promise<RunResult> {
  const expected = expectedFor(entry);
  const base = baseResult(options, entry, target, expected.resolved);

  if (expected.error) {
    return {
      ...base,
      passed: false,
      rawOps: [],
      resolved: [],
      latencyMs: 0,
      telemetryStatus: 'unavailable',
      fewShotCount: 0,
      error: redactSecret(expected.error, target.options.apiKey),
    };
  }

  let request: PlanRequest;
  try {
    const fewShot = capturedFewShotFor(options, entry);
    request = {
      messages: messagesFor(entry),
      state: cloneState(entry.seed),
      ...(fewShot === undefined ? {} : { fewShot }),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ...base,
      passed: false,
      rawOps: [],
      resolved: [],
      latencyMs: 0,
      telemetryStatus: 'unavailable',
      fewShotCount: 0,
      error: redactSecret(message, target.options.apiKey),
    };
  }

  const monotonicNow = options.monotonicNow ?? (() => performance.now());
  const startedAt = monotonicNow();
  const attempts: EvalAttempt[] = [];
  const provider = trackingProvider(target.provider, attempts);

  try {
    const nextId = options.nextId?.(entry, target)
      ?? defaultNextId(entry, target);
    const trace = await planTurn(
      provider,
      request,
      target.options,
      nextId,
    );
    const error = planError(trace);
    const telemetry = telemetryFor(attempts);
    const estimatedCostUsd = estimateCostUsd(
      target.execution.price,
      telemetry.usage,
    );

    return {
      ...base,
      passed: error === undefined && opsEqual(trace.resolved, expected.resolved),
      rawOps: trace.rawOps,
      resolved: trace.resolved,
      latencyMs: trace.latencyMs,
      ...(telemetry.usage ? { usage: { ...telemetry.usage } } : {}),
      ...(estimatedCostUsd === undefined ? {} : { estimatedCostUsd }),
      trace: evalRowTrace(
        attempts,
        target.options.apiKey,
        target.execution.runStartedAt,
      ),
      telemetryStatus: telemetry.status,
      fewShotCount: trace.fewShotCount,
      ...(error
        ? { error: redactSecret(error, target.options.apiKey) }
        : {}),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const telemetry = telemetryFor(attempts);
    const estimatedCostUsd = estimateCostUsd(
      target.execution.price,
      telemetry.usage,
    );
    return {
      ...base,
      passed: false,
      rawOps: [],
      resolved: [],
      latencyMs: Math.max(0, monotonicNow() - startedAt),
      ...(telemetry.usage ? { usage: { ...telemetry.usage } } : {}),
      ...(estimatedCostUsd === undefined ? {} : { estimatedCostUsd }),
      ...(attempts.length > 0
        ? {
            trace: evalRowTrace(
              attempts,
              target.options.apiKey,
              target.execution.runStartedAt,
            ),
          }
        : {}),
      telemetryStatus: telemetry.status,
      fewShotCount: request.fewShot?.length ?? 0,
      error: redactSecret(
        `Provider evaluation failed: ${message}`,
        target.options.apiKey,
      ),
    };
  }
}

export async function runSet(options: RunSetOptions): Promise<RunResult[]> {
  const results: RunResult[] = [];

  for (const entry of options.entries) {
    for (const target of options.targets) {
      results.push(await runRow(options, entry, target));
    }
  }

  return results;
}
