// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRecognizer, sttSupported } from './stt';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('stt', () => {
  it('reports unsupported and returns a safe fallback recognizer', () => {
    vi.stubGlobal('SpeechRecognition', undefined);
    vi.stubGlobal('webkitSpeechRecognition', undefined);
    const onError = vi.fn();

    expect(sttSupported()).toBe(false);
    const recognizer = createRecognizer({ onResult: () => undefined, onError });

    expect(() => {
      recognizer.start();
      recognizer.stop();
    }).not.toThrow();
    expect(onError).toHaveBeenCalledWith('speech recognition not supported — type instead');
  });

  it('configures the webkit fallback and forwards recognition callbacks', () => {
    let instance: FakeRecognition | undefined;
    class FakeRecognition {
      lang = '';
      interimResults = true;
      continuous = true;
      onresult: ((event: unknown) => void) | null = null;
      onerror: ((event: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start = vi.fn();
      stop = vi.fn();

      constructor() {
        instance = this;
      }
    }
    vi.stubGlobal('SpeechRecognition', undefined);
    vi.stubGlobal('webkitSpeechRecognition', FakeRecognition);
    const onResult = vi.fn();
    const onError = vi.fn();
    const onEnd = vi.fn();

    expect(sttSupported()).toBe(true);
    const recognizer = createRecognizer({ onResult, onError, onEnd });
    recognizer.start();
    instance?.onresult?.({ results: [[{ transcript: 'move lunch' }]] });
    instance?.onerror?.({ error: 'not-allowed' });
    instance?.onend?.();
    recognizer.stop();

    expect(instance).toMatchObject({ lang: 'en-US', interimResults: false, continuous: false });
    expect(instance?.start).toHaveBeenCalledOnce();
    expect(instance?.stop).toHaveBeenCalledOnce();
    expect(onResult).toHaveBeenCalledWith('move lunch');
    expect(onError).toHaveBeenCalledWith('not-allowed');
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it('ignores empty recognition results and duplicate InvalidStateError starts', () => {
    let instance: FakeRecognition | undefined;
    class FakeRecognition {
      lang = '';
      interimResults = false;
      continuous = false;
      onresult: ((event: unknown) => void) | null = null;
      onerror: ((event: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start = vi.fn(() => {
        throw new DOMException('already started', 'InvalidStateError');
      });
      stop = vi.fn();

      constructor() {
        instance = this;
      }
    }
    vi.stubGlobal('SpeechRecognition', FakeRecognition);
    vi.stubGlobal('webkitSpeechRecognition', undefined);
    const onResult = vi.fn();
    const recognizer = createRecognizer({ onResult });

    expect(() => recognizer.start()).not.toThrow();
    instance?.onresult?.({ results: [] });

    expect(onResult).not.toHaveBeenCalled();
  });

  it('surfaces synchronous start failures that are not duplicate-start errors', () => {
    class FakeRecognition {
      lang = '';
      interimResults = false;
      continuous = false;
      onresult: ((event: unknown) => void) | null = null;
      onerror: ((event: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start = vi.fn(() => {
        throw new Error('microphone unavailable');
      });
      stop = vi.fn();
    }
    vi.stubGlobal('SpeechRecognition', FakeRecognition);
    vi.stubGlobal('webkitSpeechRecognition', undefined);
    const onError = vi.fn();
    const recognizer = createRecognizer({ onResult: () => undefined, onError });

    expect(() => recognizer.start()).not.toThrow();
    expect(onError).toHaveBeenCalledWith('microphone unavailable');
  });
});
