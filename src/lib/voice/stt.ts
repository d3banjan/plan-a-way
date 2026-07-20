interface SpeechRecognitionResultEventLike {
  results?: ArrayLike<ArrayLike<{ transcript?: string }>>;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionLike {
  start(): void;
  stop(): void;
  onresult: ((event: SpeechRecognitionResultEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  lang: string;
  interimResults: boolean;
  continuous: boolean;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

interface RecognizerHandlers {
  onResult: (text: string) => void;
  onError?: (error: string) => void;
  onEnd?: () => void;
}

interface RecognizerControls {
  start(): void;
  stop(): void;
}

function recognitionConstructor(): SpeechRecognitionConstructor | null {
  const browser = globalThis as typeof globalThis & {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition ?? null;
}

export function sttSupported(): boolean {
  return recognitionConstructor() !== null;
}

export function createRecognizer(handlers: RecognizerHandlers): RecognizerControls {
  const Recognition = recognitionConstructor();
  if (!Recognition) {
    return {
      start() {
        handlers.onError?.('speech recognition not supported — type instead');
      },
      stop() {},
    };
  }

  const recognizer = new Recognition();
  recognizer.lang = 'en-US';
  recognizer.interimResults = false;
  recognizer.continuous = false;
  recognizer.onresult = (event) => {
    const transcript = event.results?.[0]?.[0]?.transcript ?? '';
    if (transcript) handlers.onResult(transcript);
  };
  recognizer.onerror = (event) => handlers.onError?.(String(event?.error ?? 'stt error'));
  recognizer.onend = () => handlers.onEnd?.();

  return {
    start() {
      try {
        recognizer.start();
      } catch (error) {
        const name = typeof error === 'object' && error !== null && 'name' in error
          ? String(error.name)
          : '';
        if (name === 'InvalidStateError') return;
        handlers.onError?.(error instanceof Error ? error.message : String(error));
      }
    },
    stop() {
      recognizer.stop();
    },
  };
}
