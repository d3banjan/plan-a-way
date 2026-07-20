<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import { downloadJson, importCasesJson } from '../evals/io';
  import { downloadResultsJson } from '../evals/resultsIo';
  import type {
    EvalCapture,
    EvalCase,
    RunResult,
    SaveCaseIntent,
    StoredTrace,
  } from '../evals/types';
  import { validateEvalCaseDraft } from '../evals/validate';

  export let traces: StoredTrace[] = [];
  export let cases: EvalCase[] = [];
  export let lastTrace: StoredTrace | null = null;
  export let results: RunResult[] = [];
  export let capture: EvalCapture | null = null;
  export let injectedCount = 0;
  export let busy = false;
  export let runDisabled = false;
  export let runDisabledReason = '';

  const dispatch = createEventDispatcher<{
    saveCase: SaveCaseIntent;
    deleteCase: string;
    runGolden: void;
    runCaptured: void;
    importCases: EvalCase[];
  }>();

  let loadedCapture: EvalCapture | null = null;
  let expectedJson = '';
  let note = '';
  let importJson = '';
  let importReadGeneration = 0;
  let captureDiagnostics: string[] = [];
  let interchangeDiagnostics: string[] = [];

  $: if (busy) invalidateImportRead();

  $: if (capture !== loadedCapture) {
    loadedCapture = capture;
    expectedJson = capture ? JSON.stringify(capture.produced, null, 2) : '';
    note = '';
    captureDiagnostics = [];
  }

  function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  function saveDraft(): void {
    if (!capture) return;
    captureDiagnostics = [];

    let parsed: unknown;
    try {
      parsed = JSON.parse(expectedJson);
    } catch (error) {
      captureDiagnostics = [
        `Expected operations must be valid JSON: ${errorMessage(error)}`,
      ];
      return;
    }

    const trimmedNote = note.trim();
    const validation = validateEvalCaseDraft({
      transcript: capture.transcript,
      ...(capture.messages ? { messages: capture.messages } : {}),
      seed: capture.seed,
      expected: parsed,
      ...(trimmedNote ? { note: trimmedNote } : {}),
    });
    if (!validation.ok) {
      captureDiagnostics = validation.diagnostics;
      return;
    }

    dispatch('saveCase', {
      transcript: validation.value.transcript,
      ...(validation.value.messages
        ? { messages: validation.value.messages }
        : {}),
      seed: validation.value.seed,
      expected: validation.value.expected,
      ...(validation.value.note ? { note: validation.value.note } : {}),
    });
  }

  function parseImport(raw: string): EvalCase[] | null {
    interchangeDiagnostics = [];
    if (!raw.trim()) {
      interchangeDiagnostics = [
        'Paste or choose a versioned eval JSON export.',
      ];
      return null;
    }

    try {
      return importCasesJson(raw);
    } catch (error) {
      interchangeDiagnostics = [errorMessage(error)];
      return null;
    }
  }

  function importDraft(): void {
    const imported = parseImport(importJson);
    if (imported !== null) dispatch('importCases', imported);
  }

  function invalidateImportRead(): void {
    importReadGeneration += 1;
  }

  async function importFile(event: Event): Promise<void> {
    const input = event.currentTarget as HTMLInputElement;
    const readGeneration = ++importReadGeneration;
    interchangeDiagnostics = [];
    try {
      const file = input.files?.[0];
      if (!file) return;
      const raw = await file.text();
      if (readGeneration !== importReadGeneration || busy) return;
      importJson = raw;
      const imported = parseImport(importJson);
      if (imported !== null) dispatch('importCases', imported);
    } catch (error) {
      if (readGeneration === importReadGeneration && !busy) {
        interchangeDiagnostics = [errorMessage(error)];
      }
    } finally {
      input.value = '';
    }
  }

  function clearImport(): void {
    invalidateImportRead();
    importJson = '';
    interchangeDiagnostics = [];
  }

  function exportCases(): void {
    interchangeDiagnostics = [];
    try {
      downloadJson(cases);
    } catch (error) {
      interchangeDiagnostics = [errorMessage(error)];
    }
  }

  function exportRunEvidence(): void {
    interchangeDiagnostics = [];
    try {
      downloadResultsJson(results, new Date().toISOString());
    } catch (error) {
      interchangeDiagnostics = [
        `Run evidence export failed: ${errorMessage(error)}`,
      ];
    }
  }

  function formattedBody(trace: StoredTrace): string {
    return JSON.stringify(trace.request.body, null, 2);
  }

  function formatted(value: unknown): string {
    return JSON.stringify(value, null, 2);
  }

  function tokens(result: RunResult): string {
    if (!result.usage) return '—';
    const values = `${result.usage.inputTokens ?? '—'} / ${result.usage.outputTokens ?? '—'}`;
    return result.telemetryStatus === 'known-lower-bound' ? `≥ ${values}` : values;
  }

  function cost(result: RunResult): string {
    return typeof result.estimatedCostUsd === 'number'
      ? `est. ${result.telemetryStatus === 'known-lower-bound' ? '≥' : ''}$${result.estimatedCostUsd.toFixed(6)}`
      : '—';
  }

  function catalogProof(result: RunResult): string {
    const catalog = result.execution.catalog;
    return [
      catalog.source === 'live' ? 'Live' : 'Fallback',
      catalog.accountVerified ? 'account verified' : 'account not verified',
      catalog.stale ? 'stale' : 'current',
    ].join(' · ');
  }

  function priceEvidence(result: RunResult): string {
    const price = result.execution.price;
    if (!price) return 'Frozen price: unpriced';
    return `$${price.inputUsdPerMillion.toFixed(6)} input / $${price.outputUsdPerMillion.toFixed(6)} output per 1M tokens`;
  }

  function telemetryLabel(result: RunResult): string {
    if (result.telemetryStatus === 'complete') return 'Telemetry: complete';
    if (result.telemetryStatus === 'known-lower-bound') {
      return 'Known lower bound; at least one attempt lacks complete telemetry.';
    }
    return 'Telemetry unavailable.';
  }
