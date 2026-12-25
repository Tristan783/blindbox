import type { BlindTestItem } from '../types/catalog';

export function isSpeechSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

export function cancelSpeech(): void {
  if (!isSpeechSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore speech synthesis errors.
  }
}

export function speakRevealAnswer(item: BlindTestItem): void {
  if (!isSpeechSupported()) return;
  try {
    window.speechSynthesis.cancel();
    const text =
      item.releaseYear !== null
        ? `${item.titleFr}, ${item.releaseYear}.`
        : `${item.titleFr}.`;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'fr-FR';
    utterance.rate = 1.02;

    const voices = window.speechSynthesis.getVoices();
    const frVoice =
      voices.find((v) => v.lang.toLowerCase().startsWith('fr-fr')) ??
      voices.find((v) => v.lang.toLowerCase().startsWith('fr'));
    if (frVoice) {
      utterance.voice = frVoice;
    }

    window.speechSynthesis.speak(utterance);
  } catch {
    // Ignore speech synthesis errors.
  }
}
