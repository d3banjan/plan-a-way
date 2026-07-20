// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearKey,
  getKey,
  isKeyCleared,
  isKeyPersisted,
  isPersisted,
  setKey,
} from './keys';

describe('keys', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('defaults to sessionStorage only', () => {
    setKey('openai', 'sk-1', false);
    expect(getKey('openai')).toBe('sk-1');
    expect(isPersisted('openai')).toBe(false);
    expect(localStorage.getItem('paw.key.openai')).toBeNull();
  });

  it('persists to localStorage only on opt-in', () => {
    setKey('openai', 'sk-2', true);
    expect(localStorage.getItem('paw.key.openai')).toBe('sk-2');
    expect(isPersisted('openai')).toBe(true);
  });

  it('matches persistence against the exact local key', () => {
    localStorage.setItem('paw.key.openai', 'old-key');

    expect(isKeyPersisted('openai', 'old-key')).toBe(true);
    expect(isKeyPersisted('openai', 'new-key')).toBe(false);
  });

  it('prefers the current session key over a persisted key', () => {
    localStorage.setItem('paw.key.openai', 'persisted');
    sessionStorage.setItem('paw.key.openai', 'session');

    expect(getKey('openai')).toBe('session');
  });

  it('removes an earlier persisted key when persistence is not selected', () => {
    setKey('openai', 'persisted', true);
    setKey('openai', 'session-only', false);

    expect(getKey('openai')).toBe('session-only');
    expect(localStorage.getItem('paw.key.openai')).toBeNull();
    expect(isPersisted('openai')).toBe(false);
  });

  it('clear removes from both stores', () => {
    setKey('openai', 'sk-3', true);
    clearKey('openai');
    expect(getKey('openai')).toBeNull();
  });

  it('falls back to persisted storage when session storage access throws', () => {
    localStorage.setItem('paw.key.openai', 'persisted-fallback');
    const originalGetItem = Storage.prototype.getItem;
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, key) {
      if (this === sessionStorage) throw new DOMException('blocked', 'SecurityError');
      return originalGetItem.call(this, key);
    });

    expect(() => getKey('openai')).not.toThrow();
    expect(getKey('openai')).toBe('persisted-fallback');
    expect(isPersisted('openai')).toBe(true);
  });

  it('does not throw and still tries local persistence when session writes fail', () => {
    const originalSetItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (this === sessionStorage) throw new DOMException('blocked', 'QuotaExceededError');
      originalSetItem.call(this, key, value);
    });

    expect(() => setKey('openai', 'local-fallback', true)).not.toThrow();
    expect(localStorage.getItem('paw.key.openai')).toBe('local-fallback');
    expect(getKey('openai')).toBe('local-fallback');
  });

  it('continues clearing local storage when session removal throws', () => {
    localStorage.setItem('paw.key.openai', 'remove-me');
    const originalRemoveItem = Storage.prototype.removeItem;
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(function (this: Storage, key) {
      if (this === sessionStorage) throw new DOMException('blocked', 'SecurityError');
      originalRemoveItem.call(this, key);
    });

    expect(() => clearKey('openai')).not.toThrow();
    expect(localStorage.getItem('paw.key.openai')).toBeNull();
  });

  it('never confirms a clear when either storage area is inaccessible', () => {
    setKey('openai', 'possibly-still-stored', true);
    const originalGetItem = Storage.prototype.getItem;
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, key) {
      if (this === localStorage) throw new DOMException('blocked', 'SecurityError');
      return originalGetItem.call(this, key);
    });

    expect(isKeyCleared('openai')).toBe(false);
  });
});