</script>

<section class="evals-pane" aria-labelledby="evals-title" aria-busy={busy}>
  <header class="intro">
    <div>
      <p class="eyebrow">Under the hood</p>
      <h2 id="evals-title">Evaluation workspace</h2>
    </div>
    <p class="injected" role="status">Cases injected this turn: {injectedCount}</p>
  </header>

  <section class="panel" aria-labelledby="capture-title">
    <div class="section-heading">
      <div>
        <p class="eyebrow">Correction capture</p>
        <h3 id="capture-title">Teach from the disliked turn</h3>
      </div>
    </div>

    {#if capture}
      <p class="transcript"><strong>User:</strong> {capture.transcript}</p>
      <div class="capture-grid">
        <label class="field">
          <span>Expected operations JSON</span>
          <textarea
            bind:value={expectedJson}
            aria-label="Expected operations JSON"
            rows="10"
            spellcheck="false"
          ></textarea>
        </label>
        <label class="field note-field">
          <span>Capture note</span>
          <textarea
            bind:value={note}
            aria-label="Capture note"
            rows="4"
            placeholder="What should the planner learn?"
          ></textarea>
        </label>
      </div>
      {#if captureDiagnostics.length > 0}
        <div class="diagnostics" role="alert" aria-label="Capture validation errors">
          <strong>Cannot save this capture</strong>
          <ul>
            {#each captureDiagnostics as diagnostic}
              <li>{diagnostic}</li>
            {/each}
          </ul>
        </div>
      {/if}
      <button class="primary" type="button" disabled={busy} onclick={saveDraft}>
        Save captured case
      </button>
    {:else}
      <p class="empty">Dislike a result to capture its real turn context.</p>
    {/if}
  </section>

  <section class="panel" aria-labelledby="runs-title">
    <div class="section-heading">
      <div>
        <p class="eyebrow">Run sets</p>
        <h3 id="runs-title">Compare one row at a time</h3>
      </div>
      <div class="actions">
        <button
          type="button"
          disabled={busy || runDisabled}
          onclick={() => dispatch('runGolden')}
        >
          Run golden benchmark
        </button>
        <button
          type="button"
          disabled={busy || runDisabled || cases.length === 0}
          aria-describedby="captured-run-help"
          onclick={() => dispatch('runCaptured')}
        >
          Run captured practice
        </button>
      </div>
    </div>
    {#if runDisabled && runDisabledReason.trim()}
      <p role="status" aria-label="Model runs unavailable">
        {runDisabledReason}
      </p>
    {/if}
    <div class="honesty">
      <p>Each row is an independent reference comparison, not an aggregate accuracy percentage.</p>
      <p>Golden benchmark injects zero examples. Captured practice may replay user-captured cases.</p>
      <p id="captured-run-help">Capture or import a case to run captured practice.</p>
      <p>Operation order, reason, emoji, and generated add IDs do not affect equality; resolved identities, times, location, and note body do.</p>
      <p>Models are non-deterministic. A different valid optimization may fail the reference without being a product bug.</p>
    </div>
  </section>

  <section class="panel" aria-labelledby="cases-title">
    <div class="section-heading">
      <div>
        <p class="eyebrow">Local cases</p>
        <h3 id="cases-title">Captured practice set ({cases.length})</h3>
      </div>
      <div class="actions">
        <button
          type="button"
          disabled={busy || cases.length === 0}
          onclick={exportCases}
        >
          Export eval cases JSON
        </button>
      </div>
    </div>

    <details class="import-disclosure">
      <summary>Import cases</summary>
      <div class="import-editor">
        <label class="field">
          <span>Eval cases JSON</span>
          <textarea
            bind:value={importJson}
            aria-label="Eval cases JSON"
            rows="8"
            spellcheck="false"
            placeholder="Paste a versioned eval JSON export…"
          ></textarea>
        </label>
        <div class="import-actions">
          <button class="primary" type="button" disabled={busy} onclick={importDraft}>
            Validate and import
          </button>
          <button type="button" disabled={busy} onclick={clearImport}>Clear</button>
          <label
            class="file-action"
            class:disabled={busy}
            aria-disabled={busy}
          >
            <span>Choose JSON file</span>
            <input
              class="native-file"
              type="file"
              accept="application/json,.json"
              disabled={busy}
              onchange={importFile}
            />
          </label>
        </div>
      </div>
    </details>

    {#if interchangeDiagnostics.length > 0}
      <div class="diagnostics" role="alert" aria-label="Import or export errors">
        <strong>JSON interchange failed</strong>
        <ul>
          {#each interchangeDiagnostics as diagnostic}
            <li>{diagnostic}</li>
          {/each}
        </ul>
      </div>
    {/if}

    {#if cases.length > 0}
      <ul class="case-list">
        {#each cases as testCase (testCase.id)}
          <li>
            <div>
              <strong>{testCase.transcript}</strong>
              <span>{testCase.note ?? 'No note'} · {testCase.createdAt}</span>
            </div>
            <button
              type="button"
              disabled={busy}
              aria-label={`Delete case ${testCase.id}`}
              onclick={() => dispatch('deleteCase', testCase.id)}
            >Delete</button>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="empty">No captured cases yet.</p>
    {/if}
  </section>

  <section class="panel" aria-labelledby="trace-title">
    <div class="section-heading">
      <div>
        <p class="eyebrow">Exact request</p>
        <h3 id="trace-title">Last planning trace</h3>
      </div>
      <span>Stored traces: {traces.length}</span>
    </div>

    {#if lastTrace}
      <div class="trace-grid">
        <section class="trace-part" aria-label="System prompt">
          <h4>System prompt</h4>
          <pre>{lastTrace.system}</pre>
        </section>
        <section class="trace-part" aria-label="Final request body">
          <h4>Final request body</h4>
          <pre>{formattedBody(lastTrace)}</pre>
        </section>
        <section class="trace-part" aria-label="Raw response">
          <h4>Raw response</h4>
          <pre>{lastTrace.raw}</pre>
        </section>
      </div>
    {:else}
      <p class="empty">Run or inspect a turn to view exact request evidence.</p>
    {/if}

    {#if traces.length > 0}
      <ul class="trace-list" aria-label="Stored planning traces">
        {#each [...traces].reverse() as trace (trace.id)}
          <li>
            <details>
              <summary>
                <span>
                  <strong>{trace.providerId} / {trace.model}</strong>
                  <small>{trace.createdAt}</small>
                </span>
                <span>Repair: {trace.repaired ? 'yes' : 'no'} · Injected: {trace.fewShotCount}</span>
              </summary>
              <div class="trace-evidence">
                <section class="trace-part" aria-label={`Stored system prompt ${trace.id}`}>
                  <h4>System prompt</h4>
                  <pre>{trace.system}</pre>
                </section>
                <section class="trace-part" aria-label={`Stored request body ${trace.id}`}>
                  <h4>Final request body</h4>
                  <pre>{formattedBody(trace)}</pre>
                </section>
                <section class="trace-part" aria-label={`Stored raw response ${trace.id}`}>
                  <h4>Raw response</h4>
                  <pre>{trace.raw}</pre>
                </section>
                <section class="trace-part" aria-label={`Stored raw operations ${trace.id}`}>
                  <h4>Raw operations</h4>
                  <pre>{formatted(trace.rawOps)}</pre>
                </section>
                <section class="trace-part" aria-label={`Stored resolved operations ${trace.id}`}>
                  <h4>Resolved operations</h4>
                  <pre>{formatted(trace.resolved)}</pre>
                </section>
                <section class="trace-part" aria-label={`Stored shape errors ${trace.id}`}>
                  <h4>Shape errors</h4>
                  <pre>{formatted(trace.shapeErrors)}</pre>
                </section>
                <section class="trace-part" aria-label={`Stored resolution errors ${trace.id}`}>
                  <h4>Resolution errors</h4>
                  <pre>{formatted(trace.resolveErrors)}</pre>
                </section>
                <section class="trace-part" aria-label={`Stored conflicts ${trace.id}`}>
                  <h4>Conflicts</h4>
                  <pre>{formatted(trace.conflicts)}</pre>
                </section>
              </div>
            </details>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <section class="panel" aria-labelledby="results-title">
    <div class="section-heading">
      <div>
        <p class="eyebrow">Per-run evidence</p>
        <h3 id="results-title">Model comparison</h3>
      </div>
      <div class="actions">
        {#if busy}
          <span role="status" aria-label="Workspace update in progress">
            Workspace update in progress…
          </span>
        {/if}
        <button
          type="button"
          disabled={busy || results.length === 0}
          onclick={exportRunEvidence}
        >Export run evidence JSON</button>
      </div>
    </div>

    {#if results.length > 0}
      <div class="table-scroll">
        <table aria-label="Evaluation run results">
          <thead>
            <tr>
              <th>Suite</th>
              <th>Case</th>
              <th>Provider / model</th>
              <th>Outcome</th>
              <th>Latency</th>
              <th>Tokens in / out</th>
              <th>Est. cost</th>
              <th>Injected</th>
            </tr>
          </thead>
          <tbody>
            {#each results as result (`${result.suite}-${result.caseId}-${result.providerId}-${result.model}`)}
              <tr>
                <td>{result.suite}</td>
                <td>{result.caseId}</td>
                <td>{result.providerId} / {result.model}</td>
                <td>
                  <strong class:passed={result.passed} class:failed={!result.passed}>
                    {result.passed ? 'Pass' : 'Fail'}
                  </strong>
                  {#if result.error}<span class="row-error">{result.error}</span>{/if}
                </td>
                <td>{result.latencyMs} ms</td>
                <td>{tokens(result)}</td>
                <td>{cost(result)}</td>
                <td>{result.fewShotCount}</td>
              </tr>
              <tr class="evidence-row">
                <td colspan="8" class="evidence-cell">
                  <details class="run-evidence">
                    <summary>Run evidence</summary>
                    <div class="evidence-grid">
                      <section class="evidence-part" aria-label="Catalog and policy evidence">
                        <h4>Catalog and policy</h4>
                        <p>{catalogProof(result)}</p>
                        {#if result.execution.catalog.fetchedAt}
                          <p>Catalog fetched {result.execution.catalog.fetchedAt}</p>
                        {/if}
                        <p>
                          Policy {result.execution.policy.version} · {result.execution.policy.asOf}
                        </p>
                        <p>Policy hash: {result.execution.policy.hash}</p>
                        <details class="nested-evidence">
                          <summary>Matched policy entry</summary>
                          <pre>{formatted(result.execution.policy.entry)}</pre>
                        </details>
                      </section>

                      <section class="evidence-part" aria-label="Frozen price evidence">
                        <h4>Frozen price</h4>
                        <p>{priceEvidence(result)}</p>
                        {#if result.execution.price}
                          <p>Source: {result.execution.price.source}</p>
                          <p>Price date: {result.execution.price.asOf}</p>
                          <p>
                            Profile {result.execution.price.costProfile.version} ·
                            {result.execution.price.costProfile.inputTokens} input /
                            {result.execution.price.costProfile.outputTokens} output tokens
                          </p>
                        {/if}
                      </section>

                      <section class="evidence-part" aria-label="Run identity evidence">
                        <h4>Run identity</h4>
                        <p>Run started {result.execution.runStartedAt}</p>
                        <p>Provider revision: {result.execution.providerRevision}</p>
                        {#if result.execution.movingAliasCaveat}
                          <p>{result.execution.movingAliasCaveat}</p>
                        {/if}
                        <p>Eval contract: {result.execution.evalContractVersion}</p>
                        <p>Prompt: {result.execution.promptHash}</p>
                        <p>Operation schema: {result.execution.operationSchemaHash}</p>
                        <p>App build: {result.execution.appBuildId}</p>
                        <p>Source snapshot: {result.execution.sourceSnapshotId}</p>
                      </section>

                      <section class="evidence-part" aria-label="Generation evidence">
                        <h4>Generation settings</h4>
                        <pre>{formatted(result.execution.generation)}</pre>
                      </section>

                      <section class="evidence-part" aria-label="Telemetry evidence">
                        <h4>Telemetry truth</h4>
                        <p>{telemetryLabel(result)}</p>
                        <p>{result.execution.nondeterminismCaveat}</p>
                        <p>
                          Repair: {result.trace ? (result.trace.repaired ? 'yes' : 'no') : 'unavailable'}
                        </p>
                        {#if result.trace}
                          <p>Matrix run started {result.trace.capturedAt}</p>
                        {/if}
                      </section>

                      <section class="evidence-part attempt-evidence" aria-label="Ordered attempt evidence">
                        <h4>Ordered attempts</h4>
                        {#if result.trace}
                          <ol>
                            {#each result.trace.attempts as attempt (attempt.attempt)}
                              <li>
                                <h5>Attempt {attempt.attempt} · {attempt.status}</h5>
                                {#if attempt.request}
                                  <p class="evidence-label">System</p>
                                  <pre>{attempt.request.system}</pre>
                                  <p class="evidence-label">Request body</p>
                                  <pre>{formatted(attempt.request.body)}</pre>
                                {/if}
                                {#if attempt.rawResponse !== undefined}
                                  <p class="evidence-label">Raw response</p>
                                  <pre>{attempt.rawResponse}</pre>
                                {/if}
                                {#if attempt.error !== undefined}
                                  <p>Error: {attempt.error}</p>
                                {/if}
                                {#if attempt.usage}
                                  <p>
                                    Usage: {attempt.usage.inputTokens ?? '—'} input /
                                    {attempt.usage.outputTokens ?? '—'} output tokens
                                  </p>
                                {/if}
                                {#if attempt.latencyMs !== undefined}
                                  <p>Latency: {attempt.latencyMs} ms</p>
                                {/if}
                                {#if attempt.unavailableEvidence}
                                  <p>{attempt.unavailableEvidence}</p>
                                {/if}
                              </li>
                            {/each}
                          </ol>
                        {:else}
                          <p>Attempt evidence unavailable.</p>
                        {/if}
                      </section>
                    </div>
                  </details>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else}
      <p class="empty">No evaluation rows yet.</p>
    {/if}
  </section>
</section>

<style>
  .evals-pane {
    display: grid;
    min-width: 0;
    gap: 0.85rem;
    color: var(--text);
  }

  .intro,
  .section-heading,
  .actions,
  .case-list li {
    display: flex;
    min-width: 0;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }

  h2,
  h3,
  h4,
  p {
    margin: 0;
  }

  h2 {
    font-size: 1.15rem;
  }

  h3 {
    font-size: 0.94rem;
  }

  h4 {
    font-size: 0.76rem;
  }

  .eyebrow {
    margin-bottom: 0.12rem;
    color: var(--text-muted);
    font-size: 0.66rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .injected {
    padding: 0.32rem 0.55rem;
    border: 1px solid var(--accent-border);
    border-radius: var(--radius);
    background: var(--accent-soft);
    color: var(--accent);
    font-size: 0.72rem;
    font-weight: 650;
  }

  .panel {
    display: grid;
    min-width: 0;
    gap: 0.75rem;
    padding: 0.85rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface-raised);
    box-shadow: var(--shadow-sm);
  }

  .capture-grid,
  .trace-grid,
  .trace-evidence {
    display: grid;
    min-width: 0;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr));
    gap: 0.65rem;
  }

  .trace-list {
    display: grid;
    margin: 0;
    padding: 0;
    gap: 0.5rem;
    list-style: none;
  }

  .trace-list details {
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
  }

  .trace-list summary {
    display: flex;
    min-width: 0;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.6rem;
    cursor: pointer;
    color: var(--text-soft);
    font-size: 0.72rem;
  }

  .trace-list summary span:first-child {
    display: grid;
    min-width: 0;
    gap: 0.1rem;
  }

  .trace-list small {
    color: var(--text-muted);
  }

  .trace-evidence {
    padding: 0 0.6rem 0.6rem;
  }

  .field,
  .trace-part {
    display: grid;
    min-width: 0;
    gap: 0.35rem;
    padding: 0.6rem;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
  }

  .field:focus-within {
    border-color: var(--accent);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }

  .field span,
  .section-heading > span,
  .case-list span {
    color: var(--text-muted);
    font-size: 0.7rem;
  }

  textarea {
    width: 100%;
    min-height: 6rem;
    resize: vertical;
    border: 0;
    background: transparent;
    color: var(--text);
    font-family: ui-monospace, "SFMono-Regular", Consolas, monospace;
    font-size: 0.74rem;
    line-height: 1.45;
  }

  .note-field textarea {
    font-family: inherit;
  }

  button,
  .file-action,
  .import-disclosure summary {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0.4rem 0.62rem;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius);
    background: var(--surface);
    color: var(--text);
    cursor: pointer;
    font: inherit;
    font-size: 0.72rem;
    font-weight: 620;
  }

  button:hover:not(:disabled),
  .file-action:hover:not(.disabled),
  .import-disclosure summary:hover {
    background: var(--surface-hover);
  }

  button:disabled {
    cursor: not-allowed;
    opacity: 0.55;
  }

  button.primary {
    justify-self: start;
    border-color: var(--accent-border);
    background: var(--accent-soft);
    color: var(--accent);
  }

  .file-action {
    gap: 0.4rem;
  }

  .file-action:focus-within {
    outline: 3px solid var(--focus-ring);
    outline-offset: 2px;
  }

  .file-action.disabled {
    cursor: not-allowed;
    opacity: 0.55;
  }

  .import-disclosure {
    min-width: 0;
    border-top: 1px solid var(--border);
    padding-top: 0.7rem;
  }

  .import-disclosure summary {
    width: fit-content;
    list-style-position: inside;
    user-select: none;
  }

  .import-editor {
    display: grid;
    min-width: 0;
    gap: 0.55rem;
    padding-top: 0.65rem;
  }

  .import-actions {
    display: flex;
    min-width: 0;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .native-file {
    inline-size: 1px;
    block-size: 1px;
    padding: 0;
    overflow: hidden;
    border: 0;
    opacity: 0;
  }

  .transcript,
  .empty,
  .honesty,
  .diagnostics {
    color: var(--text-soft);
    font-size: 0.76rem;
    line-height: 1.45;
  }

  .honesty {
    display: grid;
    gap: 0.25rem;
  }

  .diagnostics {
    padding: 0.65rem;
    border: 1px solid var(--danger);
    border-radius: var(--radius);
    background: var(--danger-soft);
    color: var(--danger);
  }

  .diagnostics ul {
    margin: 0.3rem 0 0;
    padding-left: 1.1rem;
  }

  .case-list {
    display: grid;
    gap: 0.4rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .case-list li {
    padding: 0.55rem;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
  }

  .case-list li > div {
    display: grid;
    min-width: 0;
    gap: 0.12rem;
  }

  .case-list strong {
    overflow-wrap: anywhere;
    font-size: 0.76rem;
  }

  .trace-part pre {
    max-height: 18rem;
    margin: 0;
    overflow: auto;
    color: var(--text-soft);
    font-size: 0.68rem;
    line-height: 1.45;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .run-evidence {
    min-width: 0;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
  }

  .run-evidence > summary,
  .nested-evidence > summary {
    padding: 0.5rem 0.6rem;
    cursor: pointer;
    color: var(--text-soft);
    font-weight: 650;
  }

  .evidence-cell {
    min-width: 0;
    white-space: normal;
  }

  .evidence-grid {
    display: grid;
    min-width: 0;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr));
    gap: 0.6rem;
    padding: 0 0.6rem 0.6rem;
  }

  .evidence-part {
    display: grid;
    min-width: 0;
    align-content: start;
    gap: 0.35rem;
    padding: 0.6rem;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    color: var(--text-soft);
    font-size: 0.7rem;
    line-height: 1.45;
  }

  .evidence-part pre {
    min-width: 0;
    margin: 0;
    overflow: auto;
    color: inherit;
    font-size: 0.66rem;
    line-height: 1.45;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .nested-evidence {
    min-width: 0;
    border-top: 1px solid var(--border);
  }

  .nested-evidence pre {
    padding: 0 0.6rem 0.6rem;
  }

  .attempt-evidence {
    grid-column: 1 / -1;
  }

  .attempt-evidence ol {
    display: grid;
    margin: 0;
    padding-left: 1.4rem;
    gap: 0.55rem;
  }

  .attempt-evidence li {
    display: grid;
    min-width: 0;
    gap: 0.3rem;
  }

  .attempt-evidence h5,
  .evidence-label {
    margin: 0;
    font-size: 0.68rem;
  }

  .table-scroll {
    min-width: 0;
    overflow-x: auto;
  }

  table {
    width: 100%;
    min-width: max-content;
    border-collapse: collapse;
    font-size: 0.7rem;
  }

  th,
  td {
    padding: 0.48rem;
    border-bottom: 1px solid var(--border);
    text-align: left;
    vertical-align: top;
  }

  th {
    color: var(--text-muted);
    font-size: 0.64rem;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .passed {
    color: var(--accent);
  }

  .failed,
  .row-error {
    color: var(--danger);
  }

  .row-error {
    display: block;
    max-width: 24rem;
    margin-top: 0.15rem;
    overflow-wrap: anywhere;
  }

  @media (max-width: 700px) {
    .intro,
    .section-heading,
    .case-list li {
      align-items: stretch;
      flex-direction: column;
    }

    .actions {
      align-items: stretch;
      flex-wrap: wrap;
      justify-content: flex-start;
    }

    .actions > * {
      flex: 1 1 auto;
    }

    .import-actions {
      align-items: stretch;
    }

    .import-actions > * {
      flex: 1 1 auto;
    }

    .injected {
      align-self: flex-start;
    }
  }
</style>
