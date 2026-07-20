// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { loadPrefs, savePrefs, type Prefs } from './prefs';

const defaults: Prefs = {
  providerId: 'anthropic',
  model: 'claude-opus-4-8',
  confirmBeforeApply: true,
  ttsEnabled: false,
  theme: 'system',
};

describe('prefs', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('loads defaults when no preferences have been saved', () => {
    expect(loadPrefs()).toEqual(defaults);
  });

  it('saves and loads preferences', () => {
    const preferences: Prefs = {
      providerId: 'gemini',
      model: 'gemini-2.5-pro',
      confirmBeforeApply: false,
      ttsEnabled: true,
      theme: 'dark',
    };

    savePrefs(preferences);

    expect(loadPrefs()).toEqual(preferences);
  });

  it('merges partial stored preferences over defaults', () => {
    localStorage.setItem('paw.prefs', JSON.stringify({ theme: 'light' }));

    expect(loadPrefs()).toEqual({ ...defaults, theme: 'light' });
  });

  it('falls back to defaults when stored JSON is invalid', () => {
    localStorage.setItem('paw.prefs', '{');

    expect(loadPrefs()).toEqual(defaults);
  });

  it('normalizes each known field independently and strips extras', () => {
    localStorage.setItem('paw.prefs', JSON.stringify({
      providerId: 'unsupported',
      model: 42,
      confirmBeforeApply: false,
      ttsEnabled: 'yes',
      theme: 'dark',
      extra: 'must not escape',
    }));

    const preferences = loadPrefs();
    expect(preferences).toEqual({
      providerId: defaults.providerId,
      model: defaults.model,
      confirmBeforeApply: false,
      ttsEnabled: defaults.ttsEnabled,
      theme: 'dark',
    });
    expect(Object.keys(preferences)).toEqual(Object.keys(defaults));
    expect(preferences).not.toHaveProperty('extra');
  });

  it.each([
    ['null', null],
    ['array', []],
    ['string', 'dark'],
    ['number', 12],
    ['boolean', true],
  ])('returns defaults for syntactically valid non-object JSON: %s', (_label, value) => {
    localStorage.setItem('paw.prefs', JSON.stringify(value));

    expect(() => loadPrefs()).not.toThrow();
    expect(loadPrefs()).toEqual(defaults);
  });

  it('accepts only provider/theme enums, string models, and boolean flags', () => {
    localStorage.setItem('paw.prefs', JSON.stringify({
      providerId: 'openai',
      model: '',
      confirmBeforeApply: true,
      ttsEnabled: true,
      theme: 'light',
    }));
    expect(loadPrefs()).toEqual({
      providerId: 'openai',
      model: '',
      confirmBeforeApply: true,
      ttsEnabled: true,
      theme: 'light',
    });

    localStorage.setItem('paw.prefs', JSON.stringify({
      providerId: 'OpenAI',
      theme: 'auto',
      confirmBeforeApply: 1,
      ttsEnabled: null,
    }));
    expect(loadPrefs()).toEqual(defaults);
  });

  it('returns clone-safe defaults', () => {
    const first = loadPrefs();
    first.providerId = 'gemini';
    first.theme = 'dark';

    expect(loadPrefs()).toEqual(defaults);
  });
});
