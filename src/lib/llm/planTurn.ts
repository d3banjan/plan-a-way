import {
  resolveOps,
  type RawOp,
  type ResolveError,
} from '../sandbox/resolve';
import type { ResolvedOp, SandboxState } from '../sandbox/types';
import {
  validateResolved,
  type Conflict,
} from '../sandbox/validate';
import type {
  PlanOpts,
  PlanRequest,
  PlanResult,
  Provider,
  ShapeError,
} from './types';

export interface TurnTrace {
  request: PlanResult['request'];
  system: string;
  raw: string;
  rawOps: RawOp[];
  resolved: ResolvedOp[];
  shapeErrors: ShapeError[];
  resolveErrors: ResolveError[];
  conflicts: Conflict[];
  usage?: PlanResult['usage'];
  latencyMs: number;
  repaired: boolean;
  fewShotCount: number;
}

interface Evaluation {
  resolved: ResolvedOp[];
  shapeErrors: ShapeError[];
  resolveErrors: ResolveError[];
  conflicts: Conflict[];
}

function evaluate(
  state: SandboxState,
  result: PlanResult,
  nextId: () => string,
): Evaluation {
  if (result.shapeErrors.length > 0) {
    return {
      resolved: [],
      shapeErrors: result.shapeErrors,
      resolveErrors: [],
      conflicts: [],
    };
  }

  const { resolved, errors: resolveErrors } = resolveOps(
    state,
    result.ops,
    nextId,
  );

  return {
    resolved,
    shapeErrors: [],
    resolveErrors,
    conflicts: validateResolved(state, resolved),
  };
}

function needsRepair(evaluation: Evaluation): boolean {
  return (
    evaluation.shapeErrors.length > 0
    || evaluation.resolveErrors.length > 0
    || evaluation.conflicts.length > 0
  );
}

function repairMessage(result: PlanResult, evaluation: Evaluation): string {
  const diagnostics = [
    ...evaluation.shapeErrors.map(
      (error) =>
        `- shape op #${error.index} (${error.op}): ${error.message}`,
    ),
    ...evaluation.resolveErrors.map(
      (error) =>
        `- resolve op #${error.index} (${error.op}): ${error.message}`,
    ),
    ...evaluation.conflicts.map((conflict, index) => {
      const operation = conflict.opIndex === undefined
        ? ''
        : ` (op #${conflict.opIndex})`;
      return `- semantic #${index}${operation} (${conflict.kind}): ${conflict.message}`;
    }),
  ];

  return [
    'Your previous output was:',
    result.raw,
    '',
    'Problems:',
    ...diagnostics,
    '',
    'Return a corrected { "ops": [...] } that fixes every problem. Output only JSON.',
  ].join('\n');
}

function sumUsage(
  first: PlanResult['usage'],
  second: PlanResult['usage'],
): PlanResult['usage'] {
  if (!first && !second) return undefined;

  const inputTokens = [first?.inputTokens, second?.inputTokens].filter(
    (value): value is number => typeof value === 'number',
  );
  const outputTokens = [first?.outputTokens, second?.outputTokens].filter(
    (value): value is number => typeof value === 'number',
  );

  return {
    ...(inputTokens.length > 0
      ? { inputTokens: inputTokens.reduce((sum, value) => sum + value, 0) }
      : {}),
    ...(outputTokens.length > 0
      ? { outputTokens: outputTokens.reduce((sum, value) => sum + value, 0) }
      : {}),
  };
}

function traceFrom(
  result: PlanResult,
  evaluation: Evaluation,
  details: {
    usage: PlanResult['usage'];
    latencyMs: number;
    repaired: boolean;
    fewShotCount: number;
  },
): TurnTrace {
  return {
    request: result.request,
    system: result.request.system,
    raw: result.raw,
    rawOps: result.ops,
    resolved: evaluation.resolved,
    shapeErrors: evaluation.shapeErrors,
    resolveErrors: evaluation.resolveErrors,
    conflicts: evaluation.conflicts,
    usage: details.usage,
    latencyMs: details.latencyMs,
    repaired: details.repaired,
    fewShotCount: details.fewShotCount,
  };
}

export async function planTurn(
  provider: Provider,
  request: PlanRequest,
  options: PlanOpts,
  nextId: () => string,
): Promise<TurnTrace> {
  const first = await provider.plan(request, options);
  const firstEvaluation = evaluate(request.state, first, nextId);
  const fewShotCount = request.fewShot?.length ?? 0;

  if (!needsRepair(firstEvaluation)) {
    return traceFrom(first, firstEvaluation, {
      usage: first.usage,
      latencyMs: first.latencyMs,
      repaired: false,
      fewShotCount,
    });
  }

  const retryRequest: PlanRequest = {
    ...request,
    messages: [
      ...request.messages,
      { role: 'assistant', content: first.raw },
      { role: 'user', content: repairMessage(first, firstEvaluation) },
    ],
  };
  const second = await provider.plan(retryRequest, options);
  const secondEvaluation = evaluate(request.state, second, nextId);

  return traceFrom(second, secondEvaluation, {
    usage: sumUsage(first.usage, second.usage),
    latencyMs: first.latencyMs + second.latencyMs,
    repaired: true,
    fewShotCount,
  });
}
