// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {
  fireEvent,
  render,
  waitFor,
  within,
} from '@testing-library/svelte';
import { writable } from 'svelte/store';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  EvalCapture,
  EvalCase,
  EvalExecutionSnapshot,
  RunResult,
  RunSetOptions,
  StoredTrace,
} from './lib/evals/types';
import type { BuildInfo } from './lib/buildInfo';
import {
  createEvalExecutionSnapshot as createExecutionSnapshot,
} from './lib/evals/provenance';
import { exportCasesJson, importCasesJson } from './lib/evals/io';
import {
  createController,
  type ControllerDeps,
  type PlannerController,
  type ControllerView,
} from './lib/app/controller';
import {
  createModelCatalogController as createCatalogController,
  type ModelCatalogController,
} from './lib/app/modelCatalogController';
import { fallbackCatalog } from './lib/llm/models/policy';
import type {
  ModelCatalogState,
  ProviderId,
} from './lib/llm/models/types';
import { PROVIDERS } from './lib/llm/providers';
import type { Provider } from './lib/llm/types';
import { createSandbox } from './lib/sandbox/store';
import { demoSeed } from './lib/seed/demoSeed';
import { DEMO_CHIPS } from './lib/seed/recordedDemo';
import type { Prefs } from './lib/storage/prefs';
import App from './App.svelte';
import appSource from './App.svelte?raw';

const FIXED_NOW = Date.parse('2026-07-18T08:00:00.000Z');
const TEST_BUILD_INFO: Readonly<BuildInfo> = Object.freeze({
  appBuildId: 'test-fixture:app-tree-hash',
  promptHash: 'app-prompt-hash',
  operationSchemaHash: 'app-schema-hash',
  modelPolicyHash: 'app-policy-hash',
  sourceSnapshotId: 'source-app-tree-hash',
});

function capture(): EvalCapture {
  return {
    transcript: 'Move the weekly review',
    messages: [{ role: 'user', content: 'Move the weekly review' }],
    seed: demoSeed(),
    produced: [
      {
        op: 'move_event',
        target: 'weekly review',
        start: '2026-07-19T10:00:00',
        end: '2026-07-19T10:30:00',
      },
    ],
  };
}

function savedCase(id = 'case-1'): EvalCase {
  const source = capture();
  return {
    id,
    transcript: source.transcript,
    messages: source.messages,
    seed: source.seed,
    expected: source.produced,
    createdAt: '2026-07-18T08:00:00.000Z',
  };
}

function evalExecution(): EvalExecutionSnapshot {
  return {
    evalContractVersion: 'eval-contract-2026-07-18.1',
    runStartedAt: '2026-07-18T08:00:00.000Z',
    providerId: 'openai',
    modelId: 'gpt-5.6-luna',
    providerRevision: 'test-revision',
    catalog: {
      source: 'fallback',
      stale: true,
      accountVerified: false,
    },
    policy: {
      version: 'model-policy-2026-07-18.1',
      asOf: '2026-07-18',
      hash: 'app-policy-hash',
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
      endpoint: 'test', apiRevision: 'test', behaviorHeaders: {},
      responseFormat: 'test', maxOutputTokens: 'provider-default/unknown',
      temperature: 'provider-default/unknown', topP: 'provider-default/unknown',
      reasoning: 'provider-default/unknown', seed: 'unsupported',
    },
    promptHash: 'app-prompt-hash',
    operationSchemaHash: 'app-schema-hash',
    appBuildId: 'test-fixture:app-tree-hash',
    sourceSnapshotId: 'source-app-tree-hash',
    nondeterminismCaveat: 'This is one stochastic model pass; results may vary.',
  };
}

function evalResult(caseId = 'prior-result'): RunResult {
  return {
    suite: 'golden',
    caseId,
    providerId: 'openai',
    model: 'gpt-5.6-luna',
    execution: evalExecution(),
    passed: true,
    rawOps: [],
    resolved: [],
    expectedResolved: [],
    latencyMs: 12,
    telemetryStatus: 'unavailable',
    fewShotCount: 0,
  };
}

function evalProvider(label = 'Test Provider'): Provider {
  return {
    id: 'openai',
    label,
    fallbackModels: ['gpt-5.6-luna'],
    async discoverModels() {
      return [{ providerId: 'openai', id: 'gpt-5.6-luna', displayName: 'gpt-5.6-luna' }];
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
    plan: vi.fn(async () => {
      throw new Error('App evaluation tests must use the injected runSet seam');
    }),
  };
}

function storedTrace(id = 'trace-new'): StoredTrace {
  return {
    id,
    providerId: 'openai',
    model: 'gpt-4o',
    createdAt: '2026-07-18T10:01:00.000Z',
    request: { system: 'system', body: { model: 'gpt-4o' } },
    system: 'system',
    raw: '{"ops":[]}',
    rawOps: [],
    resolved: [],
    shapeErrors: [],
    resolveErrors: [],
    conflicts: [],
    latencyMs: 8,
    repaired: false,
    fewShotCount: 0,
  };
}

function fakeController() {
  const state = writable<ControllerView>({
    messages: [
      { role: 'user', content: 'Move the weekly review' },
      { role: 'assistant', content: 'Prepared one calendar change.' },
    ],
    pendingOps: [],
    pendingConflicts: [],
    lastTrace: null,
    busy: false,
  });
  const controller: PlannerController = {
    subscribe: state.subscribe,
    sandbox: createSandbox(demoSeed()),
    submit: vi.fn(async () => ({
      request: { system: 'system', body: {} },
      system: 'system',
      raw: '{"ops":[]}',
      rawOps: [],
      resolved: [],
      shapeErrors: [],
      resolveErrors: [],
      conflicts: [],
      latencyMs: 1,
      repaired: false,
      fewShotCount: 0,
    })),
    applyPending: vi.fn(),
    cancelPending: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
    captureForMessage: vi.fn((index: number) => (index === 1 ? capture() : null)),
    stageRecorded: vi.fn(),
  };
  return { controller, state };
}

function fileWithText(name: string, text: string): File {
  const file = new File([text], name, { type: 'application/json' });
  Object.defineProperty(file, 'text', {
    configurable: true,
    value: vi.fn(async () => text),
  });
  return file;
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function readBlobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => resolve(String(reader.result)));
    reader.addEventListener('error', () => reject(reader.error));
    reader.readAsText(blob);
  });
}

