type ProviderId = 'anthropic' | 'openai' | 'gemini';

const storageKey = (id: ProviderId): string => `paw.key.${id}`;

export function getKey(id: ProviderId): string | null {
  const key = storageKey(id);
  let sessionValue: string | null = null;
  let localValue: string | null = null;

  try {
    sessionValue = sessionStorage.getItem(key);
  } catch {
    // Storage can be blocked by browser privacy settings or an opaque origin.
  }
  if (sessionValue !== null) return sessionValue;

  try {
    localValue = localStorage.getItem(key);
  } catch {
    // Treat inaccessible storage as unavailable, not as an app failure.
  }
  return localValue;
}

export function setKey(id: ProviderId, key: string, persist: boolean): void {
  const name = storageKey(id);

  try {
    sessionStorage.setItem(name, key);
  } catch {
    // A persisted opt-in may still succeed when session storage is unavailable.
  }
  if (persist) {
    try {
      localStorage.setItem(name, key);
    } catch {
      // The caller can verify the actual state through getKey/isPersisted.
    }
  } else {
    try {
      localStorage.removeItem(name);
    } catch {
      // The caller can verify the actual state through isPersisted.
    }
  }
}

export function clearKey(id: ProviderId): void {
  const name = storageKey(id);

  try {
    sessionStorage.removeItem(name);
  } catch {
    // Continue so one blocked storage area does not prevent clearing the other.
  }
  try {
    localStorage.removeItem(name);
  } catch {
    // Inaccessible storage is treated as unavailable.
  }
}

export function isKeyCleared(id: ProviderId): boolean {
  const name = storageKey(id);
  try {
    if (sessionStorage.getItem(name) !== null) return false;
  } catch {
    return false;
  }
  try {
    return localStorage.getItem(name) === null;
  } catch {
    return false;
  }
}

export function isPersisted(id: ProviderId): boolean {
  try {
    return localStorage.getItem(storageKey(id)) !== null;
  } catch {
    return false;
  }
}

export function isKeyPersisted(id: ProviderId, key: string): boolean {
  try {
    return localStorage.getItem(storageKey(id)) === key;
  } catch {
    return false;
  }
}
