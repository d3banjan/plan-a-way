import { writable, type Readable } from 'svelte/store';
import type { EvalCapture, EvalCase, StoredTrace } from '../evals/types';
import { planTurn, type TurnTrace } from '../llm/planTurn';
import type { ChatMessage, Provider } from '../llm/types';
import { createSandbox, type Sandbox } from '../sandbox/store';
import type { RawOp } from '../sandbox/resolve';
import type { ResolvedOp, SandboxState } from '../sandbox/types';
import { validateResolved, type Conflict } from '../sandbox/validate';
import type { DemoStep } from '../seed/recordedDemo';

export interface RuntimeConfig {
  provider: Provider;
  apiKey: string;
  model: string;
  confirmBeforeApply: boolean;
  ttsEnabled: boolean;
}

export interface ControllerDeps {
  seed: SandboxState;
  getRuntime(): RuntimeConfig;
  getCapturedCases(): EvalCase[];
  saveTrace(trace: StoredTrace): Promise<void>;
  speak(text: string, options: { enabled: boolean }): void;
  now?: () => number;
  nextId?: () => string;
}

export interface ControllerView {
  messages: ChatMessage[];
  pendingOps: ResolvedOp[];
  pendingConflicts: Conflict[];
  lastTrace: StoredTrace | null;
  busy: boolean;
  error?: string;
}

export interface PlannerController extends Readable<ControllerView> {
  sandbox: Sandbox;
  submit(text: string): Promise<TurnTrace>;
  applyPending(): void;
  cancelPending(): void;
  undo(): void;
  redo(): void;
  captureForMessage(index: number): EvalCapture | null;
  stageRecorded(step: DemoStep): void;
}

function cloneState(state: SandboxState): SandboxState {
  return { events: state.events.map((event) => ({ ...event })) };
}

function cloneMessages(messages: ChatMessage[]): ChatMessage[] {
  return messages.map((message) => ({ ...message }));
}

function cloneRawOp(operation: RawOp): RawOp {
  if (operation.op === 'move_event' && operation.anchor) {
    return { ...operation, anchor: { ...operation.anchor } };
  }
  if (operation.op === 'add_note') {
    return { ...operation, anchor: { ...operation.anchor } };
  }
  return { ...operation };
}

function cloneResolvedOps(operations: ResolvedOp[]): ResolvedOp[] {
  return operations.map((operation) => ({ ...operation }));
}

function cloneConflicts(conflicts: Conflict[]): Conflict[] {
  return conflicts.map((conflict) => ({
    ...conflict,
    ...(conflict.eventIds ? { eventIds: [...conflict.eventIds] } : {}),
  }));
}

function cloneUnknown(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(cloneUnknown);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, item]) => [
      key,
      cloneUnknown(item),
    ]),
  );
}

function cloneTrace(trace: StoredTrace): StoredTrace {
  return {
    ...trace,
    request: {
      system: trace.request.system,
      body: cloneUnknown(trace.request.body),
    },
    rawOps: trace.rawOps.map(cloneRawOp),
    resolved: cloneResolvedOps(trace.resolved),
    shapeErrors: trace.shapeErrors.map((error) => ({ ...error })),
    resolveErrors: trace.resolveErrors.map((error) => ({ ...error })),
    conflicts: cloneConflicts(trace.conflicts),
    ...(trace.usage ? { usage: { ...trace.usage } } : {}),
  };
}

function cloneCapture(capture: EvalCapture): EvalCapture {
  return {
    transcript: capture.transcript,
    ...(capture.messages ? { messages: cloneMessages(capture.messages) } : {}),
    seed: cloneState(capture.seed),
    produced: capture.produced.map(cloneRawOp),
  };
}

function cloneView(view: ControllerView): ControllerView {
  return {
    messages: cloneMessages(view.messages),
    pendingOps: cloneResolvedOps(view.pendingOps),
    pendingConflicts: cloneConflicts(view.pendingConflicts),
    lastTrace: view.lastTrace ? cloneTrace(view.lastTrace) : null,
    busy: view.busy,
    ...(view.error ? { error: view.error } : {}),
  };
}

function localIso(epochMs: number): string {
  const date = new Date(epochMs);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return [
    date.getFullYear(),
    '-',
    pad(date.getMonth() + 1),
    '-',
    pad(date.getDate()),
    'T',
    pad(date.getHours()),
    ':',
    pad(date.getMinutes()),
    ':',
    pad(date.getSeconds()),
  ].join('');
}

