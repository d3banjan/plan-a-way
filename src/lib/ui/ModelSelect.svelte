<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import type {
    ModelCatalogState,
    ModelGroup,
    ModelOption,
  } from '../llm/models/types';

  export let catalog: ModelCatalogState;

  const dispatch = createEventDispatcher<{
    change: string;
    refresh: void;
  }>();

  const groups: readonly {
    id: Exclude<ModelGroup, 'unavailable'>;
    label: string;
  }[] = [
    { id: 'recommended', label: 'Recommended' },
    { id: 'compatible', label: 'Other compatible' },
    { id: 'unpriced', label: 'Compatible, price unknown' },
    { id: 'preview', label: 'Preview' },
  ];

  $: selectableGroups = groups.map((group) => ({
    ...group,
    models: catalog.models.filter((model) => (
      model.selectable && model.group === group.id
    )),
  })).filter((group) => group.models.length > 0);
  $: unavailableModels = catalog.models.filter((model) => (
    !model.selectable || model.group === 'unavailable'
  ));
  $: selectableCount = catalog.models.filter((model) => model.selectable).length;
  $: loading = catalog.status === 'loading';
  $: selectionDisabled = loading || selectableCount === 0;
  $: statusCopy = catalogStatus(catalog);
  $: refreshLabel = catalog.status === 'loading'
    ? 'Checking available models'
    : catalog.status === 'error'
      ? 'Retry model check'
      : catalog.source === 'fallback'
        ? 'Check available models'
        : 'Refresh models';

  function optionLabel(model: ModelOption): string {
    const displayName = model.displayName.trim();
    return displayName && displayName !== model.id
      ? `${model.id} — ${displayName}`
      : model.id;
  }

  function catalogStatus(state: ModelCatalogState): string {
    if (state.status === 'loading') return 'Checking available models…';
    if (state.status === 'error') {
      const error = state.error ?? '';
      let prefix = 'Model check failed.';
      if (/\b(?:401|403)\b/.test(error)) {
        prefix = 'Key not accepted or not authorized.';
      } else if (/\b429\b/.test(error)) {
        prefix = 'Model check was rate-limited. Wait a moment and retry.';
      } else if (/\bcors\b/i.test(error)) {
        prefix = 'Model check was blocked by browser CORS policy.';
      } else if (/\bmalformed\b/i.test(error)) {
        prefix = 'Provider returned a malformed model catalog.';
      } else if (/\b(?:network|offline)\b|failed to fetch|fetch failed/i.test(error)) {
        prefix = 'Couldn’t reach the provider to check models.';
      }
      return error ? `${prefix} ${error}` : prefix;
    }
    if (state.source === 'fallback' || !state.accountVerified) {
      return 'Add a key to check models available to your account';
    }

    const compatibleCount = state.models.filter((model) => model.selectable).length;
    if (state.selectedModel === null && compatibleCount === 0) {
      if (state.models.length === 0) {
        return 'Key accepted; the provider returned no models for this account.';
      }
      return 'Key accepted; accessible models were found, but none match the planner structured-output contract.';
    }
    if (state.selectedModel === null) {
      const noun = compatibleCount === 1 ? 'model is' : 'models are';
      return `Key accepted; ${compatibleCount} compatible ${noun} available. Choose one to enable planning and evaluations.`;
    }

    const priceAsOf = state.models.find((model) => (
      model.selectable && model.price?.asOf
    ))?.price?.asOf;
    const priceSnapshot = priceAsOf ? ` Price snapshot: ${priceAsOf}.` : '';
    return `Key accepted; ${compatibleCount} compatible models.${priceSnapshot}`;
  }

  function changeModel(event: Event): void {
    dispatch('change', (event.currentTarget as HTMLSelectElement).value);
  }
</script>

