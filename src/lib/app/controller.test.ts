import { describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import type { EvalCase, StoredTrace } from '../evals/types';
import type { PlanOpts, PlanRequest, PlanResult, Provider } from '../llm/types';
import type { RawOp } from '../sandbox/resolve';
import type { SandboxState } from '../sandbox/types';
import { demoSeed } from '../seed/demoSeed';
import { recordedDemo } from '../seed/recordedDemo';
import {
  createController,
  type ControllerDeps,
  type RuntimeConfig,
} from './controller';

const FIXED_NOW = Date.parse('2026-07-18T08:00:00.000Z');

function seed(): SandboxState {
  return {
    events: [
      {
        id: 'review',
        kind: 'event',
        title: 'weekly review',
        start: '2026-07-18T09:00:00',
        end: '2026-07-18T09:30:00',
      },
    ],
  };
}

function block(label: string, hour = 10): RawOp {
  const start = String(hour).padStart(2, '0');
  const end = String(hour + 1).padStart(2, '0');
  return {
    op: 'block_time',
    label,
    start: `2026-07-18T${start}:00:00`,
    end: `2026-07-18T${end}:00:00`,
  };
}

type PlanBehavior = (
  request: PlanRequest,
  options: PlanOpts,
  callIndex: number,
) => RawOp[] | Promise<RawOp[]>;

function provider(
  id: Provider['id'] = 'openai',
  behavior: PlanBehavior = () => [block('focus')],
): Provider & { plan: ReturnType<typeof vi.fn> } {
  let callIndex = 0;
  const plan = vi.fn(async (request: PlanRequest, options: PlanOpts): Promise<PlanResult> => {
    const ops = await behavior(request, options, callIndex++);
    return {
      ops,
      shapeErrors: [],
      raw: JSON.stringify({ ops }),
      request: {
        system: `system for ${id}`,
        body: { model: options.model, messages: request.messages, fewShot: request.fewShot },
      },
      usage: { inputTokens: 20, outputTokens: 8 },
      latencyMs: 12,
    };
  });

  return {
    id,
    label: id,
    fallbackModels: [`${id}-default`],
    async discoverModels() {
      return [{ providerId: id, id: `${id}-default`, displayName: `${id}-default` }];
    },
    generationConfigEvidence() {
      return {
        endpoint: 'test',
        apiRevision: 'test',
        behaviorHeaders: {},
        responseFormat: 'test',
        maxOutputTokens: 'provider-default/unknown',
        temperature: 'provider-default/unknown',
        topP: 'provider-default/unknown',
        reasoning: 'provider-default/unknown',
        seed: 'unsupported',
      };
    },
    plan,
  };
}

function capturedCase(id: string, transcript = `captured ${id}`): EvalCase {
  return {
    id,
    transcript,
    seed: seed(),
    expected: [block(`expected ${id}`, 17)],
    createdAt: '2026-07-18T07:00:00.000Z',
  };
}

function harness(overrides: Partial<ControllerDeps> = {}) {
  const activeProvider = provider();
  const runtime: RuntimeConfig = {
    provider: activeProvider,
    apiKey: 'session-key',
    model: 'openai-default',
    confirmBeforeApply: true,
    ttsEnabled: false,
  };
  const saveTrace = vi.fn(async (_trace: StoredTrace) => undefined);
  const speak = vi.fn();
  let id = 0;
  const deps: ControllerDeps = {
    seed: seed(),
    getRuntime: () => runtime,
    getCapturedCases: () => [],
    saveTrace,
    speak,
    now: () => FIXED_NOW,
    nextId: () => `controller-id-${++id}`,
    ...overrides,
  };

  return { controller: createController(deps), deps, runtime, activeProvider, saveTrace, speak };
}

describe('createController confirmation and history', () => {
  it('stages confirm-on operations without mutation, applies, and cancels cleanly', async () => {
    const { controller } = harness();
    const original = controller.sandbox.snapshot();

    await controller.submit('Block focus time');
    expect(controller.sandbox.snapshot()).toEqual(original);
    expect(get(controller).pendingOps).toHaveLength(1);
    expect(get(controller).pendingConflicts).toEqual([]);

    controller.cancelPending();
    expect(get(controller).pendingOps).toEqual([]);
    expect(controller.sandbox.snapshot()).toEqual(original);

    await controller.submit('Try the focus block again');
    controller.applyPending();
    expect(get(controller).pendingOps).toEqual([]);
    expect(controller.sandbox.snapshot().events.some((event) => event.title === 'focus')).toBe(true);
  });

  it('commits immediately when confirmation is off and preserves undo/redo history', async () => {
    const { controller, runtime } = harness();
    runtime.confirmBeforeApply = false;

    await controller.submit('Block focus time');
    expect(get(controller).pendingOps).toEqual([]);
    expect(controller.sandbox.snapshot().events.some((event) => event.title === 'focus')).toBe(true);

    controller.undo();
    expect(controller.sandbox.snapshot()).toEqual(seed());
    controller.redo();
    expect(controller.sandbox.snapshot().events.some((event) => event.title === 'focus')).toBe(true);
  });

  it('undoes calendar entries without rewinding messages or trace and capture provenance', async () => {
    const { controller, runtime } = harness();
    runtime.confirmBeforeApply = false;

    await controller.submit('Block focus time');
    const committedState = controller.sandbox.snapshot();
    const committedView = get(controller);
    const messages = committedView.messages.map((message) => ({ ...message }));
    const trace = committedView.lastTrace;
    const assistantIndex = committedView.messages.findIndex(
      (message) => message.role === 'assistant',
    );
    const capture = controller.captureForMessage(assistantIndex);

    expect(assistantIndex).toBeGreaterThan(-1);
    expect(trace).not.toBeNull();
    expect(capture).not.toBeNull();

    controller.undo();
    expect(controller.sandbox.snapshot()).toEqual(seed());
    expect(get(controller).messages).toEqual(messages);
    expect(get(controller).lastTrace).toEqual(trace);
    expect(controller.captureForMessage(assistantIndex)).toEqual(capture);

    controller.redo();
    expect(controller.sandbox.snapshot()).toEqual(committedState);
    expect(get(controller).messages).toEqual(messages);
    expect(get(controller).lastTrace).toEqual(trace);
    expect(controller.captureForMessage(assistantIndex)).toEqual(capture);
  });

  it('does not auto-apply a valid subset when repaired output retains resolve errors', async () => {
    const mixed: RawOp[] = [
      block('must not apply', 10),
      { op: 'delete_event', target: 'missing event' },
    ];
    const sourceProvider = provider('openai', () => mixed);
    const { controller } = harness({
      getRuntime: () => ({
        provider: sourceProvider,
        apiKey: 'key',
        model: 'model',
        confirmBeforeApply: false,
        ttsEnabled: false,
      }),
    });
    const original = controller.sandbox.snapshot();

    const trace = await controller.submit('Apply the mixed repaired plan');

    expect(sourceProvider.plan).toHaveBeenCalledTimes(2);
    expect(trace.resolved).toHaveLength(1);
    expect(trace.resolveErrors).toHaveLength(1);
    expect(controller.sandbox.snapshot()).toEqual(original);
    expect(get(controller).pendingOps).toEqual([]);
    expect(get(controller).pendingConflicts).toEqual([]);
    expect(get(controller).error).toMatch(/invalid after one repair/i);
  });
});

describe('createController transition serialization', () => {
  it('rejects live and recorded submissions while a preview is pending', async () => {
    const { controller, activeProvider } = harness();
    const step = recordedDemo()[0];

    await controller.submit('Create a pending preview');
    const pendingView = get(controller);

    await expect(controller.submit('Overwrite the preview')).rejects.toThrow(/pending/i);
    expect(() => controller.stageRecorded(step)).toThrow(/pending/i);
    expect(() => controller.undo()).toThrow(/pending/i);
    expect(() => controller.redo()).toThrow(/pending/i);
    expect(activeProvider.plan).toHaveBeenCalledTimes(1);
    expect(get(controller)).toEqual(pendingView);
  });

  it('rejects transitions during a live turn without clearing its busy state', async () => {
    let resolvePlan: ((ops: RawOp[]) => void) | undefined;
    const sourceProvider = provider('openai', (_request, _options, callIndex) => {
      if (callIndex > 0) return [block('concurrent result', 12)];
      return new Promise<RawOp[]>((resolve) => {
        resolvePlan = resolve;
      });
    });
    const { controller } = harness({
      getRuntime: () => ({
        provider: sourceProvider,
        apiKey: 'key',
        model: 'model',
        confirmBeforeApply: true,
        ttsEnabled: false,
      }),
    });
    const original = controller.sandbox.snapshot();
    const liveTurn = controller.submit('Start the live turn');

    expect(get(controller).busy).toBe(true);
    await expect(controller.submit('Concurrent live turn')).rejects.toThrow(/busy/i);
    expect(() => controller.stageRecorded(recordedDemo()[0])).toThrow(/busy/i);
    expect(() => controller.applyPending()).toThrow(/busy/i);
    expect(() => controller.cancelPending()).toThrow(/busy/i);
    expect(() => controller.undo()).toThrow(/busy/i);
    expect(() => controller.redo()).toThrow(/busy/i);
    expect(get(controller)).toMatchObject({
      messages: [],
      pendingOps: [],
      pendingConflicts: [],
      busy: true,
    });
    expect(controller.sandbox.snapshot()).toEqual(original);
    expect(sourceProvider.plan).toHaveBeenCalledTimes(1);

    resolvePlan?.([block('live result', 10)]);
    await liveTurn;
    expect(get(controller).busy).toBe(false);
    expect(get(controller).pendingOps).toHaveLength(1);
  });
});

describe('createController runtime and example routing', () => {
  it('rejects a blank live API key before calling the selected provider', async () => {
    const sourceProvider = provider('anthropic');
    const { controller } = harness({
      getRuntime: () => ({
        provider: sourceProvider,
        apiKey: '   ',
        model: 'claude-model',
        confirmBeforeApply: true,
        ttsEnabled: false,
      }),
    });
    const originalView = get(controller);
    const originalState = controller.sandbox.snapshot();

    await expect(controller.submit('Plan my afternoon')).rejects.toThrow(
      /api key.*settings/i,
    );

    expect(sourceProvider.plan).not.toHaveBeenCalled();
    expect(get(controller)).toEqual(originalView);
    expect(controller.sandbox.snapshot()).toEqual(originalState);
  });

  it('reads changed provider/key/model preferences on the next turn without resetting state or chat', async () => {
    const firstProvider = provider('openai', () => [block('first block', 10)]);
    const secondProvider = provider('anthropic', () => [block('second block', 12)]);
    const runtime: RuntimeConfig = {
      provider: firstProvider,
      apiKey: 'first-key',
      model: 'first-model',
      confirmBeforeApply: false,
      ttsEnabled: false,
    };
    const getRuntime = vi.fn(() => runtime);
    const { controller, speak } = harness({ getRuntime });

    await controller.submit('First request');
    const messagesAfterFirst = get(controller).messages.map((message) => ({ ...message }));
    runtime.provider = secondProvider;
    runtime.apiKey = 'second-key';
    runtime.model = 'second-model';
    runtime.ttsEnabled = true;
    await controller.submit('Second request');

    expect(firstProvider.plan).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ apiKey: 'first-key', model: 'first-model' }),
    );
    expect(secondProvider.plan).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ apiKey: 'second-key', model: 'second-model' }),
    );
    expect(controller.sandbox.snapshot().events.map((event) => event.title)).toEqual(
      expect.arrayContaining(['weekly review', 'first block', 'second block']),
    );
    expect(get(controller).messages.slice(0, messagesAfterFirst.length)).toEqual(messagesAfterFirst);
    expect(getRuntime).toHaveBeenCalledTimes(2);
    const assistantMessages = get(controller).messages.filter(
      (message) => message.role === 'assistant',
    );
    expect(speak).toHaveBeenNthCalledWith(
      1,
      assistantMessages[0].content,
      { enabled: false },
    );
    expect(speak).toHaveBeenNthCalledWith(
      2,
      assistantMessages[1].content,
      { enabled: true },
    );
  });

  it('injects only current captured cases and records the actual count', async () => {
    const cases = [capturedCase('one'), capturedCase('two')];
    cases[0].expected = [
      {
        op: 'add_note',
        text: 'nested example',
        anchor: { relation: 'at', time: '2026-07-18T17:00:00' },
      },
    ];
    const getCapturedCases = vi.fn(() => cases);
    const { controller, activeProvider, saveTrace } = harness({ getCapturedCases });

    const trace = await controller.submit('Use my learned preferences');
    const request = activeProvider.plan.mock.calls[0][0] as PlanRequest;

    expect(request.fewShot).toEqual(
      cases.map(({ transcript, expected }) => ({ transcript, expected })),
    );
    expect(request.fewShot).not.toContainEqual(
      expect.objectContaining({ transcript: expect.stringMatching(/golden/i) }),
    );
    expect(trace.fewShotCount).toBe(2);
    expect(get(controller).lastTrace?.fewShotCount).toBe(2);
    expect(saveTrace).toHaveBeenCalledWith(expect.objectContaining({ fewShotCount: 2 }));

    const requestCopy = request.fewShot![0];
    requestCopy.transcript = 'mutated request example';
    const requestAnchor = requestCopy.expected[0].op === 'add_note'
      ? requestCopy.expected[0].anchor
      : undefined;
    if (requestAnchor) requestAnchor.time = '2026-07-18T18:00:00';
    expect(cases[0].transcript).toBe('captured one');
    expect(cases[0].expected).toEqual([
      {
        op: 'add_note',
        text: 'nested example',
        anchor: { relation: 'at', time: '2026-07-18T17:00:00' },
      },
    ]);
  });
});