function harness(options: {
  cases?: EvalCase[];
  prefs?: Partial<Prefs>;
  saveCasesImpl?: (imported: EvalCase[]) => Promise<void>;
} = {}) {
  const { controller, state } = fakeController();
  let cases = [...(options.cases ?? [])];
  const prefs: Prefs = {
    providerId: 'openai',
    model: 'gpt-5.6-luna',
    confirmBeforeApply: true,
    ttsEnabled: false,
    theme: 'system',
    ...options.prefs,
  };
  let recognitionHandlers: {
    onResult: (text: string) => void;
    onError?: (error: string) => void;
    onEnd?: () => void;
  } | undefined;
  const recognizer = { start: vi.fn(), stop: vi.fn() };
  const runSet = vi.fn(async (_options: RunSetOptions): Promise<RunResult[]> => []);
  const saveCase = vi.fn(async (testCase: EvalCase) => {
    cases = [...cases.filter((candidate) => candidate.id !== testCase.id), testCase];
  });
  const saveCases = vi.fn(options.saveCasesImpl ?? (async (imported: EvalCase[]) => {
    const importedIds = new Set(imported.map((testCase) => testCase.id));
    cases = [
      ...cases.filter((candidate) => !importedIds.has(candidate.id)),
      ...imported,
    ];
  }));
  const appProviders: Record<ProviderId, Provider> = {
    anthropic: PROVIDERS.anthropic,
    gemini: PROVIDERS.gemini,
    openai: {
      ...evalProvider(),
      fallbackModels: PROVIDERS.openai.fallbackModels,
    },
  };
  const getProvider = vi.fn((providerId: ProviderId) => appProviders[providerId]);
  const catalogStates: Record<ProviderId, ModelCatalogState> = {
    anthropic: fallbackCatalog(
      'anthropic',
      appProviders.anthropic.fallbackModels,
      prefs.providerId === 'anthropic' ? prefs.model : null,
    ),
    gemini: fallbackCatalog(
      'gemini',
      appProviders.gemini.fallbackModels,
      prefs.providerId === 'gemini' ? prefs.model : null,
    ),
    openai: fallbackCatalog(
      'openai',
      appProviders.openai.fallbackModels,
      prefs.providerId === 'openai' ? prefs.model : null,
    ),
  };
  let catalogFactoryDeps:
    | Parameters<typeof createCatalogController>[0]
    | undefined;
  const catalogController: ModelCatalogController = {
    state: vi.fn((providerId: ProviderId) => catalogStates[providerId]),
    load: vi.fn(async (providerId: ProviderId) => catalogStates[providerId]),
    reset: vi.fn((providerId: ProviderId) => {
      const next = fallbackCatalog(
        providerId,
        appProviders[providerId].fallbackModels,
        null,
      );
      catalogStates[providerId] = next;
      catalogFactoryDeps?.publish(providerId, next);
      return next;
    }),
    choose: vi.fn((providerId: ProviderId, modelId: string) => {
      const current = catalogStates[providerId];
      const model = current.models.find((candidate) => (
        candidate.id === modelId && candidate.selectable
      ));
      if (!model) throw new Error(`Model ${modelId} is not selectable`);
      const next = { ...current, selectedModel: model.id };
      catalogStates[providerId] = next;
      catalogFactoryDeps?.publish(providerId, next);
      return next;
    }),
    dispose: vi.fn(),
  };
  const createModelCatalogController = vi.fn((
    factoryDeps: Parameters<typeof createCatalogController>[0],
  ) => {
    catalogFactoryDeps = factoryDeps;
    return catalogController;
  });
  const assertBuildIdentityCurrent = vi.fn(async () => undefined);
  const createEvalExecutionSnapshot = vi.fn(createExecutionSnapshot);
  const dependencies = {
    createController: vi.fn((_controllerDeps: ControllerDeps) => controller),
    createModelCatalogController,
    buildInfo: TEST_BUILD_INFO,
    assertBuildIdentityCurrent,
    createEvalExecutionSnapshot,
    loadPrefs: vi.fn(() => ({ ...prefs })),
    savePrefs: vi.fn(),
    getProvider,
    getKey: vi.fn(() => 'session-key'),
    allCases: vi.fn(async () => cases.map((testCase) => ({ ...testCase }))),
    allTraces: vi.fn(async (): Promise<StoredTrace[]> => []),
    saveCase,
    saveCases,
    deleteCase: vi.fn(async (id: string) => {
      cases = cases.filter((testCase) => testCase.id !== id);
    }),
    saveTrace: vi.fn(async () => undefined),
    runSet,
    downloadIcs: vi.fn(),
    createRecognizer: vi.fn((handlers: typeof recognitionHandlers) => {
      recognitionHandlers = handlers;
      return recognizer;
    }),
    speak: vi.fn(),
    cancelSpeech: vi.fn(),
    applyTheme: vi.fn((theme: Prefs['theme']) => (theme === 'dark' ? 'dark' : 'light')),
    now: vi.fn(() => FIXED_NOW),
    nextId: vi.fn(() => 'app-id-1'),
    calendarId: 'test-calendar',
  };
  return {
    controller,
    state,
    dependencies,
    recognizer,
    runSet,
    saveCase,
    saveCases,
    catalogController,
    createModelCatalogController,
    assertBuildIdentityCurrent,
    createEvalExecutionSnapshot,
    publishCatalog(providerId: ProviderId, state: ModelCatalogState) {
      catalogStates[providerId] = state;
      catalogFactoryDeps?.publish(providerId, state);
    },
    catalogState(providerId: ProviderId) {
      return catalogStates[providerId];
    },
    getRecognitionHandlers: () => recognitionHandlers,
    getCases: () => cases,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
  document.body.innerHTML = '';
});

