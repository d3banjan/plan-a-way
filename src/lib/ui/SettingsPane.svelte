<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import type {
    ModelCatalogState,
    ProviderId,
  } from '../llm/models/types';
  import { PROVIDERS } from '../llm/providers';
  import {
    clearKey,
    getKey,
    isKeyCleared,
    isKeyPersisted,
    isPersisted,
    setKey,
  } from '../storage/keys';
  import type { Prefs } from '../storage/prefs';
  import ModelSelect from './ModelSelect.svelte';

  export let prefs: Prefs;
  export let catalog: ModelCatalogState;

  type BehaviorPreferences = Pick<
    Prefs,
    'confirmBeforeApply' | 'ttsEnabled' | 'theme'
  >;

  const dispatch = createEventDispatcher<{
    providerChange: ProviderId;
    modelChange: string;
    preferencesChange: BehaviorPreferences;
    keySaved: { providerId: ProviderId };
    keyCleared: { providerId: ProviderId };
    refreshModels: { providerId: ProviderId };
  }>();
  const providers = Object.values(PROVIDERS);

  let keyProviderId = prefs.providerId;
  const initialKey = getKey(keyProviderId);
  let keyInput = initialKey ?? '';
  let hasStoredKey = initialKey !== null;
  let persist = initialKey !== null && isKeyPersisted(keyProviderId, initialKey);
  let storageStatus = '';

  $: provider = PROVIDERS[prefs.providerId];
  $: if (prefs.providerId !== keyProviderId) {
    loadKeyState(prefs.providerId);
  }

  function loadKeyState(providerId: Prefs['providerId']): void {
    const storedKey = getKey(providerId);
    keyProviderId = providerId;
    keyInput = storedKey ?? '';
    hasStoredKey = storedKey !== null;
    persist = storedKey !== null && isKeyPersisted(providerId, storedKey);
    storageStatus = '';
  }

  function onProviderChange(event: Event): void {
    dispatch(
      'providerChange',
      (event.currentTarget as HTMLSelectElement).value as ProviderId,
    );
  }

  function behaviorPreferences(
    change: Partial<BehaviorPreferences>,
  ): BehaviorPreferences {
    return {
      confirmBeforeApply: prefs.confirmBeforeApply,
      ttsEnabled: prefs.ttsEnabled,
      theme: prefs.theme,
      ...change,
    };
  }

  function onBooleanChange(
    key: 'confirmBeforeApply' | 'ttsEnabled',
    event: Event,
  ): void {
    dispatch('preferencesChange', behaviorPreferences({
      [key]: (event.currentTarget as HTMLInputElement).checked,
    }));
  }

  function onThemeChange(event: Event): void {
    dispatch('preferencesChange', behaviorPreferences({
      theme: (event.currentTarget as HTMLSelectElement).value as Prefs['theme'],
    }));
  }

  function saveKey(): void {
    const key = keyInput.trim();
    if (!key) return;

    const requestedPersistence = persist;
    keyInput = key;
    setKey(prefs.providerId, key, requestedPersistence);

    const storedKey = getKey(prefs.providerId);
    const exactKeyPersisted = storedKey !== null
      && isKeyPersisted(prefs.providerId, storedKey);
    const persistenceMatches = requestedPersistence
      ? isKeyPersisted(prefs.providerId, key)
      : !isPersisted(prefs.providerId);
    hasStoredKey = storedKey !== null;
    persist = exactKeyPersisted;
    const saved = storedKey === key && persistenceMatches;
    storageStatus = saved
      ? 'API key saved in this browser.'
      : 'API key could not be saved with the selected persistence.';
    if (saved) dispatch('keySaved', { providerId: prefs.providerId });
  }

  function clearSelectedKey(): void {
    clearKey(prefs.providerId);
    const storedKey = getKey(prefs.providerId);
    hasStoredKey = storedKey !== null;
    persist = storedKey !== null && isKeyPersisted(prefs.providerId, storedKey);

    const cleared = isKeyCleared(prefs.providerId);
    if (cleared) {
      keyInput = '';
      storageStatus = 'API key cleared from this browser.';
      dispatch('keyCleared', { providerId: prefs.providerId });
    } else {
      keyInput = storedKey ?? keyInput;
      storageStatus = 'API key could not be cleared from browser storage.';
    }
  }
