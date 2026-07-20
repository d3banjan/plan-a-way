export interface Prefs {
  providerId: 'anthropic' | 'openai' | 'gemini';
  model: string;
  confirmBeforeApply: boolean;
  ttsEnabled: boolean;
  theme: 'system' | 'light' | 'dark';
}

const DEFAULTS: Prefs = {
  providerId: 'anthropic',
  model: 'claude-opus-4-8',
  confirmBeforeApply: true,
  ttsEnabled: false,
  theme: 'system',
};

const PREFERENCES_KEY = 'paw.prefs';

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizePrefs(value: unknown): Prefs {
  const stored = isRecord(value) ? value : {};
  const providerId = stored.providerId;
  const theme = stored.theme;

  return {
    providerId: providerId === 'anthropic' || providerId === 'openai' || providerId === 'gemini'
      ? providerId
      : DEFAULTS.providerId,
    model: typeof stored.model === 'string' ? stored.model : DEFAULTS.model,
    confirmBeforeApply: typeof stored.confirmBeforeApply === 'boolean'
      ? stored.confirmBeforeApply
      : DEFAULTS.confirmBeforeApply,
    ttsEnabled: typeof stored.ttsEnabled === 'boolean'
      ? stored.ttsEnabled
      : DEFAULTS.ttsEnabled,
    theme: theme === 'system' || theme === 'light' || theme === 'dark'
      ? theme
      : DEFAULTS.theme,
  };
}

export function loadPrefs(): Prefs {
  try {
    const stored = localStorage.getItem(PREFERENCES_KEY);
    return stored ? normalizePrefs(JSON.parse(stored)) : { ...DEFAULTS };
  } catch {
    return { ...DEFAULTS };
  }
}

export function savePrefs(preferences: Prefs): void {
  try {
    localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
  } catch {
    // Storage quota or privacy restrictions are non-fatal for preferences.
  }
}
