export function ttsSupported(): boolean {
  return typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';
}

export function speak(text: string, options: { enabled: boolean } = { enabled: true }): void {
  if (!options.enabled || !ttsSupported() || !text) return;
  const utterance = new SpeechSynthesisUtterance(text);
  speechSynthesis.speak(utterance);
}

export function cancelSpeech(): void {
  if (ttsSupported()) speechSynthesis.cancel();
}
