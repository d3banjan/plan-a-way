// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cancelSpeech, speak, ttsSupported } from './tts';

afterEach(() => {
  vi.unstubAllGlobals();
});

function installSpeechSynthesis() {
  const speakSpy = vi.fn();
  const cancelSpy = vi.fn();
  class FakeUtterance {
    constructor(public text: string) {}
  }
  vi.stubGlobal('speechSynthesis', { speak: speakSpy, cancel: cancelSpy });
  vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
  return { speakSpy, cancelSpy };
}

describe('tts', () => {
  it('reports unsupported and safely ignores speech without the browser APIs', () => {
    vi.stubGlobal('speechSynthesis', undefined);
    vi.stubGlobal('SpeechSynthesisUtterance', undefined);

    expect(ttsSupported()).toBe(false);
    expect(() => {
      speak('hello');
      cancelSpeech();
    }).not.toThrow();
  });

  it('is a no-op when disabled', () => {
    const { speakSpy } = installSpeechSynthesis();

    speak('hello', { enabled: false });

    expect(speakSpy).not.toHaveBeenCalled();
  });

  it('speaks text when enabled and supported', () => {
    const { speakSpy } = installSpeechSynthesis();

    expect(ttsSupported()).toBe(true);
    speak('hello', { enabled: true });

    expect(speakSpy).toHaveBeenCalledOnce();
    expect(speakSpy.mock.calls[0][0]).toMatchObject({ text: 'hello' });
  });

  it('does not enqueue empty speech and can cancel queued speech', () => {
    const { speakSpy, cancelSpy } = installSpeechSynthesis();

    speak('');
    cancelSpeech();

    expect(speakSpy).not.toHaveBeenCalled();
    expect(cancelSpy).toHaveBeenCalledOnce();
  });
});
