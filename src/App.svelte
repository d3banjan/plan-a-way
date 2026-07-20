<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { createController } from './lib/app/controller';
  import type {
    ControllerDeps,
    ControllerView,
    PlannerController,
  } from './lib/app/controller';
  import {
    createModelCatalogController,
  } from './lib/app/modelCatalogController';
  import {
    BUILD_INFO,
    assertBuildIdentityCurrent,
  } from './lib/buildInfo';
  import { localCalendarDate } from './lib/calendar/date';
  import { fallbackCatalog } from './lib/llm/models/policy';
  import type {
    ModelCatalogState,
    ProviderId,
  } from './lib/llm/models/types';
  import { GOLDEN_CASES, expectedResolved } from './lib/evals/goldenCases';
  import { runSet } from './lib/evals/harness';
  import { createEvalExecutionSnapshot } from './lib/evals/provenance';
  import {
    allCases,
    allTraces,
    deleteCase,
    saveCase,
    saveCases,
    saveTrace,
  } from './lib/evals/store';
  import type {
    EvalCapture,
    EvalCase,
    EvalEntry,
    EvalTarget,
    RunResult,
    RunSetOptions,
    SaveCaseIntent,
    StoredTrace,
  } from './lib/evals/types';
  import { downloadIcs } from './lib/export/ics';
  import { getProvider } from './lib/llm/providers';
  import type { Provider } from './lib/llm/types';
  import type { RawOp } from './lib/sandbox/resolve';
  import type { SandboxState } from './lib/sandbox/types';
  import { demoSeed, SEED_DAY } from './lib/seed/demoSeed';
  import {
    DEMO_CHIPS,
    recordedDemo,
    type DemoStep,
  } from './lib/seed/recordedDemo';
  import { getKey } from './lib/storage/keys';
  import { loadPrefs, savePrefs, type Prefs } from './lib/storage/prefs';
  import AppShell from './lib/ui/AppShell.svelte';
  import CalendarNavigator from './lib/ui/CalendarNavigator.svelte';
  import CalendarView from './lib/ui/CalendarView.svelte';
  import ChatPane from './lib/ui/ChatPane.svelte';
  import ConfirmDialog from './lib/ui/ConfirmDialog.svelte';
  import EvalsPane from './lib/ui/EvalsPane.svelte';
  import SettingsPane from './lib/ui/SettingsPane.svelte';
  import ThemeToggle from './lib/ui/ThemeToggle.svelte';
  import { moveEventToSlot } from './lib/ui/layout';
  import {
    appSurfaceShortcut,
    calendarHistoryAction,
  } from './lib/ui/shortcuts';
  import { applyTheme } from './lib/ui/theme';
  import { createRecognizer } from './lib/voice/stt';
  import { cancelSpeech, speak } from './lib/voice/tts';

  type Surface = 'calendar' | 'settings' | 'evals';
  type Recognizer = { start(): void; stop(): void };
  type RecognitionHandlers = {
    onResult(text: string): void;
    onError?(error: string): void;
    onEnd?(): void;
  };

  interface AppDependencies {
    createController(deps: ControllerDeps): PlannerController;
    createModelCatalogController: typeof createModelCatalogController;
    buildInfo: typeof BUILD_INFO;
    assertBuildIdentityCurrent: typeof assertBuildIdentityCurrent;
    createEvalExecutionSnapshot: typeof createEvalExecutionSnapshot;
    loadPrefs(): Prefs;
    savePrefs(prefs: Prefs): void;
    getProvider(id: Provider['id']): Provider;
    getKey(id: Provider['id']): string | null;
    allCases(): Promise<EvalCase[]>;
    allTraces(): Promise<StoredTrace[]>;
    saveCase(testCase: EvalCase): Promise<void>;
    saveCases(testCases: EvalCase[]): Promise<void>;
    deleteCase(id: string): Promise<void>;
    saveTrace(trace: StoredTrace): Promise<void>;
    runSet(options: RunSetOptions): Promise<RunResult[]>;
    createRecognizer(handlers: RecognitionHandlers): Recognizer;
    speak(text: string, options: { enabled: boolean }): void;
    cancelSpeech(): void;
    applyTheme(theme: Prefs['theme']): 'light' | 'dark';
    downloadIcs(
      state: SandboxState,
      filename: string,
      options: { calendarId: string; now: () => Date },
    ): void;
    now(): number;
    nextId(): string;
    calendarId: string;
  }

  function browserCalendarId(): string {
    const storageName = 'paw.calendar-id';
    try {
      const stored = localStorage.getItem(storageName);
      if (stored) return stored;
      const generated = typeof crypto?.randomUUID === 'function'
        ? crypto.randomUUID()
        : `calendar-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      localStorage.setItem(storageName, generated);
      return generated;
    } catch {
      return `calendar-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    }
  }

  function browserId(): string {
    return typeof crypto?.randomUUID === 'function'
      ? crypto.randomUUID()
      : `item-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }

  const defaultDependencies: AppDependencies = {
    createController,
    createModelCatalogController,
    buildInfo: BUILD_INFO,
    assertBuildIdentityCurrent,
    createEvalExecutionSnapshot,
    loadPrefs,
    savePrefs,
    getProvider,
    getKey,
    allCases,
    allTraces,
    saveCase,
    saveCases,
    deleteCase,
    saveTrace,
    runSet,
    createRecognizer,
    speak,
    cancelSpeech,
    applyTheme,
    downloadIcs,
    now: () => Date.now(),
    nextId: browserId,
    calendarId: browserCalendarId(),
  };

  export let dependencies: Partial<AppDependencies> = {};

  const deps: AppDependencies = { ...defaultDependencies, ...dependencies };
  const todayDate = localCalendarDate(deps.now());
  let prefs = deps.loadPrefs();
  let preferredModels: Record<ProviderId, string | null> = {
    anthropic: prefs.providerId === 'anthropic' ? prefs.model : null,
    openai: prefs.providerId === 'openai' ? prefs.model : null,
    gemini: prefs.providerId === 'gemini' ? prefs.model : null,
  };
  function initialCatalog(providerId: ProviderId): ModelCatalogState {
    return fallbackCatalog(
      providerId,
      deps.getProvider(providerId).fallbackModels,
      preferredModels[providerId],
    );
  }
  let catalogs: Record<ProviderId, ModelCatalogState> = {
    anthropic: initialCatalog('anthropic'),
    openai: initialCatalog('openai'),
    gemini: initialCatalog('gemini'),
  };
  const modelCatalogController = deps.createModelCatalogController({
    getProvider: deps.getProvider,
    getPreferredModel: (providerId) => preferredModels[providerId],
    now: deps.now,
    publish(providerId, state) {
      catalogs = { ...catalogs, [providerId]: state };
      if (state.selectedModel !== null) {
        preferredModels = {
          ...preferredModels,
          [providerId]: state.selectedModel,
        };
        if (
          prefs.providerId === providerId
          && prefs.model !== state.selectedModel
        ) {
          updatePrefs({ ...prefs, model: state.selectedModel });
        }
      }
    },
  });
  let cases: EvalCase[] = [];
  let traces: StoredTrace[] = [];
  let results: RunResult[] = [];
  let capture: EvalCapture | null = null;
  let activeSurface: Surface = 'calendar';
  let calendarView: 'day' | 'week' = 'day';
  let anchorDate = SEED_DAY;
  let sandboxState = demoSeed();
  let evaluationBusy = false;
  let evidenceBusy = false;
  let listening = false;
  let voiceStatus = '';
  let appError = '';
  let recognizer: Recognizer | null = null;
  let replayQueue: DemoStep[] = [];
  let mediaQuery: MediaQueryList | null = null;

  let controllerView: ControllerView = {
    messages: [],
    pendingOps: [],
    pendingConflicts: [],
    lastTrace: null,
    busy: false,
  };
  $: previewPending = controllerView.pendingOps.length > 0;
  $: planningLocked = controllerView.busy || previewPending;
  $: planningDisabled = planningLocked
    || catalogs[prefs.providerId].selectedModel === null;
  $: if (previewPending && activeSurface !== 'calendar') {
    activeSurface = 'calendar';
  }

  const controller = deps.createController({
    seed: demoSeed(),
    getRuntime: () => ({
      provider: deps.getProvider(prefs.providerId),
      apiKey: deps.getKey(prefs.providerId) ?? '',
      model: activeModel(prefs.providerId),
      confirmBeforeApply: prefs.confirmBeforeApply,
      ttsEnabled: prefs.ttsEnabled,
    }),
    getCapturedCases: () => cases,
    saveTrace: deps.saveTrace,
    speak: deps.speak,
    now: deps.now,
    nextId: deps.nextId,
  });

  const unsubscribeController = controller.subscribe((view) => {
    controllerView = view;
  });
  const unsubscribeSandbox = controller.sandbox.subscribe((state) => {
    sandboxState = state;
  });

  function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  function cloneState(state: SandboxState): SandboxState {
    return { events: state.events.map((event) => ({ ...event })) };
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

  function cloneEvalEntry(entry: EvalEntry): EvalEntry {
    return {
      id: entry.id,
      transcript: entry.transcript,
      ...(entry.messages
        ? { messages: entry.messages.map((message) => ({ ...message })) }
        : {}),
      seed: cloneState(entry.seed),
      expected: entry.expected.map(cloneRawOp),
    };
  }

  function activeModel(providerId: ProviderId): string {
    const model = catalogs[providerId].selectedModel;
    if (model === null) {
      throw new Error(
        `No compatible planner model is available for ${providerId}`,
      );
    }
    return model;
  }

  function loadModels(providerId: ProviderId, reportMissing = true): void {
    const key = (deps.getKey(providerId) ?? '').trim();
    if (!key) {
      if (reportMissing) {
        appError = `Add an API key for ${deps.getProvider(providerId).label} in Settings before checking models.`;
      }
      return;
    }
    appError = '';
    void modelCatalogController.load(providerId, key).catch((error) => {
      appError = errorMessage(error);
    });
  }

  function createLatestLoader<T>(
    read: () => Promise<T>,
    publish: (value: T) => void,
    current: () => T,
  ): () => Promise<T> {
    let generation = 0;
    return async () => {
      const readGeneration = ++generation;
      try {
        const value = await read();
        if (readGeneration === generation) publish(value);
        return value;
      } catch (error) {
        if (readGeneration !== generation) return current();
        throw error;
      }
    };
  }

  const loadCasesLatest = createLatestLoader(
    deps.allCases,
    (loaded) => { cases = loaded; },
    () => cases,
  );
  const loadTracesLatest = createLatestLoader(
    deps.allTraces,
    (loaded) => { traces = loaded; },
    () => traces,
  );

  async function refreshEvidence(): Promise<void> {
    await Promise.all([
      loadCasesLatest(),
      loadTracesLatest(),
    ]);
  }

  async function submit(text: string): Promise<void> {
    appError = '';
    try {
      await controller.submit(text);
      await loadTracesLatest();
    } catch (error) {
      appError = errorMessage(error);
    }
  }

  function updatePrefs(next: Prefs): void {
    const wasSpeaking = prefs.ttsEnabled;
    prefs = { ...next };
    deps.savePrefs({ ...prefs });
    deps.applyTheme(prefs.theme);
    if (wasSpeaking && !prefs.ttsEnabled) deps.cancelSpeech();
  }

  function onProviderChange(providerId: ProviderId): void {
    appError = '';
    const catalog = modelCatalogController.state(providerId);
    catalogs = { ...catalogs, [providerId]: catalog };
    const selectedModel = catalog.selectedModel;
    preferredModels = {
      ...preferredModels,
      [providerId]: selectedModel,
    };
    updatePrefs({
      ...prefs,
      providerId,
      ...(selectedModel === null ? {} : { model: selectedModel }),
    });

    const currentLive = catalog.source === 'live'
      && catalog.status === 'ready'
      && !catalog.stale;
    if (catalog.status !== 'loading' && !currentLive) {
      loadModels(providerId, false);
    }
  }

  function onModelChange(modelId: string): void {
    appError = '';
    try {
      const chosen = modelCatalogController.choose(prefs.providerId, modelId);
      if (chosen.selectedModel === null) return;
      preferredModels = {
        ...preferredModels,
        [prefs.providerId]: chosen.selectedModel,
      };
      updatePrefs({ ...prefs, model: chosen.selectedModel });
    } catch (error) {
      appError = errorMessage(error);
    }
  }

  function onPreferencesChange(
    behavior: Pick<Prefs, 'confirmBeforeApply' | 'ttsEnabled' | 'theme'>,
  ): void {
    updatePrefs({ ...prefs, ...behavior });
  }

  function onKeySaved(event: { providerId: ProviderId }): void {
    modelCatalogController.reset(event.providerId);
    loadModels(event.providerId);
  }

  function onKeyCleared(event: { providerId: ProviderId }): void {
    appError = '';
    const reset = modelCatalogController.reset(event.providerId);
    preferredModels = {
      ...preferredModels,
      [event.providerId]: reset.selectedModel,
    };
  }

  function refreshModels(event: { providerId: ProviderId }): void {
    loadModels(event.providerId);
  }

  function changeTheme(theme: Prefs['theme']): void {
    updatePrefs({ ...prefs, theme });
  }

  function dislike(index: number): void {
    capture = controller.captureForMessage(index);
    if (!capture) {
      appError = 'This turn no longer has capture evidence.';
      return;
    }
    activeSurface = 'evals';
  }

  async function mutateEvidence(mutation: () => Promise<void>): Promise<void> {
    if (evidenceBusy || evaluationBusy) return;
    evidenceBusy = true;
    appError = '';
    try {
      await mutation();
    } catch (error) {
      appError = errorMessage(error);
    } finally {
      evidenceBusy = false;
    }
  }

  async function persistCase(intent: SaveCaseIntent): Promise<void> {
    await mutateEvidence(async () => {
      const savedCase: EvalCase = {
        ...intent,
        id: deps.nextId(),
        createdAt: new Date(deps.now()).toISOString(),
      };
      await deps.saveCase(savedCase);
      cases = [
        ...cases.filter((testCase) => testCase.id !== savedCase.id),
        savedCase,
      ];
      capture = null;
      await loadCasesLatest();
    });
  }

  async function removeCase(id: string): Promise<void> {
    await mutateEvidence(async () => {
      await deps.deleteCase(id);
      cases = cases.filter((testCase) => testCase.id !== id);
      await loadCasesLatest();
    });
  }

  async function importEvalCases(imported: EvalCase[]): Promise<void> {
    await mutateEvidence(async () => {
      await deps.saveCases(imported);
      const importedIds = new Set(imported.map((testCase) => testCase.id));
      cases = [
        ...cases.filter((testCase) => !importedIds.has(testCase.id)),
        ...imported,
      ];
      await loadCasesLatest();
    });
  }

  async function target(): Promise<EvalTarget> {
    await deps.assertBuildIdentityCurrent();

    const providerId = prefs.providerId;
    const provider = deps.getProvider(providerId);
    const apiKey = (deps.getKey(providerId) ?? '').trim();
    if (!apiKey) {
      throw new Error(
        `Add an API key for ${provider.label} in Settings before running model evaluations.`,
      );
    }
    const catalog = catalogs[providerId];
    const modelId = activeModel(providerId);
    const model = catalog.models.find((candidate) => (
      candidate.providerId === providerId
      && candidate.id === modelId
      && candidate.selectable
    ));
    if (!model) {
      throw new Error(
        `No compatible planner model is available for ${providerId}`,
      );
    }
    const execution = deps.createEvalExecutionSnapshot({
      provider,
      model,
      catalog,
      runStartedAt: new Date(deps.now()).toISOString(),
      buildInfo: deps.buildInfo,
    });
    return {
      provider,
      options: {
        apiKey,
        model: model.id,
      },
      execution,
    };
  }

  async function runGolden(): Promise<void> {
    if (evaluationBusy || evidenceBusy) return;
    evaluationBusy = true;
    appError = '';
    try {
      const runTarget = await target();
      results = await deps.runSet({
        suite: 'golden',
        entries: GOLDEN_CASES.map((testCase) => ({
          id: testCase.id,
          transcript: testCase.transcript,
          ...(testCase.messages
            ? { messages: testCase.messages.map((message) => ({ ...message })) }
            : {}),
          seed: cloneState(demoSeed()),
          expected: testCase.expected.map(cloneRawOp),
        })),
        targets: [runTarget],
      });
    } catch (error) {
      appError = errorMessage(error);
    } finally {
      evaluationBusy = false;
    }
  }

  async function runCaptured(): Promise<void> {
    if (evaluationBusy || evidenceBusy) return;
    evaluationBusy = true;
    appError = '';
    try {
      const refreshedCases = await loadCasesLatest();
      if (refreshedCases.length === 0) {
        appError = 'Capture at least one case before running captured practice.';
        return;
      }
      const runTarget = await target();
      results = await deps.runSet({
        suite: 'captured',
        entries: refreshedCases.map(cloneEvalEntry),
        targets: [runTarget],
        capturedFewShot: refreshedCases.map((testCase) => ({
          caseId: testCase.id,
          transcript: testCase.transcript,
          seed: cloneState(testCase.seed),
          expected: testCase.expected.map(cloneRawOp),
        })),
      });
    } catch (error) {
      appError = errorMessage(error);
    } finally {
      evaluationBusy = false;
    }
  }

  function recognitionHandlers(): RecognitionHandlers {
    return {
      onResult(text) {
        listening = false;
        voiceStatus = `Heard: ${text}`;
        void submit(text);
      },
      onError(error) {
        listening = false;
        voiceStatus = `Voice input failed: ${error}`;
      },
      onEnd() {
        listening = false;
        if (voiceStatus === 'Listening…') voiceStatus = 'Voice input ended.';
      },
    };
  }

  function toggleVoice(): void {
    if (listening) {
      listening = false;
      voiceStatus = 'Voice input stopped.';
      try {
        recognizer?.stop();
      } catch (error) {
        voiceStatus = `Voice input failed: ${errorMessage(error)}`;
      }
      return;
    }

    recognizer ??= deps.createRecognizer(recognitionHandlers());
    listening = true;
    voiceStatus = 'Listening…';
    try {
      recognizer.start();
    } catch (error) {
      listening = false;
      voiceStatus = `Voice input failed: ${errorMessage(error)}`;
    }
  }

  function stageStep(step: DemoStep): void {
    appError = '';
    controller.stageRecorded(step);
  }

  function stageChip(caseId: string): void {
    replayQueue = [];
    const testCase = GOLDEN_CASES.find((candidate) => candidate.id === caseId);
    if (!testCase) {
      appError = `Recorded case not found: ${caseId}`;
      return;
    }

    try {
      stageStep({
        id: testCase.id,
        atMs: 0,
        label: testCase.transcript,
        messages: [
          { role: 'user', content: testCase.transcript },
          { role: 'assistant', content: 'Prepared the recorded calendar change.' },
        ],
        ops: expectedResolved(controller.sandbox.snapshot(), testCase),
      });
    } catch (error) {
      appError = errorMessage(error);
    }
  }

  function playRecorded(): void {
    replayQueue = recordedDemo();
    advanceReplay();
  }

  function advanceReplay(): void {
    try {
      while (replayQueue.length > 0) {
        const next = replayQueue.shift();
        if (!next) return;
        stageStep(next);
        if (controllerView.pendingOps.length > 0) return;
      }
    } catch (error) {
      replayQueue = [];
      appError = errorMessage(error);
    }
  }

  function applyPending(): void {
    controller.applyPending();
    advanceReplay();
  }

  function cancelPending(): void {
    replayQueue = [];
    controller.cancelPending();
  }

  function exportCalendar(): void {
    appError = '';
    try {
      deps.downloadIcs(
        controller.sandbox.snapshot(),
        `plan-a-way-${anchorDate}.ics`,
        {
          calendarId: deps.calendarId,
          now: () => new Date(deps.now()),
        },
      );
    } catch (error) {
      appError = errorMessage(error);
    }
  }

  function handleHistory(event: KeyboardEvent): void {
    const action = calendarHistoryAction(event);
    if (action) {
      event.preventDefault();
      if (planningLocked) return;
      if (action === 'undo') controller.undo();
      else controller.redo();
      return;
    }

    const surface = appSurfaceShortcut(event);
    if (surface) {
      event.preventDefault();
      selectSurface(surface);
    }
  }

  function selectSurface(surface: Surface): void {
    if (previewPending && surface !== 'calendar') return;
    activeSurface = surface;
  }

  // Direct manipulation: dragging a card commits a move straight to the sandbox
  // op-log (keyless, no confirm), undoable via Ctrl/⌘+Z. Disabled while a pending
  // LLM preview is awaiting confirmation or planning is busy.
  function moveCalendarEvent(detail: { id: string; date: string; hour: number }): void {
    if (planningLocked || controllerView.pendingOps.length > 0) return;
    const target = sandboxState.events.find((event) => event.id === detail.id);
    if (!target || target.kind === 'note') return;
    controller.sandbox.commit([moveEventToSlot(target, detail.date, detail.hour)]);
  }

  onMount(() => {
    deps.applyTheme(prefs.theme);
    loadModels(prefs.providerId, false);
    if (typeof matchMedia === 'function') {
      mediaQuery = matchMedia('(prefers-color-scheme: dark)');
      mediaQuery.addEventListener('change', onSystemThemeChange);
    }

    void refreshEvidence().catch((error) => {
      appError = errorMessage(error);
    });
    try {
      void navigator.storage?.persist?.().catch(() => undefined);
    } catch {
      // Storage durability is best-effort and must never prevent mounting.
    }
  });

  function onSystemThemeChange(): void {
    if (prefs.theme === 'system') deps.applyTheme('system');
  }

  onDestroy(() => {
    const activeRecognizer = recognizer;
    recognizer = null;
    listening = false;
    try {
      activeRecognizer?.stop();
    } catch {
      // Teardown must continue even when the browser voice API fails.
    } finally {
      mediaQuery?.removeEventListener('change', onSystemThemeChange);
      modelCatalogController.dispose();
      unsubscribeController();
      unsubscribeSandbox();
    }
  });
</script>

<svelte:window onkeydown={handleHistory} />

<AppShell>
  <div class="surface" slot="calendar">
    <header class="app-toolbar">
      <nav class="surface-nav" aria-label="Planner sections">
        <button
          type="button"
          aria-pressed={activeSurface === 'calendar'}
          onclick={() => selectSurface('calendar')}
        >Calendar</button>
        <button
          type="button"
          disabled={previewPending}
          aria-pressed={activeSurface === 'evals'}
          onclick={() => selectSurface('evals')}
        >Evals</button>
        <button
          type="button"
          disabled={previewPending}
          aria-pressed={activeSurface === 'settings'}
          onclick={() => selectSurface('settings')}
        >Settings</button>
      </nav>

      {#if activeSurface === 'calendar'}
        <div class="calendar-actions">
          <CalendarNavigator
            {anchorDate}
            view={calendarView}
            today={todayDate}
            disabled={planningLocked}
            on:change={(event) => { anchorDate = event.detail; }}
          />
          <div class="view-switch" role="group" aria-label="Calendar view">
            <button
              type="button"
              aria-pressed={calendarView === 'day'}
              onclick={() => { calendarView = 'day'; }}
            >Day</button>
            <button
              type="button"
              aria-pressed={calendarView === 'week'}
              onclick={() => { calendarView = 'week'; }}
            >Week</button>
          </div>
          <button type="button" onclick={exportCalendar}>Export calendar</button>
        </div>
      {:else if activeSurface === 'settings'}
        <ThemeToggle theme={prefs.theme} on:change={(event) => changeTheme(event.detail)} />
      {/if}
    </header>

    {#if appError || controllerView.error}
      <p class="app-error" role="alert">{appError || controllerView.error}</p>
    {/if}

    {#if activeSurface === 'calendar'}
      <section class="calendar-surface" aria-label="Sandbox calendar">
        <div class="calendar-stack">
          <div class="calendar-layer">
            <CalendarView
              events={sandboxState.events}
              view={calendarView}
              {anchorDate}
              editable={!planningLocked && controllerView.pendingOps.length === 0}
              ghostOps={controllerView.pendingOps.length > 0
                ? controllerView.pendingOps
                : null}
              on:move={(event) => moveCalendarEvent(event.detail)}
            />
          </div>
          {#if controllerView.pendingOps.length > 0}
            <div class="dialog-layer">
              <ConfirmDialog
                open
                ops={controllerView.pendingOps}
                conflicts={controllerView.pendingConflicts}
                on:apply={applyPending}
                on:cancel={cancelPending}
              />
            </div>
          {/if}
        </div>
      </section>
    {:else if activeSurface === 'settings'}
      <div class="scroll-surface">
        <SettingsPane
          {prefs}
          catalog={catalogs[prefs.providerId]}
          on:providerChange={(event) => onProviderChange(event.detail)}
          on:modelChange={(event) => onModelChange(event.detail)}
          on:preferencesChange={(event) => onPreferencesChange(event.detail)}
          on:keySaved={(event) => onKeySaved(event.detail)}
          on:keyCleared={(event) => onKeyCleared(event.detail)}
          on:refreshModels={(event) => refreshModels(event.detail)}
        />
      </div>
    {:else}
      <div class="scroll-surface">
        <EvalsPane
          {traces}
          {cases}
          lastTrace={controllerView.lastTrace}
          {results}
          {capture}
          injectedCount={controllerView.lastTrace?.fewShotCount ?? 0}
          busy={evaluationBusy || evidenceBusy}
          runDisabled={catalogs[prefs.providerId].selectedModel === null}
          runDisabledReason={catalogs[prefs.providerId].selectedModel === null
            ? `No compatible planner model is available for ${prefs.providerId}.`
            : ''}
          on:saveCase={(event) => void persistCase(event.detail)}
          on:deleteCase={(event) => void removeCase(event.detail)}
          on:runGolden={() => void runGolden()}
          on:runCaptured={() => void runCaptured()}
          on:importCases={(event) => void importEvalCases(event.detail)}
        />
      </div>
    {/if}
  </div>

  <ChatPane
    slot="chat"
    messages={controllerView.messages}
    disabled={planningDisabled}
    {listening}
    {voiceStatus}
    on:send={(event) => void submit(event.detail)}
    on:dislike={(event) => dislike(event.detail.index)}
    on:mic={toggleVoice}
  >
    <div class="chat-coach" slot="empty" aria-label="Getting started">
      <div class="coach-intro">
        <span class="avatar" aria-hidden="true">✦</span>
        <p>What would make today feel lighter?</p>
      </div>
      <p class="coach-key">
        Plan with your own model —
        <button type="button" class="coach-link" onclick={() => selectSurface('settings')}>add your key in Settings</button>.
        Nothing here touches a real calendar.
      </p>
      <div class="coach-demo">
        <p class="coach-demo-label">Or try an example — no key needed:</p>
        <div class="coach-chips" aria-label="Recorded planning examples">
          {#each DEMO_CHIPS as chip (chip.caseId)}
            <button
              type="button"
              class="coach-chip"
              disabled={planningLocked}
              onclick={() => stageChip(chip.caseId)}
            >{chip.label}</button>
          {/each}
        </div>
        <button
          type="button"
          class="coach-play"
          disabled={planningLocked}
          onclick={playRecorded}
        ><span aria-hidden="true">▸</span> Play recorded demo</button>
      </div>
    </div>
  </ChatPane>
</AppShell>

<style>
  .surface,
  .calendar-surface,
  .calendar-stack,
  .calendar-layer {
    min-width: 0;
    min-height: 0;
  }

  .surface {
    display: flex;
    height: 100%;
    flex-direction: column;
    overflow: hidden;
  }

  .app-toolbar,
  .surface-nav,
  .calendar-actions,
  .view-switch {
    display: flex;
    align-items: center;
  }

  .app-toolbar {
    flex: 0 0 auto;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.55rem;
    padding: 0.62rem 0.72rem;
    border-bottom: 1px solid var(--border);
    background: var(--surface);
  }

  .surface-nav,
  .view-switch {
    gap: 0.15rem;
    padding: 0.18rem;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface-raised);
  }

  .calendar-actions {
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.45rem;
  }

  .app-toolbar button {
    min-height: 1.85rem;
    padding: 0.3rem 0.58rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text-soft);
    cursor: pointer;
    font-size: 0.66rem;
    font-weight: 630;
  }

  .surface-nav button,
  .view-switch button {
    border-color: transparent;
    background: transparent;
  }

  .app-toolbar button[aria-pressed='true'] {
    background: var(--text);
    color: var(--bg);
  }

  .app-toolbar button:hover {
    border-color: var(--border-strong);
    background: var(--surface-hover);
    color: var(--text);
  }

  .calendar-surface {
    display: grid;
    flex: 1 1 auto;
    grid-template-rows: minmax(0, 1fr);
  }

  .chat-coach {
    display: flex;
    flex-direction: column;
    gap: 0.85rem;
    padding: 0.35rem 0.15rem;
  }

  .coach-intro {
    display: flex;
    align-items: flex-start;
    gap: 0.55rem;
    color: var(--text-soft);
  }

  .coach-intro .avatar {
    display: grid;
    width: 1.35rem;
    height: 1.35rem;
    flex: 0 0 auto;
    place-items: center;
    border: 1px solid var(--accent-border);
    border-radius: var(--radius-sm);
    background: var(--accent-soft);
    color: var(--accent);
    font-size: 0.7rem;
  }

  .coach-intro p {
    margin: 0;
    font-size: 0.86rem;
    font-weight: 600;
    line-height: 1.4;
    color: var(--text);
  }

  .coach-key {
    margin: 0;
    color: var(--text-muted);
    font-size: 0.72rem;
    line-height: 1.5;
  }

  .coach-link {
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--accent);
    cursor: pointer;
    font: inherit;
    font-weight: 640;
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .coach-demo {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 0.45rem;
    padding-top: 0.7rem;
    border-top: 1px solid var(--border);
  }

  .coach-demo-label {
    margin: 0;
    color: var(--text-muted);
    font-size: 0.64rem;
    letter-spacing: 0.02em;
    text-transform: uppercase;
  }

  .coach-chips {
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    gap: 0.35rem;
  }

  .coach-chip,
  .coach-play {
    min-height: 1.85rem;
    padding: 0.3rem 0.58rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text-soft);
    cursor: pointer;
    font-size: 0.66rem;
    font-weight: 630;
    text-align: left;
  }

  .coach-play {
    align-self: flex-start;
    margin-top: 0.15rem;
  }

  .coach-chip:hover,
  .coach-play:hover {
    border-color: var(--border-strong);
    background: var(--surface-hover);
    color: var(--text);
  }

  .coach-chip:disabled,
  .coach-play:disabled {
    cursor: wait;
    opacity: 0.5;
  }

  .calendar-stack {
    display: grid;
    overflow: hidden;
  }

  .calendar-layer,
  .dialog-layer {
    grid-area: 1 / 1;
  }

  .dialog-layer {
    z-index: 2;
    display: grid;
    min-width: 0;
    min-height: 0;
    place-items: center;
    padding: 0.75rem;
    overflow: auto;
    background: color-mix(in srgb, var(--bg) 74%, transparent);
  }

  .scroll-surface {
    min-height: 0;
    flex: 1 1 auto;
    padding: 0.8rem;
    overflow: auto;
    overscroll-behavior: contain;
  }

  .app-error {
    margin: 0;
    padding: 0.55rem 0.75rem;
    border-bottom: 1px solid var(--danger);
    background: var(--danger-soft);
    color: var(--danger);
    font-size: 0.68rem;
    line-height: 1.4;
  }

  @media (max-width: 640px) {
    .app-toolbar {
      align-items: stretch;
      flex-direction: column;
    }

    .surface-nav,
    .calendar-actions,
    .view-switch {
      width: 100%;
    }

    .surface-nav button,
    .view-switch button {
      flex: 1 1 0;
    }

    .calendar-actions > button {
      flex: 1 1 auto;
    }

    .dialog-layer {
      place-items: end center;
      padding: 0.45rem;
    }
  }

  @media (max-width: 640px) and (max-height: 600px) {
    .view-switch {
      width: auto;
    }
  }
</style>