<section class="model-select" aria-label="Model selection">
  <div class="control-row">
    <label class="field">
      <span class="label">Model</span>
      <select
        value={catalog.selectedModel ?? ''}
        disabled={selectionDisabled}
        onchange={changeModel}
      >
        {#each selectableGroups as group (group.id)}
          <optgroup label={group.label}>
            {#each group.models as model (model.id)}
              <option value={model.id}>
                {optionLabel(model)}{group.id === 'recommended' ? ' · Lowest estimated cost in current lineup' : ''}
              </option>
            {/each}
          </optgroup>
        {/each}
      </select>
    </label>

    <button
      type="button"
      disabled={loading}
      aria-label={refreshLabel}
      onclick={() => dispatch('refresh', undefined)}
    >{refreshLabel}</button>
  </div>

  <div class="catalog-meta">
    <p role="status" aria-live="polite">{statusCopy}</p>
    {#if catalog.status === 'error' || catalog.source === 'fallback' || !catalog.accountVerified}
      <span class="verification">Not verified for this key</span>
    {/if}
  </div>

  {#if unavailableModels.length > 0}
    <details>
      <summary>
        {catalog.status === 'ready' && catalog.source === 'live'
          ? 'Other accessible models'
          : 'Other known models'}
      </summary>
      <ul>
        {#each unavailableModels as model (model.id)}
          <li>
            <span class="model-name">{optionLabel(model)}</span>
            <span class="model-note">
              {model.plannerCompatible ? 'Not selectable' : 'Not planner compatible'}
            </span>
          </li>
        {/each}
      </ul>
    </details>
  {/if}
</section>

<style>
  .model-select {
    display: grid;
    width: 100%;
    min-width: 0;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.6rem;
    color: var(--text);
  }

  .control-row {
    display: grid;
    min-width: 0;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: end;
    gap: 0.5rem;
  }

  .field {
    display: grid;
    min-width: 0;
    gap: 0.28rem;
  }

  .label {
    color: var(--text-soft);
    font-size: 0.68rem;
    font-weight: 650;
  }

  select,
  button {
    border: 1px solid var(--border-strong);
    border-radius: var(--radius);
    background: var(--surface-raised);
    color: var(--text);
    font: inherit;
  }

  select {
    width: 100%;
    min-width: 0;
    padding: 0.48rem 0.62rem;
  }

  button {
    padding: 0.48rem 0.7rem;
    cursor: pointer;
    font-size: 0.72rem;
    font-weight: 650;
    white-space: nowrap;
  }

  button:hover:not(:disabled) {
    background: var(--surface-hover);
  }

  select:disabled,
  button:disabled {
    cursor: not-allowed;
    opacity: 0.58;
  }

  select:focus-visible,
  button:focus-visible,
  summary:focus-visible {
    outline: 3px solid var(--focus-ring);
    outline-offset: 1px;
  }

  .catalog-meta {
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.3rem 0.65rem;
  }

  p {
    margin: 0;
    color: var(--text-muted);
    font-size: 0.68rem;
    line-height: 1.4;
  }

  .verification {
    color: var(--text-muted);
    font-size: 0.62rem;
    font-weight: 650;
  }

  details {
    min-width: 0;
    border-top: 1px solid var(--border);
    padding-top: 0.5rem;
  }

  summary {
    color: var(--text-soft);
    cursor: pointer;
    font-size: 0.7rem;
    font-weight: 650;
  }

  ul {
    display: grid;
    margin: 0.45rem 0 0;
    padding: 0;
    gap: 0.35rem;
    list-style: none;
  }

  li {
    display: grid;
    min-width: 0;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: baseline;
    gap: 0.5rem;
    padding: 0.4rem 0.5rem;
    border-radius: var(--radius-sm);
    background: var(--surface);
  }

  .model-name {
    min-width: 0;
    overflow-wrap: anywhere;
    color: var(--text-soft);
    font-size: 0.68rem;
  }

  .model-note {
    color: var(--text-muted);
    font-size: 0.62rem;
    white-space: nowrap;
  }
</style>