describe('App composition and stable ownership', () => {
  it('renders finalized primitives with calendar before chat in semantic DOM order', async () => {
    const { dependencies } = harness();
    const { getByRole } = render(App as never, { props: { dependencies } } as never);

    await waitFor(() => expect(getByRole('region', { name: 'Calendar workspace' })).toBeTruthy());
    const calendar = getByRole('region', { name: 'Calendar workspace' });
    const chat = getByRole('complementary', { name: 'Planning chat' });

    expect(
      calendar.compareDocumentPosition(chat) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(getByRole('textbox', { name: 'Planning request' })).toBeTruthy();
    expect(getByRole('contentinfo', { name: 'Keyboard shortcuts' })).toBeTruthy();
    expect(getByRole('button', { name: 'Calendar' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('navigates the controlled calendar without mutating sandbox or chat history', async () => {
    const { controller, dependencies, state } = harness();
    let controllerView!: ControllerView;
    const unsubscribe = state.subscribe((view) => {
      controllerView = view;
    });
    const sandboxBefore = controller.sandbox.snapshot();
    const chatBefore = structuredClone(controllerView.messages);
    const { getByRole } = render(
      App as never,
      { props: { dependencies } } as never,
    );

    const navigation = within(
      getByRole('group', { name: 'Calendar navigation' }),
    );
    expect(navigation.getByText('Sat, Jul 18, 2026')).toBeInTheDocument();

    await fireEvent.click(
      navigation.getByRole('button', { name: 'Next day' }),
    );
    expect(navigation.getByText('Sun, Jul 19, 2026')).toBeInTheDocument();

    await fireEvent.click(
      navigation.getByRole('button', { name: 'Previous day' }),
    );
    expect(navigation.getByText('Sat, Jul 18, 2026')).toBeInTheDocument();

    await fireEvent.click(
      navigation.getByRole('button', { name: 'Next day' }),
    );
    expect(navigation.getByText('Sun, Jul 19, 2026')).toBeInTheDocument();

    await fireEvent.click(getByRole('button', { name: 'Week' }));
    expect(
      navigation.getByText('Jul 13, 2026 – Jul 19, 2026'),
    ).toBeInTheDocument();

    await fireEvent.click(
      navigation.getByRole('button', { name: 'Next week' }),
    );
    expect(
      navigation.getByText('Jul 20, 2026 – Jul 26, 2026'),
    ).toBeInTheDocument();

    await fireEvent.click(
      navigation.getByRole('button', { name: 'Previous week' }),
    );
    expect(
      navigation.getByText('Jul 13, 2026 – Jul 19, 2026'),
    ).toBeInTheDocument();

    await fireEvent.click(
      navigation.getByRole('button', { name: 'Next week' }),
    );
    expect(
      navigation.getByText('Jul 20, 2026 – Jul 26, 2026'),
    ).toBeInTheDocument();

    await fireEvent.click(
      navigation.getByRole('button', { name: 'Today' }),
    );
    expect(
      navigation.getByText('Jul 13, 2026 – Jul 19, 2026'),
    ).toBeInTheDocument();
    expect(controller.sandbox.snapshot()).toEqual(sandboxBefore);
    expect(controllerView.messages).toEqual(chatBefore);
    expect(controller.undo).not.toHaveBeenCalled();
    expect(controller.redo).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('locks calendar navigation while planning is busy or previewing', async () => {
    const { dependencies, state } = harness();
    const { getByRole } = render(
      App as never,
      { props: { dependencies } } as never,
    );
    const navigation = within(
      getByRole('group', { name: 'Calendar navigation' }),
    );

    state.update((view) => ({ ...view, busy: true }));

    await waitFor(() => expect(
      navigation.getByRole('button', { name: 'Previous day' }),
    ).toBeDisabled());
    expect(navigation.getByRole('button', { name: 'Today' })).toBeDisabled();
    expect(
      navigation.getByRole('button', { name: 'Next day' }),
    ).toBeDisabled();

    state.update((view) => ({
      ...view,
      busy: false,
      pendingOps: [
        {
          op: 'block_time',
          id: 'pending-focus',
          title: 'Focus',
          start: '2026-07-18T14:00:00',
          end: '2026-07-18T15:00:00',
        },
      ],
    }));

    await waitFor(() => expect(
      navigation.getByRole('button', { name: 'Previous day' }),
    ).toBeDisabled());
    expect(navigation.getByRole('button', { name: 'Today' })).toBeDisabled();
    expect(
      navigation.getByRole('button', { name: 'Next day' }),
    ).toBeDisabled();
  });

  it('locks live and recorded entry points while a preview is pending', async () => {
    const { controller, dependencies, state } = harness();
    const { getByRole } = render(App as never, { props: { dependencies } } as never);

    state.update((view) => ({
      ...view,
      // Empty conversation so the demo entry points (now in the chat empty-state
      // coach) are present; a pending preview must still lock them.
      messages: [],
      pendingOps: [
        {
          op: 'block_time',
          id: 'pending-focus',
          title: 'focus',
          start: '2026-07-18T14:00:00',
          end: '2026-07-18T15:00:00',
        },
      ],
    }));

    await waitFor(() => expect(
      getByRole('textbox', { name: 'Planning request' }),
    ).toBeDisabled());
    expect(getByRole('button', { name: 'Play recorded demo' })).toBeDisabled();
    expect(getByRole('button', { name: DEMO_CHIPS[0].label })).toBeDisabled();
    await fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(controller.undo).not.toHaveBeenCalled();
  });

  it('keeps a pending confirmation mounted and blocks other surfaces', async () => {
    const { dependencies, state } = harness();
    const { getByRole } = render(App as never, { props: { dependencies } } as never);

    await fireEvent.click(getByRole('button', { name: 'Settings' }));
    state.update((view) => ({
      ...view,
      pendingOps: [
        {
          op: 'block_time',
          id: 'pending-focus',
          title: 'focus',
          start: '2026-07-18T14:00:00',
          end: '2026-07-18T15:00:00',
        },
      ],
    }));

    await waitFor(() => expect(
      getByRole('dialog', { name: 'Review 1 changes' }),
    ).toBeTruthy());
    expect(getByRole('button', { name: 'Calendar' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(getByRole('button', { name: 'Evals' })).toBeDisabled();
    expect(getByRole('button', { name: 'Settings' })).toBeDisabled();
    await fireEvent.keyDown(window, { key: 'e' });
    expect(getByRole('dialog', { name: 'Review 1 changes' })).toBeTruthy();
  });

  it('saves settings and theme changes without replacing or reseeding the controller', async () => {
    const { controller, dependencies } = harness();
    const before = controller.sandbox.snapshot();
    const { getByRole } = render(App as never, { props: { dependencies } } as never);

    await fireEvent.click(getByRole('button', { name: 'Settings' }));
    await fireEvent.change(getByRole('combobox', { name: 'Provider' }), {
      target: { value: 'anthropic' },
    });
    await fireEvent.click(getByRole('button', { name: 'Dark' }));

    expect(dependencies.savePrefs).toHaveBeenCalled();
    expect(dependencies.applyTheme).toHaveBeenCalledWith('dark');
    expect(dependencies.createController).toHaveBeenCalledTimes(1);
    expect(controller.sandbox.snapshot()).toEqual(before);
  });
});

describe('App model catalog ownership', () => {
  it('loads the selected keyed provider on mount and disposes discovery on unmount', async () => {
    const { dependencies, catalogController } = harness();
    const { unmount } = render(
      App as never,
      { props: { dependencies } } as never,
    );

    await waitFor(() => expect(catalogController.load).toHaveBeenCalledWith(
      'openai',
      'session-key',
    ));
    expect(catalogController.load).toHaveBeenCalledTimes(1);

    unmount();
    expect(catalogController.dispose).toHaveBeenCalledOnce();
  });

  it('discovers only after a verified key save and routes refresh and clear', async () => {
    const { dependencies, catalogController } = harness();
    const { getByLabelText, getByRole } = render(
      App as never,
      { props: { dependencies } } as never,
    );
    await waitFor(() => expect(catalogController.load).toHaveBeenCalledOnce());
    vi.mocked(catalogController.load).mockClear();

    await fireEvent.click(getByRole('button', { name: 'Settings' }));
    const keyInput = getByLabelText('API key');
    await fireEvent.input(keyInput, { target: { value: 'rotated-key' } });
    expect(catalogController.load).not.toHaveBeenCalled();

    await fireEvent.blur(keyInput);
    await waitFor(() => expect(catalogController.load).toHaveBeenCalledOnce());
    expect(catalogController.reset).toHaveBeenCalledWith('openai');
    expect(vi.mocked(catalogController.reset).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(catalogController.load).mock.invocationCallOrder[0]);
    expect(catalogController.load).toHaveBeenLastCalledWith('openai', 'session-key');

    await fireEvent.click(getByRole('button', { name: 'Check available models' }));
    expect(catalogController.load).toHaveBeenCalledTimes(2);

    await fireEvent.click(getByRole('button', { name: 'Clear API key' }));
    expect(catalogController.reset).toHaveBeenCalledTimes(2);
  });

  it('shows cached provider catalogs immediately and loads only unverified keyed catalogs', async () => {
    const app = harness();
    const anthropicReady: ModelCatalogState = {
      ...app.catalogState('anthropic'),
      status: 'ready',
      source: 'live',
      stale: false,
      accountVerified: true,
      fetchedAt: '2026-07-18T12:00:00.000Z',
    };
    app.publishCatalog('anthropic', anthropicReady);
    const { getByRole } = render(
      App as never,
      { props: { dependencies: app.dependencies } } as never,
    );
    await waitFor(() => expect(app.catalogController.load).toHaveBeenCalledOnce());
    vi.mocked(app.catalogController.load).mockClear();

    await fireEvent.click(getByRole('button', { name: 'Settings' }));
    await fireEvent.change(getByRole('combobox', { name: 'Provider' }), {
      target: { value: 'anthropic' },
    });

    expect(app.catalogController.state).toHaveBeenCalledWith('anthropic');
    expect(app.catalogController.load).not.toHaveBeenCalled();
    expect(getByRole('combobox', { name: 'Model' })).toHaveValue(
      anthropicReady.selectedModel,
    );

    await fireEvent.change(getByRole('combobox', { name: 'Provider' }), {
      target: { value: 'gemini' },
    });
    expect(app.catalogController.load).toHaveBeenCalledWith('gemini', 'session-key');
  });

  it('persists only a selectable choice and uses it in the existing controller runtime', async () => {
    const { dependencies, catalogController } = harness();
    const { getByRole } = render(
      App as never,
      { props: { dependencies } } as never,
    );
    await fireEvent.click(getByRole('button', { name: 'Settings' }));

    await fireEvent.change(getByRole('combobox', { name: 'Model' }), {
      target: { value: 'gpt-5.6-terra' },
    });

    expect(catalogController.choose).toHaveBeenCalledWith(
      'openai',
      'gpt-5.6-terra',
    );
    expect(dependencies.savePrefs).toHaveBeenLastCalledWith(expect.objectContaining({
      providerId: 'openai',
      model: 'gpt-5.6-terra',
    }));
    const controllerDeps = dependencies.createController.mock.calls[0][0];
    expect(controllerDeps.getRuntime()).toMatchObject({
      model: 'gpt-5.6-terra',
    });
    expect(dependencies.createController).toHaveBeenCalledTimes(1);
  });

  it('persists an authoritative discovery selection that replaces stale prefs', async () => {
    const app = harness({ prefs: { model: 'retired-model' } });
    const { getByRole } = render(
      App as never,
      { props: { dependencies: app.dependencies } } as never,
    );
    app.dependencies.savePrefs.mockClear();
    const ready: ModelCatalogState = {
      ...app.catalogState('openai'),
      status: 'ready',
      source: 'live',
      stale: false,
      accountVerified: true,
      fetchedAt: '2026-07-18T12:00:00.000Z',
      selectedModel: 'gpt-5.6-luna',
    };

    app.publishCatalog('openai', ready);

    await waitFor(() => expect(app.dependencies.savePrefs).toHaveBeenCalledWith(
      expect.objectContaining({
        providerId: 'openai',
        model: 'gpt-5.6-luna',
      }),
    ));
    const controllerDeps = app.dependencies.createController.mock.calls[0][0];
    expect(controllerDeps.getRuntime().model).toBe('gpt-5.6-luna');
    await fireEvent.click(getByRole('button', { name: 'Settings' }));
    expect(getByRole('combobox', { name: 'Model' }))
      .toHaveValue('gpt-5.6-luna');
  });

  it('disables planning and refuses eval target creation when no compatible model exists', async () => {
    const app = harness();
    const noCompatible: ModelCatalogState = {
      ...app.catalogState('openai'),
      status: 'ready',
      source: 'live',
      stale: false,
      accountVerified: true,
      fetchedAt: '2026-07-18T12:00:00.000Z',
      selectedModel: null,
      models: app.catalogState('openai').models.map((model) => ({
        ...model,
        plannerCompatible: false,
        selectable: false,
        group: 'unavailable' as const,
      })),
    };
    const { getByRole } = render(
      App as never,
      { props: { dependencies: app.dependencies } } as never,
    );
    app.publishCatalog('openai', noCompatible);

    await waitFor(() => expect(
      getByRole('textbox', { name: 'Planning request' }),
    ).toBeDisabled());
    await fireEvent.click(getByRole('button', { name: 'Settings' }));
    expect(getByRole('status')).toHaveTextContent(
      'Key accepted; accessible models were found, but none match the planner structured-output contract.',
    );

    await fireEvent.click(getByRole('button', { name: 'Evals' }));
    expect(getByRole('button', { name: 'Run golden benchmark' })).toBeDisabled();
    expect(getByRole('button', { name: 'Run captured practice' })).toBeDisabled();
    expect(getByRole('status', { name: 'Model runs unavailable' }))
      .toHaveTextContent(/No compatible planner model is available for openai/i);
    expect(app.runSet).not.toHaveBeenCalled();
  });

  it('does not apply a stale load return value after a newer controlled choice', async () => {
    const app = harness();
    const stale = deferred<ModelCatalogState>();
    const staleResult = app.catalogState('openai');
    vi.mocked(app.catalogController.load).mockImplementationOnce(() => stale.promise);
    const { getByRole } = render(
      App as never,
      { props: { dependencies: app.dependencies } } as never,
    );
    await waitFor(() => expect(app.catalogController.load).toHaveBeenCalledOnce());
    await fireEvent.click(getByRole('button', { name: 'Settings' }));

    await fireEvent.change(getByRole('combobox', { name: 'Model' }), {
      target: { value: 'gpt-5.6-terra' },
    });
    stale.resolve(staleResult);

    await waitFor(() => expect(getByRole('combobox', { name: 'Model' }))
      .toHaveValue('gpt-5.6-terra'));
    expect(app.dependencies.savePrefs).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'gpt-5.6-terra' }),
    );
  });

  it('preserves user workspace state and keeps credentials out of persisted snapshots', async () => {
    const testCase = savedCase('case-preserved');
    const app = harness({ cases: [testCase] });
    Object.assign(app.dependencies, {
      allTraces: vi.fn(async () => [storedTrace('trace-preserved')]),
    });
    app.runSet.mockResolvedValueOnce([evalResult('result-preserved')]);
    const sandboxBefore = app.controller.sandbox.snapshot();
    const { getByLabelText, getByRole, getByText } = render(
      App as never,
      { props: { dependencies: app.dependencies } } as never,
    );

    await fireEvent.click(getByRole('button', { name: 'Evals' }));
    await waitFor(() => expect(
      getByRole('heading', { name: 'Captured practice set (1)' }),
    ).toBeTruthy());
    await waitFor(() => expect(getByText('Stored traces: 1')).toBeTruthy());
    await fireEvent.click(getByRole('button', { name: 'Run golden benchmark' }));
    await waitFor(() => expect(
      getByRole('table', { name: 'Evaluation run results' }),
    ).toHaveTextContent('result-preserved'));

    await fireEvent.click(getByRole('button', { name: 'Calendar' }));
    await fireEvent.click(getByRole('button', { name: 'dislike this result' }));
    expect(getByRole('button', { name: 'Save captured case' })).toBeTruthy();

    await fireEvent.click(getByRole('button', { name: 'Settings' }));
    await fireEvent.input(getByLabelText('API key'), {
      target: { value: 'snapshot-secret' },
    });
    await fireEvent.blur(getByLabelText('API key'));
    await fireEvent.change(getByRole('combobox', { name: 'Model' }), {
      target: { value: 'gpt-5.6-terra' },
    });
    await fireEvent.click(getByRole('button', { name: 'Dark' }));

    await fireEvent.click(getByRole('button', { name: 'Evals' }));
    expect(getByRole('button', { name: 'Save captured case' })).toBeTruthy();
    expect(getByRole('heading', { name: 'Captured practice set (1)' })).toBeTruthy();
    expect(getByText('Stored traces: 1')).toBeTruthy();
    expect(getByRole('table', { name: 'Evaluation run results' }))
      .toHaveTextContent('result-preserved');

    await fireEvent.click(getByRole('button', { name: 'Calendar' }));
    const chat = getByRole('complementary', { name: 'Planning chat' });
    expect(within(chat).getByText('Move the weekly review')).toBeTruthy();
    await fireEvent.keyDown(window, { key: 'z', ctrlKey: true });

    expect(app.controller.undo).toHaveBeenCalledOnce();
    expect(app.controller.sandbox.snapshot()).toEqual(sandboxBefore);
    expect(app.dependencies.createController).toHaveBeenCalledTimes(1);
    expect(app.dependencies.applyTheme).toHaveBeenCalledWith('dark');
    expect(JSON.stringify(app.dependencies.savePrefs.mock.calls))
      .not.toContain('snapshot-secret');
    expect(JSON.stringify(app.controller.sandbox.snapshot()))
      .not.toContain('snapshot-secret');
  });
});

describe('App capture and evaluation policies', () => {
  it('opens a real dislike capture and saving refreshes the visible case count', async () => {
    const { dependencies, saveCase } = harness();
    const { getByRole } = render(App as never, { props: { dependencies } } as never);

    await fireEvent.click(getByRole('button', { name: 'dislike this result' }));
    expect(getByRole('heading', { name: 'Teach from the disliked turn' })).toBeTruthy();
    await fireEvent.click(getByRole('button', { name: 'Save captured case' }));

    await waitFor(() => expect(saveCase).toHaveBeenCalledTimes(1));
    expect(saveCase).toHaveBeenCalledWith(expect.objectContaining({
      transcript: capture().transcript,
      messages: capture().messages,
      seed: capture().seed,
      expected: capture().produced,
      id: 'app-id-1',
      createdAt: '2026-07-18T08:00:00.000Z',
    }));
    await waitFor(() => expect(
      getByRole('heading', { name: 'Captured practice set (1)' }),
    ).toBeTruthy());
  });

  it('suppresses a rapid duplicate save while evidence persistence is pending', async () => {
    const pending = deferred<void>();
    const { dependencies, saveCase } = harness();
    saveCase.mockImplementationOnce(() => pending.promise);
    const { getByRole, queryByRole } = render(
      App as never,
      { props: { dependencies } } as never,
    );

    await fireEvent.click(getByRole('button', { name: 'dislike this result' }));
    const save = getByRole('button', { name: 'Save captured case' });
    save.click();
    save.click();

    expect(saveCase).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(save).toBeDisabled());

    pending.resolve();
    await waitFor(() => expect(
      queryByRole('button', { name: 'Save captured case' }),
    ).toBeNull());
  });

  it('keeps a successful save visible and clears capture when its refresh fails', async () => {
    const pending = deferred<void>();
    const { dependencies, saveCase } = harness();
    const allCases = vi.fn()
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error('case refresh failed'));
    saveCase.mockImplementationOnce(() => pending.promise);
    Object.assign(dependencies, { allCases });
    const { getByRole, queryByRole } = render(
      App as never,
      { props: { dependencies } } as never,
    );

    await fireEvent.click(getByRole('button', { name: 'dislike this result' }));
    getByRole('button', { name: 'Save captured case' }).click();
    expect(saveCase).toHaveBeenCalledTimes(1);

    pending.resolve();
    await waitFor(() => expect(getByRole('alert')).toHaveTextContent('case refresh failed'));

    expect(saveCase).toHaveBeenCalledTimes(1);
    expect(queryByRole('button', { name: 'Save captured case' })).toBeNull();
    const casesRegion = getByRole('region', { name: 'Captured practice set (1)' });
    expect(within(casesRegion).getByText(capture().transcript)).toBeTruthy();
    expect(getByRole('button', { name: 'Delete case app-id-1' })).toBeEnabled();
  });

  it('retains capture and publishes no case when the save itself fails', async () => {
    const { dependencies, saveCase } = harness();
    saveCase.mockRejectedValueOnce(new Error('case write failed'));
    const { getByRole } = render(
      App as never,
      { props: { dependencies } } as never,
    );

    await fireEvent.click(getByRole('button', { name: 'dislike this result' }));
    await fireEvent.click(getByRole('button', { name: 'Save captured case' }));

    await waitFor(() => expect(getByRole('alert')).toHaveTextContent('case write failed'));
    expect(saveCase).toHaveBeenCalledTimes(1);
    expect(getByRole('button', { name: 'Save captured case' })).toBeEnabled();
    expect(getByRole('heading', { name: 'Captured practice set (0)' })).toBeTruthy();
  });

  it('ignores a stale mount case read after a newer save refresh', async () => {
    const staleMount = deferred<EvalCase[]>();
    const refreshed = {
      ...savedCase('app-id-1'),
      createdAt: '2026-07-18T08:00:00.000Z',
    };
    const { dependencies } = harness();
    const allCases = vi.fn()
      .mockImplementationOnce(() => staleMount.promise)
      .mockResolvedValueOnce([refreshed]);
    Object.assign(dependencies, { allCases });
    const { getByRole } = render(
      App as never,
      { props: { dependencies } } as never,
    );
    await waitFor(() => expect(allCases).toHaveBeenCalledTimes(1));

    await fireEvent.click(getByRole('button', { name: 'dislike this result' }));
    await fireEvent.click(getByRole('button', { name: 'Save captured case' }));
    await waitFor(() => expect(
      getByRole('button', { name: 'Delete case app-id-1' }),
    ).toBeTruthy());

    staleMount.resolve([]);
    await waitFor(() => expect(allCases).toHaveBeenCalledTimes(2));

    const casesRegion = getByRole('region', { name: 'Captured practice set (1)' });
    expect(within(casesRegion).getByText(refreshed.transcript)).toBeTruthy();
    expect(getByRole('button', { name: 'Delete case app-id-1' })).toBeTruthy();
  });

  it('ignores a stale mount trace read after a newer post-submit refresh', async () => {
    const staleMount = deferred<StoredTrace[]>();
    const newest = storedTrace();
    const { dependencies, controller } = harness();
    const allTraces = vi.fn()
      .mockImplementationOnce(() => staleMount.promise)
      .mockResolvedValueOnce([newest]);
    Object.assign(dependencies, { allTraces });
    const { getByRole, getByText } = render(
      App as never,
      { props: { dependencies } } as never,
    );
    await waitFor(() => expect(allTraces).toHaveBeenCalledTimes(1));

    const textbox = getByRole('textbox', { name: 'Planning request' });
    await fireEvent.input(textbox, { target: { value: 'Plan my afternoon' } });
    await fireEvent.click(getByRole('button', { name: 'Send message' }));
    await waitFor(() => expect(controller.submit).toHaveBeenCalledWith('Plan my afternoon'));
    await waitFor(() => expect(allTraces).toHaveBeenCalledTimes(2));

    staleMount.resolve([]);
    await fireEvent.click(getByRole('button', { name: 'Evals' }));

    await waitFor(() => expect(getByText('Stored traces: 1')).toBeTruthy());
  });

  it('serializes conflicting evidence mutations and restores controls afterward', async () => {
    const pending = deferred<void>();
    const order: string[] = [];
    const testCase = savedCase('case-existing');
    const { dependencies, saveCase } = harness({ cases: [testCase] });
    saveCase.mockImplementationOnce(async () => {
      order.push('save:start');
      await pending.promise;
      order.push('save:end');
    });
    const deleteCase = vi.fn(async () => {
      order.push('delete');
    });
    Object.assign(dependencies, { deleteCase });
    const { getByRole, queryByRole } = render(
      App as never,
      { props: { dependencies } } as never,
    );

    await fireEvent.click(getByRole('button', { name: 'dislike this result' }));
    const save = getByRole('button', { name: 'Save captured case' });
    const remove = getByRole('button', { name: 'Delete case case-existing' });
    save.click();
    remove.click();

    expect(order).toEqual(['save:start']);
    expect(deleteCase).not.toHaveBeenCalled();
    await waitFor(() => expect(remove).toBeDisabled());

    pending.resolve();
    await waitFor(() => expect(
      queryByRole('button', { name: 'Save captured case' }),
    ).toBeNull());
    await waitFor(() => expect(remove).toBeEnabled());
    remove.click();
    await waitFor(() => expect(deleteCase).toHaveBeenCalledTimes(1));
    expect(order).toEqual(['save:start', 'save:end', 'delete']);
  });

  it('keeps a committed delete local when its reconciliation refresh fails', async () => {
    const removed = { ...savedCase('case-remove'), transcript: 'Remove this case' };
    const retained = { ...savedCase('case-retain'), transcript: 'Retain this case' };
    const { dependencies } = harness({ cases: [removed, retained] });
    const allCases = vi.fn()
      .mockResolvedValueOnce([removed, retained])
      .mockRejectedValueOnce(new Error('delete refresh failed'));
    Object.assign(dependencies, { allCases });
    const { getByRole, queryByRole } = render(
      App as never,
      { props: { dependencies } } as never,
    );

    await fireEvent.click(getByRole('button', { name: 'Evals' }));
    await waitFor(() => expect(
      getByRole('button', { name: 'Delete case case-remove' }),
    ).toBeEnabled());
    await fireEvent.click(getByRole('button', { name: 'Delete case case-remove' }));

    await waitFor(() => expect(getByRole('alert')).toHaveTextContent('delete refresh failed'));
    expect(dependencies.deleteCase).toHaveBeenCalledWith('case-remove');
    expect(getByRole('region', { name: 'Captured practice set (1)' })).toBeTruthy();
    expect(queryByRole('button', { name: 'Delete case case-remove' })).toBeNull();
    expect(getByRole('button', { name: 'Delete case case-retain' })).toBeEnabled();
  });

  it('keeps local cases unchanged when the delete write fails', async () => {
    const retained = { ...savedCase('case-retain'), transcript: 'Retain after failure' };
    const { dependencies } = harness({ cases: [retained] });
    const deleteCase = vi.fn(async () => {
      throw new Error('delete write failed');
    });
    Object.assign(dependencies, { deleteCase });
    const { getByRole } = render(
      App as never,
      { props: { dependencies } } as never,
    );

    await fireEvent.click(getByRole('button', { name: 'Evals' }));
    await waitFor(() => expect(
      getByRole('button', { name: 'Delete case case-retain' }),
    ).toBeEnabled());
    await fireEvent.click(getByRole('button', { name: 'Delete case case-retain' }));

    await waitFor(() => expect(getByRole('alert')).toHaveTextContent('delete write failed'));
    expect(deleteCase).toHaveBeenCalledWith('case-retain');
    expect(getByRole('region', { name: 'Captured practice set (1)' })).toBeTruthy();
    expect(getByRole('button', { name: 'Delete case case-retain' })).toBeEnabled();
  });

  it('blocks deleting evidence while an evaluation run is pending', async () => {
    const pending = deferred<RunResult[]>();
    const testCase = savedCase('case-evaluation-lock');
    const { dependencies, runSet } = harness({ cases: [testCase] });
    runSet.mockImplementationOnce(() => pending.promise);
    const { getByRole } = render(
      App as never,
      { props: { dependencies } } as never,
    );

    await fireEvent.click(getByRole('button', { name: 'Evals' }));
    const remove = await waitFor(() => getByRole('button', {
      name: 'Delete case case-evaluation-lock',
    }));
    await fireEvent.click(getByRole('button', { name: 'Run golden benchmark' }));

    expect(remove).toBeDisabled();
    remove.click();
    expect(dependencies.deleteCase).not.toHaveBeenCalled();

    pending.resolve([]);
    await waitFor(() => expect(remove).toBeEnabled());
  });

  it('keeps policy shapes distinct and reads trimmed runtime targets per run', async () => {
    const testCase = savedCase();
    const {
      dependencies,
      runSet,
      assertBuildIdentityCurrent,
      createEvalExecutionSnapshot,
    } = harness({ cases: [testCase] });
    const sourceProvider = evalProvider();
    const getProvider = vi.fn((_providerId: ProviderId) => sourceProvider);
    const getKey = vi.fn((_providerId: ProviderId) => '  eval-key  ');
    Object.assign(dependencies, { getProvider, getKey });
    const { getByRole } = render(App as never, { props: { dependencies } } as never);

    await fireEvent.click(getByRole('button', { name: 'Evals' }));
    await waitFor(() => expect(
      getByRole('heading', { name: 'Captured practice set (1)' }),
    ).toBeTruthy());
    await fireEvent.click(getByRole('button', { name: 'Run golden benchmark' }));
    await waitFor(() => expect(runSet).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(
      getByRole('button', { name: 'Run captured practice' }),
    ).toBeEnabled());
    await fireEvent.click(getByRole('button', { name: 'Run captured practice' }));

    await waitFor(() => expect(runSet).toHaveBeenCalledTimes(2));
    const golden = runSet.mock.calls[0][0];
    const captured = runSet.mock.calls[1][0];
    expect(golden).toMatchObject({ suite: 'golden' });
    expect(golden.entries).toHaveLength(10);
    expect(golden.capturedFewShot).toBeUndefined();
    expect(golden.targets).toEqual([expect.objectContaining({
      provider: sourceProvider,
      options: { apiKey: 'eval-key', model: 'gpt-5.6-luna' },
      execution: expect.objectContaining({
        providerId: 'openai',
        modelId: 'gpt-5.6-luna',
        runStartedAt: '2026-07-18T08:00:00.000Z',
        appBuildId: TEST_BUILD_INFO.appBuildId,
      }),
    })]);
    expect(captured).toMatchObject({
      suite: 'captured',
      entries: [{
        id: testCase.id,
        transcript: testCase.transcript,
        messages: testCase.messages,
        seed: testCase.seed,
        expected: testCase.expected,
      }],
    });
    expect(captured.targets).toEqual([expect.objectContaining({
      provider: sourceProvider,
      options: { apiKey: 'eval-key', model: 'gpt-5.6-luna' },
      execution: expect.objectContaining({
        providerId: 'openai',
        modelId: 'gpt-5.6-luna',
        runStartedAt: '2026-07-18T08:00:00.000Z',
        appBuildId: TEST_BUILD_INFO.appBuildId,
      }),
    })]);
    expect(captured.capturedFewShot).toEqual([
      {
        caseId: testCase.id,
        transcript: testCase.transcript,
        seed: testCase.seed,
        expected: testCase.expected,
      },
    ]);
    expect(assertBuildIdentityCurrent).toHaveBeenCalledTimes(2);
    expect(createEvalExecutionSnapshot).toHaveBeenCalledTimes(2);
    expect(createEvalExecutionSnapshot).toHaveBeenNthCalledWith(1, expect.objectContaining({
      provider: sourceProvider,
      runStartedAt: '2026-07-18T08:00:00.000Z',
      buildInfo: TEST_BUILD_INFO,
      model: expect.objectContaining({ id: 'gpt-5.6-luna' }),
    }));
    expect(getProvider.mock.calls.map(([providerId]) => providerId)).toEqual([
      'anthropic',
      'openai',
      'gemini',
      'openai',
      'openai',
    ]);
    expect(getKey.mock.calls.map(([providerId]) => providerId)).toEqual([
      'openai',
      'openai',
      'openai',
    ]);
  });

  it('awaits the authoritative build check and preserves prior results when identity fails', async () => {
    const prior = evalResult('identity-prior');
    const {
      dependencies,
      runSet,
      assertBuildIdentityCurrent,
      createEvalExecutionSnapshot,
    } = harness({ cases: [savedCase()] });
    runSet.mockResolvedValueOnce([prior]);
    const { getByRole } = render(App as never, { props: { dependencies } } as never);

    await fireEvent.click(getByRole('button', { name: 'Evals' }));
    await fireEvent.click(getByRole('button', { name: 'Run golden benchmark' }));
    await waitFor(() => expect(
      getByRole('table', { name: 'Evaluation run results' }),
    ).toHaveTextContent('identity-prior'));

    runSet.mockClear();
    createEvalExecutionSnapshot.mockClear();
    assertBuildIdentityCurrent.mockRejectedValueOnce(new Error(
      'Source changed after dev-server snapshot; restart the dev server before running evaluations.',
    ));
    await fireEvent.click(getByRole('button', { name: 'Run golden benchmark' }));

    await waitFor(() => expect(getByRole('alert')).toHaveTextContent(
      /source changed after dev-server snapshot/i,
    ));
    expect(createEvalExecutionSnapshot).not.toHaveBeenCalled();
    expect(runSet).not.toHaveBeenCalled();
    expect(getByRole('table', { name: 'Evaluation run results' }))
      .toHaveTextContent('identity-prior');
  });

  it('passes one frozen execution snapshot that catalog and preference changes cannot mutate', async () => {
    const pending = deferred<RunResult[]>();
    const app = harness({ cases: [savedCase()] });
    app.runSet.mockImplementationOnce(() => pending.promise);
    const { getByRole } = render(
      App as never,
      { props: { dependencies: app.dependencies } } as never,
    );

    await fireEvent.click(getByRole('button', { name: 'Evals' }));
    await fireEvent.click(getByRole('button', { name: 'Run golden benchmark' }));
    await waitFor(() => expect(app.runSet).toHaveBeenCalledOnce());
    const target = app.runSet.mock.calls[0][0].targets[0];
    const evidenceBefore = JSON.stringify(target.execution);

    const oldCatalog = app.catalogState('openai');
    app.publishCatalog('openai', {
      ...oldCatalog,
      models: oldCatalog.models.map((model) => ({
        ...model,
        displayName: 'Mutated after run start',
        revision: 'replacement-revision',
      })),
      stale: true,
      fetchedAt: '2099-01-01T00:00:00.000Z',
    });

    expect(Object.isFrozen(target.execution)).toBe(true);
    expect(JSON.stringify(target.execution)).toBe(evidenceBefore);
    expect(app.createEvalExecutionSnapshot).toHaveBeenCalledOnce();
    expect(app.catalogController.load).toHaveBeenCalledTimes(1);

    pending.resolve([]);
    await waitFor(() => expect(
      getByRole('button', { name: 'Run golden benchmark' }),
    ).toBeEnabled());
  });

  it('deep-clones captured entry and few-shot seeds before an evaluation can mutate them', async () => {
    const testCase = savedCase('seed-isolation');
    const original = structuredClone(testCase);
    const app = harness({ cases: [testCase] });
    app.runSet.mockImplementationOnce(async (options) => {
      options.entries[0].seed.events[0].title = 'entry poisoned';
      if (options.capturedFewShot) {
        options.capturedFewShot[0].seed.events[0].title = 'few-shot poisoned';
      }
      return [];
    });
    const { getByRole } = render(
      App as never,
      { props: { dependencies: app.dependencies } } as never,
    );

    await fireEvent.click(getByRole('button', { name: 'Evals' }));
    await waitFor(() => expect(
      getByRole('button', { name: 'Run captured practice' }),
    ).toBeEnabled());
    await fireEvent.click(getByRole('button', { name: 'Run captured practice' }));
    await waitFor(() => expect(app.runSet).toHaveBeenCalledOnce());

    expect(app.runSet.mock.calls[0][0].capturedFewShot?.[0]).toMatchObject({
      caseId: testCase.id,
      transcript: testCase.transcript,
      seed: expect.any(Object),
      expected: testCase.expected,
    });
    expect(app.getCases()).toEqual([original]);
  });

  it('rejects a blank golden key without replacing prior evidence', async () => {
    const testCase = savedCase();
    const prior = evalResult('golden-prior');
    const { dependencies, runSet } = harness({ cases: [testCase] });
    const sourceProvider = evalProvider('Acme Models');
    let key = 'first-key';
    Object.assign(dependencies, {
      getProvider: vi.fn(() => sourceProvider),
      getKey: vi.fn(() => key),
    });
    runSet.mockResolvedValueOnce([prior]);
    const { getByRole } = render(App as never, { props: { dependencies } } as never);

    await fireEvent.click(getByRole('button', { name: 'Evals' }));
    await waitFor(() => expect(
      getByRole('heading', { name: 'Captured practice set (1)' }),
    ).toBeTruthy());
    await fireEvent.click(getByRole('button', { name: 'Run golden benchmark' }));
    await waitFor(() => expect(
      getByRole('table', { name: 'Evaluation run results' }),
    ).toHaveTextContent('golden-prior'));
    runSet.mockClear();
    key = '   ';

    await fireEvent.click(getByRole('button', { name: 'Run golden benchmark' }));

    await waitFor(() => expect(getByRole('alert')).toHaveTextContent(
      'Add an API key for Acme Models in Settings before running model evaluations.',
    ));
    expect(runSet).not.toHaveBeenCalled();
    expect(getByRole('table', { name: 'Evaluation run results' })).toHaveTextContent(
      'golden-prior',
    );
    expect(getByRole('heading', { name: 'Captured practice set (1)' })).toBeTruthy();
    expect(getByRole('button', { name: 'Run golden benchmark' })).toBeEnabled();
  });

  it('publishes authoritative cases but preserves prior results on blank captured key', async () => {
    const priorCase = {
      ...savedCase('case-prior'),
      transcript: 'Prior captured case',
    };
    const refreshedCase = {
      ...savedCase('case-refreshed'),
      transcript: 'Refreshed captured case',
    };
    const prior = { ...evalResult('captured-prior'), suite: 'captured' as const };
    const { dependencies, runSet } = harness();
    const sourceProvider = evalProvider('Acme Models');
    let key = 'first-key';
    const allCases = vi.fn()
      .mockResolvedValueOnce([priorCase])
      .mockResolvedValueOnce([refreshedCase]);
    Object.assign(dependencies, {
      allCases,
      getProvider: vi.fn(() => sourceProvider),
      getKey: vi.fn(() => key),
    });
    runSet.mockResolvedValueOnce([prior]);
    const { getByRole, getByText, queryByRole, queryByText } = render(
      App as never,
      { props: { dependencies } } as never,
    );

    await fireEvent.click(getByRole('button', { name: 'Evals' }));
    await waitFor(() => expect(
      getByRole('button', { name: 'Run captured practice' }),
    ).toBeEnabled());
    expect(getByText('Prior captured case')).toBeTruthy();
    expect(getByRole('button', { name: 'Delete case case-prior' })).toBeTruthy();
    await fireEvent.click(getByRole('button', { name: 'Run golden benchmark' }));
    await waitFor(() => expect(
      getByRole('table', { name: 'Evaluation run results' }),
    ).toHaveTextContent('captured-prior'));
    runSet.mockClear();
    key = '   ';

    await fireEvent.click(getByRole('button', { name: 'Run captured practice' }));

    await waitFor(() => expect(getByRole('alert')).toHaveTextContent(
      'Add an API key for Acme Models in Settings before running model evaluations.',
    ));
    expect(runSet).not.toHaveBeenCalled();
    expect(getByRole('table', { name: 'Evaluation run results' })).toHaveTextContent(
      'captured-prior',
    );
    expect(getByRole('heading', { name: 'Captured practice set (1)' })).toBeTruthy();
    expect(getByText('Refreshed captured case')).toBeTruthy();
    expect(queryByText('Prior captured case')).toBeNull();
    expect(getByRole('button', { name: 'Delete case case-refreshed' })).toBeTruthy();
    expect(queryByRole('button', { name: 'Delete case case-prior' })).toBeNull();
    expect(getByRole('button', { name: 'Run captured practice' })).toBeEnabled();
  });

  it('rejects a captured run when the authoritative refresh becomes empty', async () => {
    const testCase = savedCase();
    const prior = evalResult('stale-prior');
    const { dependencies, runSet } = harness();
    const sourceProvider = evalProvider();
    const getProvider = vi.fn(() => sourceProvider);
    const getKey = vi.fn(() => 'eval-key');
    const allCases = vi.fn()
      .mockResolvedValueOnce([testCase])
      .mockResolvedValueOnce([]);
    Object.assign(dependencies, { allCases, getProvider, getKey });
    runSet.mockResolvedValueOnce([prior]);
    const { getByRole } = render(App as never, { props: { dependencies } } as never);

    await fireEvent.click(getByRole('button', { name: 'Evals' }));
    await waitFor(() => expect(
      getByRole('button', { name: 'Run captured practice' }),
    ).toBeEnabled());
    await fireEvent.click(getByRole('button', { name: 'Run golden benchmark' }));
    await waitFor(() => expect(
      getByRole('table', { name: 'Evaluation run results' }),
    ).toHaveTextContent('stale-prior'));
    runSet.mockClear();
    const providerReads = getProvider.mock.calls.length;
    const keyReads = getKey.mock.calls.length;

    await fireEvent.click(getByRole('button', { name: 'Run captured practice' }));

    await waitFor(() => expect(getByRole('alert')).toHaveTextContent(
      'Capture at least one case before running captured practice.',
    ));
    expect(runSet).not.toHaveBeenCalled();
    expect(getProvider).toHaveBeenCalledTimes(providerReads);
    expect(getKey).toHaveBeenCalledTimes(keyReads);
    expect(getByRole('table', { name: 'Evaluation run results' })).toHaveTextContent(
      'stale-prior',
    );
    expect(getByRole('heading', { name: 'Captured practice set (0)' })).toBeTruthy();
    expect(getByRole('button', { name: 'Run captured practice' })).toBeDisabled();
    expect(getByRole('button', { name: 'Run golden benchmark' })).toBeEnabled();
  });

  it('imports a validated case batch through one atomic storage call', async () => {
    const imported = savedCase('case-imported');
    const { dependencies, saveCase, saveCases } = harness();
    const { getByLabelText, getByRole, getByText } = render(
      App as never,
      { props: { dependencies } } as never,
    );

    await fireEvent.click(getByRole('button', { name: 'Evals' }));
    await fireEvent.click(getByText('Import cases'));
    await fireEvent.change(getByLabelText('Choose JSON file'), {
      target: {
        files: [fileWithText('cases.json', exportCasesJson([imported]))],
      },
    });

    await waitFor(() => expect(saveCases).toHaveBeenCalledWith([imported]));
    expect(saveCase).not.toHaveBeenCalled();
  });

  it('keeps committed imports visible and exportable when reconciliation fails', async () => {
    const replaced = { ...savedCase('case-replaced'), transcript: 'Original case' };
    const untouched = { ...savedCase('case-untouched'), transcript: 'Untouched case' };
    const replacement = { ...savedCase('case-replaced'), transcript: 'Imported replacement' };
    const added = { ...savedCase('case-added'), transcript: 'Imported addition' };
    const { dependencies, saveCases } = harness({ cases: [replaced, untouched] });
    const allCases = vi.fn()
      .mockResolvedValueOnce([replaced, untouched])
      .mockRejectedValueOnce(new Error('import refresh failed'));
    Object.assign(dependencies, { allCases });
    let exportedBlob: Blob | undefined;
    const createObjectURL = vi.fn((blob: Blob) => {
      exportedBlob = blob;
      return 'blob:committed-imports';
    });
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const { getByLabelText, getByRole, getByText } = render(
      App as never,
      { props: { dependencies } } as never,
    );

    await fireEvent.click(getByRole('button', { name: 'Evals' }));
    await waitFor(() => expect(
      getByRole('region', { name: 'Captured practice set (2)' }),
    ).toBeTruthy());
    await fireEvent.click(getByText('Import cases'));
    await fireEvent.change(getByLabelText('Choose JSON file'), {
      target: {
        files: [fileWithText('cases.json', exportCasesJson([replacement, added]))],
      },
    });

    await waitFor(() => expect(getByRole('alert')).toHaveTextContent('import refresh failed'));
    expect(saveCases).toHaveBeenCalledWith([replacement, added]);
    const casesRegion = getByRole('region', { name: 'Captured practice set (3)' });
    expect(within(casesRegion).queryByText('Original case')).toBeNull();
    expect(within(casesRegion).getByText('Untouched case')).toBeTruthy();
    expect(within(casesRegion).getByText('Imported replacement')).toBeTruthy();
    expect(within(casesRegion).getByText('Imported addition')).toBeTruthy();

    await fireEvent.click(getByRole('button', { name: 'Export eval cases JSON' }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(exportedBlob).toBeDefined();
    expect(importCasesJson(await readBlobText(exportedBlob!))).toEqual([
      untouched,
      replacement,
      added,
    ]);
  });

  it('keeps local cases unchanged when the import write fails', async () => {
    const retained = { ...savedCase('case-retain'), transcript: 'Retain after import failure' };
    const imported = { ...savedCase('case-imported'), transcript: 'Rejected import' };
    const { dependencies, saveCases } = harness({
      cases: [retained],
      saveCasesImpl: async () => {
        throw new Error('import write failed');
      },
    });
    const { getByLabelText, getByRole, getByText } = render(
      App as never,
      { props: { dependencies } } as never,
    );

    await fireEvent.click(getByRole('button', { name: 'Evals' }));
    await waitFor(() => expect(
      getByRole('region', { name: 'Captured practice set (1)' }),
    ).toBeTruthy());
    await fireEvent.click(getByText('Import cases'));
    await fireEvent.change(getByLabelText('Choose JSON file'), {
      target: { files: [fileWithText('cases.json', exportCasesJson([imported]))] },
    });

    await waitFor(() => expect(getByRole('alert')).toHaveTextContent('import write failed'));
    expect(saveCases).toHaveBeenCalledWith([imported]);
    const casesRegion = getByRole('region', { name: 'Captured practice set (1)' });
    expect(within(casesRegion).getByText('Retain after import failure')).toBeTruthy();
    expect(within(casesRegion).queryByText('Rejected import')).toBeNull();
  });
});

describe('App browser integrations', () => {
  it('shows a Settings-oriented error without calling a provider when the key is blank', async () => {
    const providerPlan = vi.fn(async () => ({
      ops: [],
      shapeErrors: [],
      raw: '{"ops":[]}',
      request: { system: 'system', body: {} },
      latencyMs: 1,
    }));
    const sourceProvider: Provider = {
      id: 'openai',
      label: 'OpenAI',
      fallbackModels: ['gpt-5.6-luna'],
      async discoverModels() {
        return [{ providerId: 'openai', id: 'gpt-5.6-luna', displayName: 'gpt-5.6-luna' }];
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
      plan: providerPlan,
    };
    const { dependencies } = harness();
    Object.assign(dependencies, {
      createController,
      getKey: vi.fn(() => '   '),
      getProvider: vi.fn(() => sourceProvider),
    });
    const { getByRole } = render(
      App as never,
      { props: { dependencies } } as never,
    );

    const textbox = getByRole('textbox', { name: 'Planning request' });
    await fireEvent.input(textbox, { target: { value: 'Plan my afternoon' } });
    await fireEvent.click(getByRole('button', { name: 'Send message' }));

    await waitFor(() => expect(
      getByRole('alert'),
    ).toHaveTextContent(/api key.*settings/i));
    expect(providerPlan).not.toHaveBeenCalled();
  });

  it('wires mic state/live status, keyless chips, export, focus-aware history, and persistence', async () => {
    const persist = vi.fn(async () => false);
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: { persist },
    });
    const {
      controller,
      dependencies,
      recognizer,
      getRecognitionHandlers,
      state,
    } = harness();
    const { getByRole, findByRole } = render(App as never, { props: { dependencies } } as never);

    await waitFor(() => expect(persist).toHaveBeenCalledTimes(1));
    const mic = getByRole('button', { name: 'Voice input' });
    await fireEvent.click(mic);
    expect(recognizer.start).toHaveBeenCalledOnce();
    expect(mic).toHaveAttribute('aria-pressed', 'true');
    expect(getByRole('button', { name: 'Stop voice input' })).toBeTruthy();
    expect(getByRole('status', { name: 'Voice status' })).toHaveTextContent(/listening/i);
    getRecognitionHandlers()?.onResult('Move lunch');
    await waitFor(() => expect(controller.submit).toHaveBeenCalledWith('Move lunch'));

    // Demo chips live in the empty-conversation coach.
    state.update((view) => ({ ...view, messages: [] }));
    const chip = DEMO_CHIPS[0];
    await fireEvent.click(await findByRole('button', { name: chip.label }));
    expect(controller.stageRecorded).toHaveBeenCalled();

    await fireEvent.click(getByRole('button', { name: 'Export calendar' }));
    expect(dependencies.downloadIcs).toHaveBeenCalledWith(
      controller.sandbox.snapshot(),
      expect.any(String),
      expect.objectContaining({ calendarId: 'test-calendar' }),
    );

    await fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(controller.undo).toHaveBeenCalledOnce();
    await fireEvent.keyDown(window, { key: 'z', ctrlKey: true, shiftKey: true });
    expect(controller.redo).toHaveBeenCalledOnce();
    const textbox = getByRole('textbox', { name: 'Planning request' });
    await fireEvent.keyDown(textbox, { key: 'z', ctrlKey: true });
    expect(controller.undo).toHaveBeenCalledOnce();
  });

  it('cancels queued speech when TTS is turned off', async () => {
    const { dependencies } = harness();
    const { getByRole } = render(App as never, { props: { dependencies } } as never);

    await fireEvent.click(getByRole('button', { name: 'Settings' }));
    const tts = getByRole('checkbox', { name: 'Read plan summaries aloud (TTS)' });
    await fireEvent.click(tts);
    await fireEvent.click(tts);

    expect(dependencies.cancelSpeech).toHaveBeenCalledOnce();
  });

  it('announces a synchronous voice-start failure and resets the mic state', async () => {
    const { dependencies, recognizer } = harness();
    recognizer.start.mockImplementationOnce(() => {
      throw new Error('microphone unavailable');
    });
    const { getByRole } = render(App as never, { props: { dependencies } } as never);

    await fireEvent.click(getByRole('button', { name: 'Voice input' }));

    expect(getByRole('button', { name: 'Voice input' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(getByRole('status', { name: 'Voice status' })).toHaveTextContent(
      /voice input failed.*microphone unavailable/i,
    );
  });

  it('announces a voice-stop failure without leaving the mic stuck', async () => {
    const { dependencies, recognizer } = harness();
    recognizer.stop.mockImplementationOnce(() => {
      throw new Error('stop failed');
    });
    const { getByRole } = render(App as never, { props: { dependencies } } as never);

    await fireEvent.click(getByRole('button', { name: 'Voice input' }));
    await fireEvent.click(getByRole('button', { name: 'Stop voice input' }));

    expect(getByRole('button', { name: 'Voice input' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(getByRole('status', { name: 'Voice status' })).toHaveTextContent(
      /voice input failed.*stop failed/i,
    );
  });

  it('finishes all teardown cleanup when recognition stop throws', async () => {
    const { dependencies, recognizer } = harness();
    const { getByRole, unmount } = render(
      App as never,
      { props: { dependencies } } as never,
    );
    await fireEvent.click(getByRole('button', { name: 'Voice input' }));
    recognizer.stop.mockImplementationOnce(() => {
      throw new Error('teardown stop failed');
    });

    expect(() => unmount()).not.toThrow();
  });

  it('runs all recorded steps immediately when confirmation is disabled', async () => {
    const { controller, dependencies, state } = harness({
      prefs: { confirmBeforeApply: false },
    });
    const { findByRole } = render(App as never, { props: { dependencies } } as never);

    // The recorded-demo entry point lives in the empty-conversation coach.
    state.update((view) => ({ ...view, messages: [] }));

    await fireEvent.click(await findByRole('button', { name: 'Play recorded demo' }));

    expect(controller.stageRecorded).toHaveBeenCalledTimes(3);
  });

  it('opens evals with E outside editors and preserves E inside the composer', async () => {
    const { dependencies } = harness();
    const { getByRole } = render(App as never, { props: { dependencies } } as never);

    await fireEvent.keyDown(window, { key: 'e' });
    expect(getByRole('heading', { name: 'Evaluation workspace' })).toBeTruthy();

    await fireEvent.click(getByRole('button', { name: 'Calendar' }));
    const textbox = getByRole('textbox', { name: 'Planning request' });
    await fireEvent.keyDown(textbox, { key: 'e' });
    expect(getByRole('button', { name: 'Calendar' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('survives a rejected persistence request', async () => {
    const persist = vi.fn(async () => {
      throw new Error('storage denied');
    });
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: { persist },
    });
    const { dependencies } = harness();
    const { getByRole } = render(App as never, { props: { dependencies } } as never);

    await waitFor(() => expect(persist).toHaveBeenCalledTimes(1));
    expect(getByRole('region', { name: 'Calendar workspace' })).toBeTruthy();
  });
});

describe('App layout boundary', () => {
  it('composes primitives without hardcoded cross-pane positioning', () => {
    expect(appSource).toMatch(/AppShell/);
    expect(appSource).toMatch(/ChatPane/);
    expect(appSource).toMatch(/CalendarView/);
    expect(appSource).toMatch(/CalendarNavigator/);
    expect(appSource).toMatch(/ConfirmDialog/);
    expect(appSource).toMatch(/SettingsPane/);
    expect(appSource).toMatch(/EvalsPane/);
    expect(appSource).not.toMatch(/position:\s*(?:absolute|fixed)/);
    expect(appSource).not.toMatch(/--[\w-]*(?:height|width)/);
    expect(appSource).not.toMatch(/calc\(\s*100(?:d)?vh/i);
    expect(appSource).not.toMatch(
      /Shift\+(?:Left|Right)|ArrowLeft|ArrowRight/,
    );
  });

  it('compacts toolbar chrome intrinsically on short mobile screens', () => {
    const shortMobileRules = appSource.match(
      /@media\s*\(max-width:\s*640px\)\s*and\s*\(max-height:\s*600px\)\s*\{([\s\S]*)\}\s*<\/style>/,
    )?.[1] ?? '';

    expect(shortMobileRules).toMatch(
      /\.view-switch\s*\{[^}]*width:\s*auto/s,
    );
    // Demo entry points moved into the chat empty-state coach, which wraps its
    // chips intrinsically rather than overflow-scrolling a toolbar row.
    expect(appSource).toMatch(
      /\.coach-chips\s*\{[^}]*flex-wrap:\s*wrap/s,
    );
    expect(shortMobileRules).not.toMatch(/position:\s*(?:absolute|fixed)/);
  });
});
