// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fallbackCatalog } from '../llm/models/policy';
import type { ModelCatalogState, ProviderId } from '../llm/models/types';
import { PROVIDERS } from '../llm/providers';
import { getKey, setKey } from '../storage/keys';
import type { Prefs } from '../storage/prefs';
import SettingsPane from './SettingsPane.svelte';
import settingsPaneSource from './SettingsPane.svelte?raw';

type BehaviorPreferences = Pick<
  Prefs,
  'confirmBeforeApply' | 'ttsEnabled' | 'theme'
>;

function initialPrefs(): Prefs {
  return {
    providerId: 'anthropic',
    model: 'claude-opus-4-8',
    confirmBeforeApply: true,
    ttsEnabled: false,
    theme: 'system',
  };
}

function catalogFor(prefs: Prefs = initialPrefs()): ModelCatalogState {
  return fallbackCatalog(
    prefs.providerId,
    PROVIDERS[prefs.providerId].fallbackModels,
    prefs.model,
  );
}

describe('SettingsPane', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('masks the key and explains provider, persistence, and data-loss boundaries', () => {
    const prefs = initialPrefs();
    const { getByLabelText, getByRole, getByText } = render(SettingsPane, {
      props: { prefs, catalog: catalogFor(prefs) },
    });

    const keyInput = getByLabelText('API key');
    expect(keyInput).toHaveAttribute('type', 'password');
    expect(getByText(/sent only to Claude \(Anthropic\)/i)).toBeTruthy();
    expect(getByText(/model checks, planning, and evaluation runs/i)).toBeTruthy();
    expect(getByText(/tab or browser session closes/i)).toBeTruthy();
    expect(getByText(/keys and eval cases live only in this browser/i)).toBeTruthy();
    expect(getByText(/clearing site data, incognito.*storage eviction/i)).toBeTruthy();
    expect(getByText(/export eval cases as JSON/i)).toBeTruthy();

    expect(getByRole('combobox', { name: 'Provider' })).toBeTruthy();
    expect(getByRole('combobox', { name: 'Model' })).toBeTruthy();
    expect(getByRole('combobox', { name: 'Theme' })).toBeTruthy();
    expect(getByRole('checkbox', { name: 'Remember on this device' })).toBeTruthy();
    expect(getByRole('checkbox', { name: 'Confirm before applying' })).toBeTruthy();
    expect(getByRole('checkbox', { name: 'Read plan summaries aloud (TTS)' })).toBeTruthy();
    expect(getByRole('button', { name: 'Clear API key' })).toBeTruthy();

    (keyInput as HTMLInputElement).focus();
    expect(keyInput).toHaveFocus();
  });

  it('emits keySaved only after the trimmed session key is exactly verified', async () => {
    const saved: unknown[] = [];
    const prefs = initialPrefs();
    const { getByLabelText } = render(SettingsPane, {
      props: { prefs, catalog: catalogFor(prefs) },
      events: {
        keySaved: (event: CustomEvent<{ providerId: ProviderId }>) => {
          saved.push(event.detail);
        },
      },
    });
    const keyInput = getByLabelText('API key');

    await fireEvent.input(keyInput, { target: { value: '  session-secret  ' } });
    expect(saved).toEqual([]);
    await fireEvent.blur(keyInput);

    expect(getKey('anthropic')).toBe('session-secret');
    expect(sessionStorage.getItem('paw.key.anthropic')).toBe('session-secret');
    expect(localStorage.getItem('paw.key.anthropic')).toBeNull();
    expect(saved).toEqual([{ providerId: 'anthropic' }]);
    expect(JSON.stringify(saved)).not.toContain('session-secret');
  });

  it('emits keySaved only after requested persistent storage matches exactly', async () => {
    const saved: unknown[] = [];
    const prefs = initialPrefs();
    const { getByLabelText, getByRole } = render(SettingsPane, {
      props: { prefs, catalog: catalogFor(prefs) },
      events: {
        keySaved: (event: CustomEvent<{ providerId: ProviderId }>) => {
          saved.push(event.detail);
        },
      },
    });
    const keyInput = getByLabelText('API key');
    const remember = getByRole('checkbox', { name: 'Remember on this device' });

    await fireEvent.input(keyInput, { target: { value: 'remember-secret' } });
    await fireEvent.click(remember);

    expect(remember).toBeChecked();
    expect(sessionStorage.getItem('paw.key.anthropic')).toBe('remember-secret');
    expect(localStorage.getItem('paw.key.anthropic')).toBe('remember-secret');
    expect(saved).toEqual([{ providerId: 'anthropic' }]);

    await fireEvent.click(remember);
    expect(remember).not.toBeChecked();
    expect(localStorage.getItem('paw.key.anthropic')).toBeNull();
    expect(saved).toHaveLength(2);
  });

  it('emits provider and model IDs only and reloads key state only after controlled props change', async () => {
    setKey('anthropic', 'anthropic-session', false);
    setKey('gemini', 'gemini-persisted', true);
    const prefs = initialPrefs();
    const providerChanges: unknown[] = [];
    const modelChanges: unknown[] = [];
    const { getByLabelText, getByRole, rerender } = render(SettingsPane, {
      props: { prefs, catalog: catalogFor(prefs) },
      events: {
        providerChange: (event: CustomEvent<ProviderId>) => {
          providerChanges.push(event.detail);
        },
        modelChange: (event: CustomEvent<string>) => {
          modelChanges.push(event.detail);
        },
      },
    });
    const providerSelect = getByRole('combobox', { name: 'Provider' });

    expect(within(providerSelect).getAllByRole('option').map((row) => row.textContent))
      .toEqual(Object.values(PROVIDERS).map((provider) => provider.label));
    expect(getByLabelText('API key')).toHaveValue('anthropic-session');

    await fireEvent.change(providerSelect, { target: { value: 'gemini' } });
    expect(providerChanges).toEqual(['gemini']);
    expect(getByLabelText('API key')).toHaveValue('anthropic-session');

    const geminiPrefs: Prefs = {
      ...prefs,
      providerId: 'gemini',
      model: 'gemini-3.1-flash-lite',
    };
    await rerender({ prefs: geminiPrefs, catalog: catalogFor(geminiPrefs) });
    expect(getByLabelText('API key')).toHaveValue('gemini-persisted');
    expect(getByRole('checkbox', { name: 'Remember on this device' })).toBeChecked();

    await fireEvent.change(getByRole('combobox', { name: 'Model' }), {
      target: { value: 'gemini-3.5-flash' },
    });
    expect(modelChanges).toEqual(['gemini-3.5-flash']);
    expect(JSON.stringify({ providerChanges, modelChanges }))
      .not.toContain('gemini-persisted');
  });

  it('emits complete behavior-only preferences without provider, model, or key data', async () => {
    const prefs = initialPrefs();
    const changes: BehaviorPreferences[] = [];
    const { getByLabelText, getByRole, rerender } = render(SettingsPane, {
      props: { prefs, catalog: catalogFor(prefs) },
      events: {
        preferencesChange: (event: CustomEvent<BehaviorPreferences>) => {
          changes.push(event.detail);
        },
      },
    });
    await fireEvent.input(getByLabelText('API key'), {
      target: { value: 'must-not-leak' },
    });

    await fireEvent.click(getByRole('checkbox', { name: 'Confirm before applying' }));
    const afterConfirm = { ...prefs, confirmBeforeApply: false };
    await rerender({ prefs: afterConfirm, catalog: catalogFor(afterConfirm) });
    await fireEvent.click(getByRole('checkbox', {
      name: 'Read plan summaries aloud (TTS)',
    }));
    const afterTts = { ...afterConfirm, ttsEnabled: true };
    await rerender({ prefs: afterTts, catalog: catalogFor(afterTts) });
    await fireEvent.change(getByRole('combobox', { name: 'Theme' }), {
      target: { value: 'dark' },
    });

    expect(changes).toEqual([
      { confirmBeforeApply: false, ttsEnabled: false, theme: 'system' },
      { confirmBeforeApply: false, ttsEnabled: true, theme: 'system' },
      { confirmBeforeApply: false, ttsEnabled: true, theme: 'dark' },
    ]);
    expect(Object.keys(changes.at(-1)!)).toEqual([
      'confirmBeforeApply',
      'ttsEnabled',
      'theme',
    ]);
    expect(JSON.stringify(changes)).not.toContain('must-not-leak');
  });

  it('forwards refresh with the provider ID and no credential', async () => {
    const refreshed: unknown[] = [];
    const prefs = initialPrefs();
    const { getByLabelText, getByRole } = render(SettingsPane, {
      props: { prefs, catalog: catalogFor(prefs) },
      events: {
        refreshModels: (event: CustomEvent<{ providerId: ProviderId }>) => {
          refreshed.push(event.detail);
        },
      },
    });
    await fireEvent.input(getByLabelText('API key'), {
      target: { value: 'never-in-event' },
    });
    await fireEvent.click(getByRole('button', { name: 'Check available models' }));

    expect(refreshed).toEqual([{ providerId: 'anthropic' }]);
    expect(JSON.stringify(refreshed)).not.toContain('never-in-event');
  });

  it('emits keyCleared only after both browser stores are confirmed empty', async () => {
    setKey('anthropic', 'clear-secret', true);
    const cleared: unknown[] = [];
    const prefs = initialPrefs();
    const { getByLabelText, getByRole } = render(SettingsPane, {
      props: { prefs, catalog: catalogFor(prefs) },
      events: {
        keyCleared: (event: CustomEvent<{ providerId: ProviderId }>) => {
          cleared.push(event.detail);
        },
      },
    });

    await fireEvent.input(getByLabelText('API key'), { target: { value: '' } });
    await fireEvent.blur(getByLabelText('API key'));
    expect(getKey('anthropic')).toBe('clear-secret');
    expect(getByRole('button', { name: 'Clear API key' })).toBeEnabled();

    await fireEvent.click(getByRole('button', { name: 'Clear API key' }));
    expect(getKey('anthropic')).toBeNull();
    expect(sessionStorage.getItem('paw.key.anthropic')).toBeNull();
    expect(localStorage.getItem('paw.key.anthropic')).toBeNull();
    expect(cleared).toEqual([{ providerId: 'anthropic' }]);
    expect(JSON.stringify(cleared)).not.toContain('clear-secret');
  });

  it('emits no discovery intent when browser writes fail', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'QuotaExceededError');
    });
    const saved: unknown[] = [];
    const prefs = initialPrefs();
    const { getByLabelText, getByRole } = render(SettingsPane, {
      props: { prefs, catalog: catalogFor(prefs) },
      events: {
        keySaved: (event: CustomEvent) => saved.push(event.detail),
      },
    });

    await fireEvent.input(getByLabelText('API key'), {
      target: { value: 'cannot-store' },
    });
    await fireEvent.click(getByRole('checkbox', { name: 'Remember on this device' }));

    expect(saved).toEqual([]);
    expect(getByRole('checkbox', { name: 'Remember on this device' })).not.toBeChecked();
    expect(getKey('anthropic')).toBeNull();
    expect(within(getByRole('region', { name: 'Provider key' })).getByRole('status'))
      .toHaveTextContent(/could not be saved/i);
  });

  it('rejects stale local persistence and emits no saved intent', async () => {
    setKey('anthropic', 'old-key', true);
    const originalSetItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key,
      value,
    ) {
      if (this === localStorage) {
        throw new DOMException('blocked', 'QuotaExceededError');
      }
      originalSetItem.call(this, key, value);
    });
    const saved: unknown[] = [];
    const prefs = initialPrefs();
    const { getByLabelText, getByRole } = render(SettingsPane, {
      props: { prefs, catalog: catalogFor(prefs) },
      events: {
        keySaved: (event: CustomEvent) => saved.push(event.detail),
      },
    });

    await fireEvent.input(getByLabelText('API key'), {
      target: { value: 'new-key' },
    });
    await fireEvent.blur(getByLabelText('API key'));

    expect(saved).toEqual([]);
    expect(sessionStorage.getItem('paw.key.anthropic')).toBe('new-key');
    expect(localStorage.getItem('paw.key.anthropic')).toBe('old-key');
    expect(getByRole('checkbox', { name: 'Remember on this device' })).not.toBeChecked();
    expect(within(getByRole('region', { name: 'Provider key' })).getByRole('status'))
      .toHaveTextContent(/could not be saved/i);
  });

  it('emits no cleared intent when either store still contains a key', async () => {
    setKey('anthropic', 'old-key', true);
    const originalRemoveItem = Storage.prototype.removeItem;
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(function (
      this: Storage,
      key,
    ) {
      if (this === localStorage) return;
      originalRemoveItem.call(this, key);
    });
    const cleared: unknown[] = [];
    const prefs = initialPrefs();
    const { getByRole } = render(SettingsPane, {
      props: { prefs, catalog: catalogFor(prefs) },
      events: {
        keyCleared: (event: CustomEvent) => cleared.push(event.detail),
      },
    });

    await fireEvent.click(getByRole('button', { name: 'Clear API key' }));

    expect(cleared).toEqual([]);
    expect(localStorage.getItem('paw.key.anthropic')).toBe('old-key');
    expect(within(getByRole('region', { name: 'Provider key' })).getByRole('status'))
      .toHaveTextContent(/could not be cleared/i);
  });

  it('emits no cleared intent when an inaccessible store cannot be verified empty', async () => {
    setKey('anthropic', 'possibly-still-stored', true);
    const originalGetItem = Storage.prototype.getItem;
    const originalRemoveItem = Storage.prototype.removeItem;
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (
      this: Storage,
      key,
    ) {
      if (this === localStorage) throw new DOMException('blocked', 'SecurityError');
      return originalGetItem.call(this, key);
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(function (
      this: Storage,
      key,
    ) {
      if (this === localStorage) throw new DOMException('blocked', 'SecurityError');
      originalRemoveItem.call(this, key);
    });
    const cleared: unknown[] = [];
    const prefs = initialPrefs();
    const { getByRole } = render(SettingsPane, {
      props: { prefs, catalog: catalogFor(prefs) },
      events: {
        keyCleared: (event: CustomEvent) => cleared.push(event.detail),
      },
    });

    await fireEvent.click(getByRole('button', { name: 'Clear API key' }));

    expect(cleared).toEqual([]);
    expect(within(getByRole('region', { name: 'Provider key' })).getByRole('status'))
      .toHaveTextContent(/could not be cleared/i);
  });

  it('renders safely when browser storage access is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    const prefs = initialPrefs();

    expect(() => render(SettingsPane, {
      props: { prefs, catalog: catalogFor(prefs) },
    })).not.toThrow();
  });

  it('renders the supplied catalog without reading provider model arrays', () => {
    const prefs = initialPrefs();
    const supplied = catalogFor(prefs);
    const { getByRole } = render(SettingsPane, {
      props: { prefs, catalog: supplied },
    });

    expect(getByRole('combobox', { name: 'Model' })).toHaveValue(
      supplied.selectedModel,
    );
    expect(settingsPaneSource).not.toMatch(/provider\.models/);
    expect(settingsPaneSource).not.toMatch(/fallbackCatalog|fallbackModels/);
  });

  it('uses token-backed intrinsic layout without owning placement', () => {
    const styles = settingsPaneSource.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? '';
    const focusRule = settingsPaneSource.match(
      /\.field:focus-within\s*\{([^}]*)\}/s,
    )?.[1] ?? '';
    const gridRule = settingsPaneSource.match(
      /\.settings-grid\s*\{([^}]*)\}/s,
    )?.[1] ?? '';

    expect(focusRule).toContain('var(--focus-ring)');
    expect(gridRule).toMatch(/grid-template-columns:[^;]*auto-fit/);
    expect(styles).not.toMatch(/position:\s*(?:absolute|fixed)/);
    expect(styles).not.toMatch(/#[0-9a-f]{3,8}/i);
  });
});