export function createController(deps: ControllerDeps): PlannerController {
  const sandbox = createSandbox(cloneState(deps.seed));
  const now = deps.now ?? (() => Date.now());
  let generated = 0;
  const nextId = deps.nextId ?? (() => `planner-${now()}-${++generated}`);
  let current: ControllerView = {
    messages: [],
    pendingOps: [],
    pendingConflicts: [],
    lastTrace: null,
    busy: false,
  };
  const store = writable<ControllerView>(cloneView(current));
  const captures = new Map<number, EvalCapture>();

  const publish = (next: ControllerView): void => {
    current = cloneView(next);
    store.set(cloneView(current));
  };

  const assertCanStart = (action: string): void => {
    if (current.busy) {
      throw new Error(`Cannot ${action} while the controller is busy.`);
    }
    if (current.pendingOps.length > 0 || current.pendingConflicts.length > 0) {
      throw new Error(
        `Cannot ${action} while a preview is pending; apply or cancel it first.`,
      );
    }
  };

  const assertNotBusy = (action: string): void => {
    if (current.busy) {
      throw new Error(`Cannot ${action} while the controller is busy.`);
    }
  };

  const setPending = (
    operations: ResolvedOp[],
    conflicts: Conflict[],
    confirmBeforeApply: boolean,
  ): void => {
    const hasDiagnostics = conflicts.length > 0;
    if (!confirmBeforeApply && !hasDiagnostics) {
      sandbox.commit(operations);
      current.pendingOps = [];
      current.pendingConflicts = [];
      return;
    }
    current.pendingOps = cloneResolvedOps(operations);
    current.pendingConflicts = cloneConflicts(conflicts);
  };

  return {
    subscribe(run, invalidate) {
      return store.subscribe((view) => run(cloneView(view)), invalidate);
    },
    sandbox,
    async submit(input) {
      const text = input.trim();
      if (!text) throw new Error('planning request must not be empty');
      assertCanStart('submit a planning request');

      const runtime = deps.getRuntime();
      if (!runtime.apiKey.trim()) {
        throw new Error(
          `Add an API key for ${runtime.provider.label} in Settings before sending a live planning request.`,
        );
      }
      const turnNow = now();
      const preTurnSeed = sandbox.snapshot();
      const priorMessages = cloneMessages(current.messages);
      const requestMessages: ChatMessage[] = [
        ...cloneMessages(priorMessages),
        { role: 'user', content: text },
      ];
      const requestMessagesSnapshot = cloneMessages(requestMessages);
      const fewShot = deps.getCapturedCases().map((testCase) => ({
        transcript: testCase.transcript,
        expected: testCase.expected.map(cloneRawOp),
      }));

      publish({ ...current, busy: true, error: undefined });

      try {
        const trace = await planTurn(
          runtime.provider,
          {
            messages: cloneMessages(requestMessages),
            state: cloneState(preTurnSeed),
            ...(fewShot.length > 0 ? { fewShot } : {}),
            now: localIso(turnNow),
          },
          {
            apiKey: runtime.apiKey,
            model: runtime.model,
          },
          nextId,
        );
        const stored: StoredTrace = {
          ...trace,
          id: nextId(),
          providerId: runtime.provider.id,
          model: runtime.model,
          createdAt: new Date(turnNow).toISOString(),
        };
        const storedSnapshot = cloneTrace(stored);
        await deps.saveTrace(cloneTrace(storedSnapshot));

        const assistant: ChatMessage = {
          role: 'assistant',
          content: trace.raw || `Prepared ${trace.resolved.length} calendar changes.`,
        };
        const messages = [...requestMessagesSnapshot, assistant];
        const assistantIndex = messages.length - 1;
        captures.set(assistantIndex, {
          transcript: text,
          messages: requestMessagesSnapshot,
          seed: cloneState(preTurnSeed),
          produced: trace.rawOps.map(cloneRawOp),
        });

        current = {
          ...current,
          messages,
          lastTrace: storedSnapshot,
          busy: false,
          error: undefined,
        };
        const hasOperationErrors =
          trace.shapeErrors.length > 0 || trace.resolveErrors.length > 0;
        if (hasOperationErrors) {
          current.pendingOps = [];
          current.pendingConflicts = [];
          current.error = 'The plan remained invalid after one repair attempt.';
        } else {
          setPending(
            trace.resolved,
            trace.conflicts,
            runtime.confirmBeforeApply,
          );
        }
        try {
          deps.speak(assistant.content, { enabled: runtime.ttsEnabled });
        } catch (error) {
          current.error = `Voice output failed: ${error instanceof Error ? error.message : String(error)}`;
        }
        publish(current);
        return trace;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        publish({
          ...current,
          messages: priorMessages,
          busy: false,
          error: message,
        });
        throw error;
      }
    },
    applyPending() {
      assertNotBusy('apply a preview');
      sandbox.commit(current.pendingOps);
      publish({ ...current, pendingOps: [], pendingConflicts: [] });
    },
    cancelPending() {
      assertNotBusy('cancel a preview');
      publish({ ...current, pendingOps: [], pendingConflicts: [] });
    },
    undo() {
      assertCanStart('undo calendar history');
      sandbox.undo();
    },
    redo() {
      assertCanStart('redo calendar history');
      sandbox.redo();
    },
    captureForMessage(index) {
      const result = captures.get(index);
      return result ? cloneCapture(result) : null;
    },
    stageRecorded(step) {
      assertCanStart('stage a recorded step');
      const runtime = deps.getRuntime();
      const operations = cloneResolvedOps(step.ops);
      const conflicts = validateResolved(sandbox.snapshot(), operations);
      current = {
        ...current,
        messages: [...current.messages, ...cloneMessages(step.messages)],
        busy: false,
        error: undefined,
      };
      setPending(operations, conflicts, runtime.confirmBeforeApply);
      publish(current);
    },
  };
}
