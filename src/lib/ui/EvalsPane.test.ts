// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {
  fireEvent,
  render,
  waitFor,
  within,
} from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  EvalCapture,
  EvalCase,
  EvalExecutionSnapshot,
  RunResult,
  SaveCaseIntent,
  StoredTrace,
} from '../evals/types';
import { exportCasesJson } from '../evals/io';
import EvalsPane from './EvalsPane.svelte';
import evalsPaneSource from './EvalsPane.svelte?raw';

function capture(): EvalCapture {
  return {
    transcript: 'Move the weekly review',
    messages: [
      { role: 'user', content: 'Move the weekly review' },
      { role: 'assistant', content: '{"ops":[]}' },
      { role: 'user', content: 'No, move it to eleven' },
    ],
    seed: {
      events: [
        {
          id: 'review',
          kind: 'event',
          title: 'Weekly review',
          start: '2026-07-18T09:00:00',
          end: '2026-07-18T09:30:00',
        },
      ],
    },
    produced: [
      {
        op: 'move_event',
        target: 'weekly review',
        start: '2026-07-18T11:00:00',
        end: '2026-07-18T11:30:00',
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
    note: 'corrected after dislike',
    createdAt: '2026-07-18T10:00:00.000Z',
  };
}

function trace(overrides: Partial<StoredTrace> = {}): StoredTrace {
  return {
    id: 'trace-1',
    providerId: 'openai',
    model: 'gpt-4o',
    createdAt: '2026-07-18T10:01:00.000Z',
    request: {
      system: 'FINAL SYSTEM PROMPT',
      body: {
        model: 'gpt-4o',
        response_format: { type: 'json_schema', name: 'calendar_ops' },
      },
    },
    system: 'FINAL SYSTEM PROMPT',
    raw: 'FINAL RAW RESPONSE',
    rawOps: [],
    resolved: [],
    shapeErrors: [],
    resolveErrors: [],
    conflicts: [],
    usage: { inputTokens: 120, outputTokens: 10 },
    latencyMs: 42,
    repaired: true,
    fewShotCount: 3,
    ...overrides,
  };
}

function execution(
  overrides: Partial<EvalExecutionSnapshot> = {},
): EvalExecutionSnapshot {
  return {
    evalContractVersion: 'eval-contract-2026-07-18.1',
    runStartedAt: '2026-07-18T12:00:00.000Z',
    providerId: 'openai',
    modelId: 'gpt-4o',
    providerRevision: 'unknown',
    movingAliasCaveat: 'The provider supplied no immutable revision; this model ID may be a moving alias.',
    catalog: {
      source: 'live',
      fetchedAt: '2026-07-18T11:59:00.000Z',
      stale: false,
      accountVerified: true,
    },
    policy: {
      version: 'model-policy-2026-07-18.1',
      asOf: '2026-07-18',
      hash: 'policy-source-hash',
      entry: {
        id: 'gpt-4o',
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
      modelId: 'gpt-4o',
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
      endpoint: 'v1/chat/completions',
      apiRevision: 'v1',
      behaviorHeaders: {},
      responseFormat: 'json_schema',
      maxOutputTokens: 'provider-default/unknown',
      temperature: 'provider-default/unknown',
      topP: 'provider-default/unknown',
      reasoning: 'provider-default/unknown',
      seed: 'unsupported',
    },
    promptHash: 'prompt-source-hash',
    operationSchemaHash: 'schema-source-hash',
    appBuildId: 'local-uncommitted:tree-source-hash',
    sourceSnapshotId: 'source-tree-source-hash',
    nondeterminismCaveat: 'This is one stochastic model pass; results may vary between runs.',
    ...overrides,
  };
}

function result(overrides: Partial<RunResult> = {}): RunResult {
  return {
    suite: 'golden',
    caseId: 'case-1',
    providerId: 'openai',
    model: 'gpt-4o',
    execution: execution(),
    passed: true,
    rawOps: [],
    resolved: [],
    expectedResolved: [],
    latencyMs: 42,
    usage: { inputTokens: 120, outputTokens: 10 },
    estimatedCostUsd: 0.001,
    trace: {
      repaired: false,
      capturedAt: '2026-07-18T12:00:01.000Z',
      attempts: [{
        attempt: 1,
        status: 'completed',
        request: { system: 'EVAL SYSTEM', body: { model: 'gpt-4o' } },
        rawResponse: 'EVAL RAW RESPONSE',
        usage: { inputTokens: 120, outputTokens: 10 },
        latencyMs: 42,
      }],
    },
    telemetryStatus: 'complete',
    fewShotCount: 0,
    ...overrides,
  };
}

function fileWithText(name: string, text: string): File {
  const file = new File([text], name, { type: 'application/json' });
  Object.defineProperty(file, 'text', {
    configurable: true,
    value: async () => text,
  });
  return file;
}

function fileWithReadError(name: string, message: string): File {
  const file = new File(['unreadable'], name, { type: 'application/json' });
  Object.defineProperty(file, 'text', {
    configurable: true,
    value: async () => {
      throw new Error(message);
    },
  });
  return file;
}

function deferredFile(name: string) {
  let resolveText!: (text: string) => void;
  let rejectText!: (error: Error) => void;
  const settled = new Promise<string>((resolve, reject) => {
    resolveText = resolve;
    rejectText = reject;
  });
  const file = new File(['pending'], name, { type: 'application/json' });
  Object.defineProperty(file, 'text', {
    configurable: true,
    value: vi.fn(() => settled),
  });
  return { file, resolveText, rejectText, settled };
}

function markFileSelected(input: HTMLInputElement, filename: string): void {
  Object.defineProperty(input, 'value', {
    configurable: true,
    writable: true,
    value: `C:\\fakepath\\${filename}`,
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('EvalsPane capture', () => {
  it('prefills real produced ops and emits the exact validated save intent', async () => {
    const source = capture();
    const saved: SaveCaseIntent[] = [];
    const { getByRole } = render(EvalsPane, {
      props: { capture: source },
      events: {
        saveCase: (event: CustomEvent<SaveCaseIntent>) => saved.push(event.detail),
      },
    });
    const expectedJson = getByRole('textbox', {
      name: 'Expected operations JSON',
    });

    expect(expectedJson).toHaveValue(JSON.stringify(source.produced, null, 2));
    await fireEvent.input(getByRole('textbox', { name: 'Capture note' }), {
      target: { value: '  use the corrected time  ' },
    });
    await fireEvent.click(getByRole('button', { name: 'Save captured case' }));

    expect(saved).toEqual([
      {
        transcript: source.transcript,
        messages: source.messages,
        seed: source.seed,
        expected: source.produced,
        note: 'use the corrected time',
      },
    ]);
  });

  it('offers no save action without a real capture', () => {
    const { queryByRole, getByText } = render(EvalsPane);

    expect(queryByRole('button', { name: 'Save captured case' })).toBeNull();
    expect(getByText(/dislike a result to capture its real turn context/i)).toBeTruthy();
  });

  it.each([
    ['malformed JSON', 'not-json', /valid JSON/i],
    [
      'RawOp shape',
      JSON.stringify([{ op: 'block_time', label: 'missing times' }]),
      /shape #0.*requires string label, start, and end/is,
    ],
    [
      'unresolved reference',
      JSON.stringify([{ op: 'delete_event', target: 'missing event' }]),
      /resolve #0.*no event matches/is,
    ],
    [
      'semantic conflict',
      JSON.stringify([
        {
          op: 'block_time',
          label: 'overlap',
          start: '2026-07-18T09:15:00',
          end: '2026-07-18T10:00:00',
        },
      ]),
      /conflict #0.*overlap/is,
    ],
    [
      'impossible note anchor time',
      JSON.stringify([
        {
          op: 'add_note',
          text: 'Impossible date',
          anchor: { relation: 'at', time: '2026-02-30T09:00:00' },
        },
      ]),
      /expected #0.*add_note.*anchor\.time.*valid local timestamp/is,
    ],
  ])('shows inline %s diagnostics and emits no save', async (_label, draft, pattern) => {
    const saved: SaveCaseIntent[] = [];
    const { getByRole } = render(EvalsPane, {
      props: { capture: capture() },
      events: {
        saveCase: (event: CustomEvent<SaveCaseIntent>) => saved.push(event.detail),
      },
    });

    await fireEvent.input(
      getByRole('textbox', { name: 'Expected operations JSON' }),
      { target: { value: draft } },
    );
    await fireEvent.click(getByRole('button', { name: 'Save captured case' }));

    expect(getByRole('alert')).toHaveTextContent(pattern);
    expect(saved).toEqual([]);
  });
});

describe('EvalsPane controlled intents', () => {
  it('imports a complete versioned export pasted into the local draft', async () => {
    const imported: EvalCase[][] = [];
    const testCase = savedCase();
    const raw = exportCasesJson([testCase]);
    const { getByRole, getByText } = render(EvalsPane, {
      events: {
        importCases: (event: CustomEvent<EvalCase[]>) => imported.push(event.detail),
      },
    });

    await fireEvent.click(getByText('Import cases'));
    const draft = getByRole('textbox', { name: 'Eval cases JSON' });
    await fireEvent.input(draft, { target: { value: raw } });
    await fireEvent.click(getByRole('button', { name: 'Validate and import' }));

    expect(imported).toEqual([[testCase]]);
    expect(draft).toHaveValue(raw);
  });

  it('dispatches an explicit empty versioned export', async () => {
    const imported: EvalCase[][] = [];
    const { getByRole, getByText } = render(EvalsPane, {
      events: {
        importCases: (event: CustomEvent<EvalCase[]>) => imported.push(event.detail),
      },
    });

    await fireEvent.click(getByText('Import cases'));
    await fireEvent.input(getByRole('textbox', { name: 'Eval cases JSON' }), {
      target: { value: exportCasesJson([]) },
    });
    await fireEvent.click(getByRole('button', { name: 'Validate and import' }));

    expect(imported).toEqual([[]]);
  });

  it.each([
    [
      'blank',
      '   ',
      /paste or choose a versioned eval JSON export/i,
    ],
    ['malformed', '{broken', /valid JSON/i],
    [
      'semantic-invalid',
      JSON.stringify({
        version: 1,
        cases: [{
          ...savedCase('invalid'),
          expected: [{ op: 'delete_event', target: 'missing event' }],
        }],
      }),
      /case #0.*resolve #0/is,
    ],
  ])('rejects a %s pasted import without emitting', async (_label, raw, pattern) => {
    const imported: EvalCase[][] = [];
    const { getByRole, getByText } = render(EvalsPane, {
      events: {
        importCases: (event: CustomEvent<EvalCase[]>) => imported.push(event.detail),
      },
    });

    await fireEvent.click(getByText('Import cases'));
    await fireEvent.input(getByRole('textbox', { name: 'Eval cases JSON' }), {
      target: { value: raw },
    });
    await fireEvent.click(getByRole('button', { name: 'Validate and import' }));

    expect(getByRole('alert', { name: 'Import or export errors' })).toHaveTextContent(pattern);
    expect(imported).toEqual([]);
  });

  it('uses the same versioned import behavior for a chosen JSON file', async () => {
    const imported: EvalCase[][] = [];
    const testCase = savedCase('file-case');
    const raw = exportCasesJson([testCase]);
    const { getByLabelText, getByRole, getByText } = render(EvalsPane, {
      events: {
        importCases: (event: CustomEvent<EvalCase[]>) => imported.push(event.detail),
      },
    });

    await fireEvent.click(getByText('Import cases'));
    expect(getByText('Choose JSON file')).toBeTruthy();
    const input = getByLabelText('Choose JSON file', { exact: true }) as HTMLInputElement;
    markFileSelected(input, 'cases.json');
    await fireEvent.change(input, {
      target: { files: [fileWithText('cases.json', raw)] },
    });

    await waitFor(() => expect(imported).toEqual([[testCase]]));
    expect(getByRole('textbox', { name: 'Eval cases JSON' })).toHaveValue(raw);
    expect(input).toHaveValue('');
  });

  it('shows file read errors and emits no import', async () => {
    const imported: EvalCase[][] = [];
    const { getByLabelText, getByRole, getByText } = render(EvalsPane, {
      events: {
        importCases: (event: CustomEvent<EvalCase[]>) => imported.push(event.detail),
      },
    });

    await fireEvent.click(getByText('Import cases'));
    const input = getByLabelText('Choose JSON file', { exact: true }) as HTMLInputElement;
    markFileSelected(input, 'unreadable.json');
    await fireEvent.change(input, {
      target: { files: [fileWithReadError('unreadable.json', 'file read failed')] },
    });

    await waitFor(() => expect(
      getByRole('alert', { name: 'Import or export errors' }),
    ).toHaveTextContent('file read failed'));
    expect(imported).toEqual([]);
    expect(input).toHaveValue('');
  });

  it('clears only the import draft and diagnostics', async () => {
    const testCase = savedCase();
    const imported: EvalCase[][] = [];
    const { getByRole, getByText, queryByRole } = render(EvalsPane, {
      props: { cases: [testCase] },
      events: {
        importCases: (event: CustomEvent<EvalCase[]>) => imported.push(event.detail),
      },
    });

    await fireEvent.click(getByText('Import cases'));
    const draft = getByRole('textbox', { name: 'Eval cases JSON' });
    await fireEvent.input(draft, { target: { value: '{broken' } });
    await fireEvent.click(getByRole('button', { name: 'Validate and import' }));
    expect(getByRole('alert', { name: 'Import or export errors' })).toBeTruthy();

    await fireEvent.click(getByRole('button', { name: 'Clear' }));

    expect(draft).toHaveValue('');
    expect(queryByRole('alert', { name: 'Import or export errors' })).toBeNull();
    expect(getByRole('heading', { name: 'Captured practice set (1)' })).toBeTruthy();
    expect(getByText(testCase.transcript)).toBeTruthy();
    expect(imported).toEqual([]);
  });

  it('aligns file naming and exposes focus and disabled wrapper behavior', async () => {
    const { getByLabelText, getByText, rerender } = render(EvalsPane);
    await fireEvent.click(getByText('Import cases'));
    const input = getByLabelText('Choose JSON file', { exact: true }) as HTMLInputElement;
    const wrapper = input.closest('label');

    expect(input).toHaveAccessibleName('Choose JSON file');
    input.focus();
    expect(input).toHaveFocus();
    expect(wrapper).toHaveTextContent('Choose JSON file');
    expect(wrapper).toHaveAttribute('aria-disabled', 'false');
    expect(wrapper).not.toHaveClass('disabled');

    await rerender({ busy: true });
    expect(input).toBeDisabled();
    expect(wrapper).toHaveAttribute('aria-disabled', 'true');
    expect(wrapper).toHaveClass('disabled');
  });

  it('keeps only the newest out-of-order file read', async () => {
    const imported: EvalCase[][] = [];
    const firstCase = savedCase('first');
    const secondCase = savedCase('second');
    const firstRaw = exportCasesJson([firstCase]);
    const secondRaw = exportCasesJson([secondCase]);
    const first = deferredFile('first.json');
    const second = deferredFile('second.json');
    const { getByLabelText, getByRole, getByText } = render(EvalsPane, {
      events: {
        importCases: (event: CustomEvent<EvalCase[]>) => imported.push(event.detail),
      },
    });
    await fireEvent.click(getByText('Import cases'));
    const input = getByLabelText('Choose JSON file', { exact: true }) as HTMLInputElement;

    markFileSelected(input, 'first.json');
    await fireEvent.change(input, { target: { files: [first.file] } });
    markFileSelected(input, 'second.json');
    await fireEvent.change(input, { target: { files: [second.file] } });
    second.resolveText(secondRaw);
    await second.settled;
    await waitFor(() => expect(imported).toEqual([[secondCase]]));
    first.resolveText(firstRaw);
    await first.settled;
    await tick();

    expect(imported).toEqual([[secondCase]]);
    expect(getByRole('textbox', { name: 'Eval cases JSON' })).toHaveValue(secondRaw);
  });

  it('invalidates a pending file read when Clear is used', async () => {
    const imported: EvalCase[][] = [];
    const pending = deferredFile('pending.json');
    const { getByLabelText, getByRole, getByText, queryByRole } = render(EvalsPane, {
      events: {
        importCases: (event: CustomEvent<EvalCase[]>) => imported.push(event.detail),
      },
    });
    await fireEvent.click(getByText('Import cases'));
    const input = getByLabelText('Choose JSON file', { exact: true }) as HTMLInputElement;
    markFileSelected(input, 'pending.json');
    await fireEvent.change(input, { target: { files: [pending.file] } });

    await fireEvent.click(getByRole('button', { name: 'Clear' }));
    pending.resolveText(exportCasesJson([savedCase('stale')]));
    await pending.settled;
    await tick();

    expect(getByRole('textbox', { name: 'Eval cases JSON' })).toHaveValue('');
    expect(queryByRole('alert', { name: 'Import or export errors' })).toBeNull();
    expect(imported).toEqual([]);
  });

  it('invalidates a pending file read when busy changes', async () => {
    const imported: EvalCase[][] = [];
    const pending = deferredFile('pending.json');
    const { getByLabelText, getByRole, getByText, rerender } = render(EvalsPane, {
      events: {
        importCases: (event: CustomEvent<EvalCase[]>) => imported.push(event.detail),
      },
    });
    await fireEvent.click(getByText('Import cases'));
    const input = getByLabelText('Choose JSON file', { exact: true }) as HTMLInputElement;
    markFileSelected(input, 'pending.json');
    await fireEvent.change(input, { target: { files: [pending.file] } });

    await rerender({ busy: true });
    pending.resolveText(exportCasesJson([savedCase('stale')]));
    await pending.settled;
    await tick();

    expect(getByRole('textbox', { name: 'Eval cases JSON' })).toHaveValue('');
    expect(imported).toEqual([]);
  });

  it('requires a captured case before enabling captured practice', async () => {
    const { getByRole, getByText, rerender } = render(EvalsPane);
    const captured = getByRole('button', { name: 'Run captured practice' });

    expect(captured).toBeDisabled();
    expect(captured).toHaveAttribute('aria-describedby', 'captured-run-help');
    expect(getByText(/capture or import a case to run captured practice/i)).toBeTruthy();

    await rerender({ cases: [savedCase()] });
    expect(captured).toBeEnabled();

    await rerender({ cases: [savedCase()], busy: true });
    expect(captured).toBeDisabled();
  });

  it('disables only live model runs when no compatible target is available', () => {
    const testCase = savedCase();
    const { getByRole } = render(EvalsPane, {
      props: {
        cases: [testCase],
        runDisabled: true,
        runDisabledReason: 'No compatible planner model is available for openai.',
      },
    });

    expect(getByRole('button', { name: 'Run golden benchmark' })).toBeDisabled();
    expect(getByRole('button', { name: 'Run captured practice' })).toBeDisabled();
    expect(getByRole('status', { name: 'Model runs unavailable' }))
      .toHaveTextContent('No compatible planner model is available for openai.');
    expect(getByRole('button', { name: 'Delete case case-1' })).toBeEnabled();
    expect(getByRole('button', { name: 'Export eval cases JSON' })).toBeEnabled();
  });

  it('marks the workspace busy and disables delete and export controls', async () => {
    const testCase = savedCase();
    const { getByRole, rerender } = render(EvalsPane, {
      props: { cases: [testCase], busy: true },
    });
    const workspace = getByRole('region', { name: 'Evaluation workspace' });
    const remove = getByRole('button', { name: 'Delete case case-1' });
    const exportButton = getByRole('button', { name: 'Export eval cases JSON' });
    const busyStatus = getByRole('status', { name: 'Workspace update in progress' });

    expect(workspace).toHaveAttribute('aria-busy', 'true');
    expect(busyStatus).toHaveTextContent('Workspace update in progress…');
    expect(remove).toBeDisabled();
    expect(exportButton).toBeDisabled();

    await rerender({ cases: [testCase], busy: false });
    expect(workspace).toHaveAttribute('aria-busy', 'false');
    expect(remove).toBeEnabled();
    expect(exportButton).toBeEnabled();
  });

  it('emits distinct delete, golden, captured, and valid-import events', async () => {
    const deleted: string[] = [];
    const imported: EvalCase[][] = [];
    let goldenRuns = 0;
    let capturedRuns = 0;
    const testCase = savedCase();
    const { getByLabelText, getByRole, getByText } = render(EvalsPane, {
      props: { cases: [testCase] },
      events: {
        deleteCase: (event: CustomEvent<string>) => deleted.push(event.detail),
        runGolden: () => { goldenRuns += 1; },
        runCaptured: () => { capturedRuns += 1; },
        importCases: (event: CustomEvent<EvalCase[]>) => imported.push(event.detail),
      },
    });

    await fireEvent.click(getByRole('button', { name: 'Run golden benchmark' }));
    await fireEvent.click(getByRole('button', { name: 'Run captured practice' }));
    await fireEvent.click(getByRole('button', { name: 'Delete case case-1' }));
    const file = fileWithText('valid.json', exportCasesJson([testCase]));
    await fireEvent.click(getByText('Import cases'));
    await fireEvent.change(getByLabelText('Choose JSON file', { exact: true }), {
      target: { files: [file] },
    });

    await waitFor(() => expect(imported).toEqual([[testCase]]));
    expect(deleted).toEqual(['case-1']);
    expect(goldenRuns).toBe(1);
    expect(capturedRuns).toBe(1);
  });

  it('announces malformed imports and emits no import', async () => {
    const imported: EvalCase[][] = [];
    const { getByLabelText, getByRole, getByText } = render(EvalsPane, {
      events: {
        importCases: (event: CustomEvent<EvalCase[]>) => imported.push(event.detail),
      },
    });
    const file = fileWithText('broken.json', '{broken');

    await fireEvent.click(getByText('Import cases'));
    const input = getByLabelText('Choose JSON file', { exact: true }) as HTMLInputElement;
    markFileSelected(input, 'broken.json');
    await fireEvent.change(input, {
      target: { files: [file] },
    });

    await waitFor(() => expect(getByRole('alert')).toHaveTextContent(/valid JSON/i));
    expect(imported).toEqual([]);
    expect(input).toHaveValue('');
  });

  it('exports through a versioned JSON blob and revokes its URL', async () => {
    const createObjectURL = vi.fn(() => 'blob:cases');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const { getByRole } = render(EvalsPane, {
      props: { cases: [savedCase()] },
    });

    await fireEvent.click(getByRole('button', { name: 'Export eval cases JSON' }));

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:cases');
  });
});

describe('EvalsPane evidence and honesty', () => {
  it('discloses frozen target, price, generation, source, and ordered attempt evidence per row', async () => {
    const row = result();
    const { getByRole, getByText } = render(EvalsPane, {
      props: { results: [row] },
    });

    await fireEvent.click(getByText('Run evidence'));
    const disclosure = getByText('Run evidence').closest('details');
    expect(disclosure).not.toBeNull();
    const evidence = within(disclosure as HTMLElement);

    expect(evidence.getByText(/live.*account verified/i)).toBeTruthy();
    expect(disclosure).toHaveTextContent('model-policy-2026-07-18.1');
    expect(disclosure).toHaveTextContent('2026-07-18');
    expect(disclosure).toHaveTextContent('$1.000000 input / $6.000000 output per 1M tokens');
    expect(disclosure).toHaveTextContent('https://example.test/pricing');
    expect(disclosure).toHaveTextContent('Run started 2026-07-18T12:00:00.000Z');
    expect(disclosure).toHaveTextContent('Provider revision: unknown');
    expect(disclosure).toHaveTextContent(/moving alias/i);
    expect(disclosure).toHaveTextContent('v1/chat/completions');
    expect(disclosure).toHaveTextContent('json_schema');
    expect(disclosure).toHaveTextContent('prompt-source-hash');
    expect(disclosure).toHaveTextContent('schema-source-hash');
    expect(disclosure).toHaveTextContent('local-uncommitted:tree-source-hash');
    expect(disclosure).toHaveTextContent('source-tree-source-hash');
    expect(disclosure).toHaveTextContent('Telemetry: complete');
    expect(disclosure).toHaveTextContent('Repair: no');
    expect(disclosure).toHaveTextContent('Attempt 1 · completed');
    expect(disclosure).toHaveTextContent('EVAL SYSTEM');
    expect(disclosure).toHaveTextContent('gpt-4o');
    expect(disclosure).toHaveTextContent('EVAL RAW RESPONSE');
    expect(disclosure).toHaveTextContent(/one stochastic model pass/i);
    expect(getByRole('button', { name: 'Export run evidence JSON' })).toBeEnabled();
  });

  it.each([
    ['known-lower-bound', 'Known lower bound; at least one attempt lacks complete telemetry.'],
    ['unavailable', 'Telemetry unavailable.'],
  ] as const)('labels %s telemetry without fabricating completeness', async (status, copy) => {
    const row = result({
      telemetryStatus: status,
      ...(status === 'unavailable'
        ? { usage: undefined, estimatedCostUsd: undefined }
        : {}),
    });
    const { getByRole, getByText } = render(EvalsPane, { props: { results: [row] } });

    await fireEvent.click(getByText('Run evidence'));
    expect(getByText(copy)).toBeTruthy();
    const table = getByRole('table', { name: 'Evaluation run results' });
    if (status === 'known-lower-bound') {
      expect(table).toHaveTextContent('≥ 120 / 10');
      expect(table).toHaveTextContent('est. ≥$0.001000');
    }
  });

  it('enables result evidence export only when rows exist and revokes its URL', async () => {
    const createObjectURL = vi.fn(() => 'blob:run-evidence');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const { getByRole, rerender } = render(EvalsPane);
    const exportButton = getByRole('button', { name: 'Export run evidence JSON' });

    expect(exportButton).toBeDisabled();
    await rerender({ results: [result()] });
    expect(exportButton).toBeEnabled();
    await fireEvent.click(exportButton);

    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:run-evidence');
  });

  it('makes no aggregate ranking or unsupported comparative claim', () => {
    const { getByRole } = render(EvalsPane, { props: { results: [result()] } });
    const workspace = getByRole('region', { name: 'Evaluation workspace' });

    expect(workspace.textContent).not.toMatch(
      /\b(?:winner|best model|superior|superiority|significance|reliability)\b|\d+(?:\.\d+)?%/i,
    );
  });

  it('shows exact final request sections, injected count, and per-row evidence', () => {
    const lastTrace = trace();
    const earlierTrace = trace({
      id: 'trace-0',
      providerId: 'anthropic',
      model: 'claude-sonnet-4-5',
      createdAt: '2026-07-18T10:00:00.000Z',
      raw: '{"ops":[{"op":"delete_event","target":"missing"}]}',
      rawOps: [{ op: 'delete_event', target: 'missing' }],
      resolved: [],
      resolveErrors: [
        { index: 0, op: 'delete_event', message: 'no event matches "missing"' },
      ],
      repaired: false,
      fewShotCount: 0,
    });
    const results = [
      result(),
      result({
        suite: 'captured',
        caseId: 'case-2',
        providerId: 'anthropic',
        model: 'claude-opus-4-8',
        passed: false,
        latencyMs: 85,
        usage: undefined,
        estimatedCostUsd: undefined,
        fewShotCount: 2,
        error: 'reference mismatch',
      }),
    ];
    const { getByRole, getByText } = render(EvalsPane, {
      props: {
        traces: [earlierTrace, lastTrace],
        lastTrace,
        results,
        injectedCount: 3,
      },
    });

    expect(getByText('Cases injected this turn: 3')).toBeTruthy();
    expect(getByRole('region', { name: 'System prompt' })).toHaveTextContent(
      'FINAL SYSTEM PROMPT',
    );
    expect(getByRole('region', { name: 'Final request body' })).toHaveTextContent(
      'calendar_ops',
    );
    expect(getByRole('region', { name: 'Raw response' })).toHaveTextContent(
      'FINAL RAW RESPONSE',
    );
    expect(getByText('Stored traces: 2')).toBeTruthy();
    const storedEvidence = getByRole('list', { name: 'Stored planning traces' });
    expect(storedEvidence).toHaveTextContent('anthropic / claude-sonnet-4-5');
    expect(storedEvidence).toHaveTextContent('Raw operations');
    expect(storedEvidence).toHaveTextContent('delete_event');
    expect(storedEvidence).toHaveTextContent('Resolved operations');
    expect(storedEvidence).toHaveTextContent('Resolution errors');
    expect(storedEvidence).toHaveTextContent('no event matches');
    expect(storedEvidence).toHaveTextContent('Repair: no');
    expect(storedEvidence).toHaveTextContent('Injected: 0');

    const table = getByRole('table', { name: 'Evaluation run results' });
    expect(table).toHaveTextContent('golden');
    expect(table).toHaveTextContent('captured');
    expect(table).toHaveTextContent('gpt-4o');
    expect(table).toHaveTextContent('claude-opus-4-8');
    expect(table).toHaveTextContent('Pass');
    expect(table).toHaveTextContent('Fail');
    expect(table).toHaveTextContent('42 ms');
    expect(table).toHaveTextContent('120 / 10');
    expect(table).toHaveTextContent('est. $0.001000');
    expect(table).toHaveTextContent('reference mismatch');
    expect(table).toHaveTextContent('2');

    expect(getByText(/not an aggregate accuracy percentage/i)).toBeTruthy();
    expect(getByText(/golden benchmark injects zero examples/i)).toBeTruthy();
    expect(getByText(/captured practice may replay user-captured cases/i)).toBeTruthy();
    expect(getByText(/operation order.*reason.*emoji/i)).toBeTruthy();
    expect(getByText(/models are non-deterministic/i)).toBeTruthy();
    expect(
      getByText(/different valid optimization.*without being a product bug/i),
    ).toBeTruthy();
  });

  it('labels the legacy trace timestamp as the matrix run start', async () => {
    const { getByText, queryByText } = render(EvalsPane, {
      props: {
        results: [result({
          execution: execution({
            runStartedAt: '2026-07-18T12:00:01.000Z',
          }),
        })],
      },
    });

    await fireEvent.click(getByText('Run evidence'));

    expect(
      getByText('Matrix run started 2026-07-18T12:00:01.000Z'),
    ).toBeTruthy();
    expect(queryByText(/Trace captured/i)).toBeNull();
  });

  it('keeps layout intrinsic, accessible, and independent from providers/storage', () => {
    const styles = evalsPaneSource.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? '';

    expect(styles).not.toMatch(/position:\s*(?:absolute|fixed)/);
    expect(styles).not.toMatch(/--[\w-]*(?:height|width)/);
    expect(styles).not.toMatch(/calc\(\s*100(?:d)?vh/i);
    expect(styles).toMatch(/overflow-x:\s*auto/);
    expect(styles).toMatch(/@media\s*\(max-width:/);
    expect(styles).toMatch(
      /\.file-action:focus-within\s*\{[^}]*var\(--focus-ring\)/s,
    );
    expect(styles).toMatch(/\.file-action\.disabled\s*\{[^}]*cursor:\s*not-allowed/s);
    expect(evalsPaneSource).toMatch(/let importJson\s*=\s*['"]["']/);
    expect(evalsPaneSource).toMatch(/function parseImport\(raw:\s*string\)/);
    expect(evalsPaneSource).toMatch(/parseImport\(importJson\)/);
    expect(evalsPaneSource).not.toContain('Import eval cases JSON');
    expect(evalsPaneSource).not.toMatch(/GOLDEN_CASES/);
    expect(evalsPaneSource).not.toMatch(/from ['"].*storage/);
    expect(evalsPaneSource).not.toMatch(/from ['"].*providers/);
    expect(evalsPaneSource).not.toMatch(/API key/i);
  });
});
