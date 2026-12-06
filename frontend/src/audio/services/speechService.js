
const synthesis = window.speechSynthesis;

let currentUtterance = null;

export function isSpeechSupported() {
  return (
    typeof window !== "undefined" &&
    "speechSynthesis" in window &&
    "SpeechSynthesisUtterance" in window
  );
}

export function getAvailableVoices() {
  if (!isSpeechSupported()) return [];

  return synthesis.getVoices();
}

export function speakText(text, options = {}) {
  if (!isSpeechSupported()) {
    throw new Error("Speech synthesis is not supported.");
  }

  if (!text || !text.trim()) {
    throw new Error("No explanation available to read.");
  }

  // Stop previously running speech
  synthesis.cancel();

  const utterance = new SpeechSynthesisUtterance(text);

  utterance.lang = options.lang || "en-IN";
  utterance.rate = options.rate ?? 1;
  utterance.pitch = options.pitch ?? 1;
  utterance.volume = options.volume ?? 1;

  if (options.voice) {
    utterance.voice = options.voice;
  }

  currentUtterance = utterance;

  if (options.onStart) {
    utterance.onstart = options.onStart;
  }

  if (options.onEnd) {
    utterance.onend = options.onEnd;
  }

  if (options.onError) {
    utterance.onerror = options.onError;
  }

  synthesis.speak(utterance);

  return utterance;
}

export function pauseSpeech() {
  if (isSpeechSupported() && synthesis.speaking) {
    synthesis.pause();
  }
}

export function resumeSpeech() {
  if (isSpeechSupported() && synthesis.paused) {
    synthesis.resume();
  }
}

export function stopSpeech() {
  if (isSpeechSupported()) {
    synthesis.cancel();
  }

  currentUtterance = null;
}

export function isSpeaking() {
  return isSpeechSupported() && synthesis.speaking;
}

export function isPaused() {
  return isSpeechSupported() && synthesis.paused;
}