</script>

<section class="settings" aria-label="Planner settings">
  <header class="heading">
    <span>Preferences</span>
    <h2>Settings</h2>
    <p>Choose how the sandbox plans, confirms, and speaks.</p>
  </header>

  <div class="settings-grid">
    <label class="field">
      <span>Provider</span>
      <select value={prefs.providerId} onchange={onProviderChange}>
        {#each providers as option (option.id)}
          <option value={option.id}>{option.label}</option>
        {/each}
      </select>
    </label>

    <ModelSelect
      {catalog}
      on:change={(event) => dispatch('modelChange', event.detail)}
      on:refresh={() => dispatch('refreshModels', { providerId: prefs.providerId })}
    />
  </div>

  <section class="group" aria-labelledby="credential-heading">
    <div class="group-heading">
      <h3 id="credential-heading">Provider key</h3>
      <span>BYOK</span>
    </div>

    <div class="key-row">
      <label class="field key-field">
        <span>API key</span>
        <input
          bind:value={keyInput}
          type="password"
          autocomplete="off"
          spellcheck="false"
          placeholder={`Your ${provider.label} key`}
          onblur={saveKey}
        />
      </label>
      <button
        class="clear-key"
        type="button"
        aria-label="Clear API key"
        onclick={clearSelectedKey}
        disabled={!hasStoredKey && !keyInput.trim()}
      >Clear</button>
    </div>

    <label class="check-row">
      <input
        bind:checked={persist}
        type="checkbox"
        aria-label="Remember on this device"
        onchange={saveKey}
        disabled={!keyInput.trim()}
      />
      <span>
        <strong>Remember on this device</strong>
        <small>Explicit opt-in; stores the key in this browser until you clear it.</small>
      </span>
    </label>

    {#if storageStatus}<p class="storage-status" role="status">{storageStatus}</p>{/if}

    <div class="plain-warning" role="note" aria-label="API key privacy">
      <p>Your key is sent only to {provider.label} for model checks, planning, and evaluation runs. This app does not send it to another provider.</p>
      <p>Session-only is the default. Without “Remember on this device,” the key is lost when this tab or browser session closes.</p>
    </div>
  </section>

  <section class="group" aria-labelledby="behavior-heading">
    <div class="group-heading">
      <h3 id="behavior-heading">Planning behavior</h3>
    </div>

    <label class="check-row">
      <input
        type="checkbox"
        aria-label="Confirm before applying"
        checked={prefs.confirmBeforeApply}
        onchange={(event) => onBooleanChange('confirmBeforeApply', event)}
      />
      <span>
        <strong>Confirm before applying</strong>
        <small>Review the textual and calendar diff before changing the sandbox.</small>
      </span>
    </label>

    <label class="check-row">
      <input
        type="checkbox"
        aria-label="Read plan summaries aloud (TTS)"
        checked={prefs.ttsEnabled}
        onchange={(event) => onBooleanChange('ttsEnabled', event)}
      />
      <span>
        <strong>Read plan summaries aloud (TTS)</strong>
        <small>Uses speech support provided by this browser.</small>
      </span>
    </label>

    <label class="field theme-field">
      <span>Theme</span>
      <select value={prefs.theme} onchange={onThemeChange}>
        <option value="system">System</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </label>
  </section>

  <aside class="data-warning" role="note" aria-label="Browser data warning">
    <strong>Browser-local data</strong>
    <p>Keys and eval cases live only in this browser. Clearing site data, incognito or private browsing, or browser storage eviction can erase them. Export eval cases as JSON for a backup.</p>
  </aside>
</section>

<style>
  .settings {
    display: flex;
    width: 100%;
    min-width: 0;
    flex-direction: column;
    gap: 0.85rem;
    color: var(--text);
  }

  .heading span {
    color: var(--accent);
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  .heading h2 {
    margin: 0.18rem 0 0;
    font-size: 1rem;
    font-weight: 680;
    letter-spacing: -0.015em;
  }

  .heading p {
    margin: 0.2rem 0 0;
    color: var(--text-muted);
    font-size: 0.68rem;
    line-height: 1.4;
  }

  .settings-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
    gap: 0.65rem;
  }

  .group {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 0.6rem;
    padding: 0.78rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface-raised);
    box-shadow: var(--shadow-sm);
  }

  .group-heading {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.6rem;
  }

  .group-heading h3 {
    margin: 0;
    font-size: 0.76rem;
    font-weight: 670;
  }

  .group-heading > span {
    padding: 0.12rem 0.32rem;
    border: 1px solid var(--accent-border);
    border-radius: 999px;
    background: var(--accent-soft);
    color: var(--accent);
    font-size: 0.52rem;
    font-weight: 700;
    letter-spacing: 0.05em;
  }

  .field {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 0.25rem;
    padding: 0.42rem;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
  }

  .field:focus-within {
    border-color: var(--accent-border);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }

  .field > span {
    color: var(--text-muted);
    font-size: 0.6rem;
    font-weight: 650;
  }

  select,
  input[type='password'] {
    width: 100%;
    min-width: 0;
    padding: 0.18rem 0;
    border: 0;
    background: transparent;
    color: var(--text);
    font-size: 0.74rem;
  }

  .key-row {
    display: grid;
    min-width: 0;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: end;
    gap: 0.45rem;
  }

  .clear-key {
    min-height: 2.8rem;
    padding: 0 0.72rem;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius);
    background: var(--surface);
    color: var(--text-soft);
    cursor: pointer;
    font-size: 0.68rem;
    font-weight: 650;
  }

  .clear-key:hover:not(:disabled) {
    border-color: var(--danger);
    background: var(--danger-soft);
    color: var(--danger);
  }

  .clear-key:disabled {
    cursor: not-allowed;
    opacity: 0.45;
  }

  .check-row {
    display: flex;
    align-items: flex-start;
    gap: 0.55rem;
    color: var(--text-soft);
    cursor: pointer;
  }

  .check-row input {
    width: 1rem;
    height: 1rem;
    flex: 0 0 auto;
    margin: 0.08rem 0 0;
    accent-color: var(--accent);
  }

  .check-row > span {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 0.08rem;
  }

  .check-row strong {
    font-size: 0.7rem;
    font-weight: 640;
  }

  .check-row small {
    color: var(--text-muted);
    font-size: 0.61rem;
    line-height: 1.4;
  }

  .plain-warning,
  .data-warning,
  .storage-status {
    border-radius: var(--radius);
    font-size: 0.64rem;
    line-height: 1.45;
  }

  .plain-warning {
    padding: 0.58rem;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-muted);
  }

  .plain-warning p,
  .data-warning p,
  .storage-status {
    margin: 0;
  }

  .storage-status {
    color: var(--text-muted);
  }

  .plain-warning p + p {
    margin-top: 0.35rem;
  }

  .theme-field {
    max-width: 16rem;
  }

  .data-warning {
    padding: 0.65rem 0.72rem;
    border: 1px solid var(--note-border);
    border-inline-start-width: 4px;
    background: var(--note);
    color: var(--text-soft);
  }

  .data-warning strong {
    display: block;
    margin-bottom: 0.16rem;
    font-size: 0.68rem;
  }

  @media (max-width: 520px) {
    .key-row {
      grid-template-columns: minmax(0, 1fr);
    }

    .clear-key,
    .theme-field {
      width: 100%;
      max-width: none;
    }
  }
</style>