describe('createController trace provenance and failures', () => {
  it('captures the exact pre-turn seed, request messages, transcript, and produced RawOps', async () => {
    const rawOps: RawOp[] = [
      {
        op: 'move_event',
        target: 'weekly review',
        start: '2026-07-18T15:00:00',
        end: '2026-07-18T15:30:00',
      },
    ];
    const sourceProvider = provider('openai', () => rawOps);
    const { controller, saveTrace } = harness({
      getRuntime: () => ({
        provider: sourceProvider,
        apiKey: 'key',
        model: 'model',
        confirmBeforeApply: true,
        ttsEnabled: false,
      }),
    });
    const preTurnSeed = controller.sandbox.snapshot();

    await controller.submit('This is the offending instruction');
    const view = get(controller);
    let assistantIndex = -1;
    view.messages.forEach((message, index) => {
      if (message.role === 'assistant') assistantIndex = index;
    });
    const capture = controller.captureForMessage(assistantIndex);
    const providerRequest = sourceProvider.plan.mock.calls[0][0] as PlanRequest;
    const requestMessagesSnapshot = providerRequest.messages.map((message) => ({ ...message }));
    const rawOpsSnapshot = rawOps.map((operation) => ({ ...operation })) as RawOp[];
    const stored = saveTrace.mock.calls[0][0];

    expect(assistantIndex).toBeGreaterThan(-1);
    expect(capture).toEqual({
      transcript: 'This is the offending instruction',
      messages: requestMessagesSnapshot,
      seed: preTurnSeed,
      produced: rawOpsSnapshot,
    });
    expect(capture?.messages?.at(-1)).toEqual({
      role: 'user',
      content: 'This is the offending instruction',
    });
    expect(capture?.seed.events.length).toBeGreaterThan(0);
    expect(controller.captureForMessage(0)).toBeNull();
    expect(stored).toMatchObject({
      id: 'controller-id-1',
      providerId: 'openai',
      model: 'model',
      createdAt: '2026-07-18T08:00:00.000Z',
      request: {
        system: 'system for openai',
        body: { model: 'model', messages: requestMessagesSnapshot },
      },
      system: 'system for openai',
      raw: JSON.stringify({ ops: rawOps }),
      rawOps: rawOpsSnapshot,
      fewShotCount: 0,
    });
    expect(get(controller).lastTrace).toEqual(stored);

    capture!.messages![0].content = 'mutated capture messages';
    capture!.seed.events[0].title = 'mutated capture seed';
    capture!.produced[0] = block('mutated capture output', 18);
    expect(controller.captureForMessage(assistantIndex)).toEqual({
      transcript: 'This is the offending instruction',
      messages: requestMessagesSnapshot,
      seed: preTurnSeed,
      produced: rawOpsSnapshot,
    });
  });

  it('clears busy, surfaces an error, and preserves prior state/chat when planning fails', async () => {
    let rejectRepair: ((reason: Error) => void) | undefined;
    const sourceProvider = provider('openai', (_request, _options, callIndex) => {
      if (callIndex === 0) return [block('successful block', 10)];
      if (callIndex === 1) {
        return [{ op: 'delete_event', target: 'missing repair target' }];
      }
      return new Promise<RawOp[]>((_resolve, reject) => {
        rejectRepair = reject;
      });
    });
    const runtimeConfig: RuntimeConfig = {
      provider: sourceProvider,
      apiKey: 'key',
      model: 'model',
      confirmBeforeApply: false,
      ttsEnabled: false,
    };
    const { controller } = harness({
      getRuntime: () => runtimeConfig,
    });
    await controller.submit('Successful turn');
    const priorState = controller.sandbox.snapshot();
    const priorMessages = get(controller).messages.map((message) => ({ ...message }));

    const failing = controller.submit('Failing turn');
    expect(get(controller).busy).toBe(true);
    await vi.waitFor(() => expect(sourceProvider.plan).toHaveBeenCalledTimes(3));
    rejectRepair?.(new Error('repair provider unavailable'));
    await expect(failing).rejects.toThrow('provider unavailable');

    expect(get(controller).busy).toBe(false);
    expect(get(controller).error).toMatch(/provider unavailable/i);
    expect(controller.sandbox.snapshot()).toEqual(priorState);
    expect(get(controller).messages.slice(0, priorMessages.length)).toEqual(priorMessages);
    const repairRequest = sourceProvider.plan.mock.calls[2][0] as PlanRequest;
    expect(repairRequest.messages.at(-1)?.content).toMatch(/fixes every problem/i);
  });
});

describe('createController recorded path', () => {
  it('stages recorded messages and operations through confirmation without a provider call', () => {
    const { controller, activeProvider, runtime } = harness({ seed: demoSeed() });
    runtime.apiKey = '   ';
    const step = recordedDemo()[0];
    const original = controller.sandbox.snapshot();

    controller.stageRecorded(step);

    expect(activeProvider.plan).not.toHaveBeenCalled();
    expect(get(controller).messages).toEqual(step.messages);
    expect(get(controller).pendingOps).toEqual(step.ops);
    expect(get(controller).pendingConflicts).toEqual([]);
    expect(controller.sandbox.snapshot()).toEqual(original);

    controller.applyPending();
    expect(controller.sandbox.snapshot()).not.toEqual(original);
  });
});
