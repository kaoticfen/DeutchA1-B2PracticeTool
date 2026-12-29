"use client";

/**
 * Web Speech API wrapper.
 *
 * German voices are an OS-level install, not something the app can ship. When
 * none is present we say so plainly instead of silently doing nothing.
 */

export type SpeechStatus = "ready" | "no-german-voice" | "unsupported";

export function isSpeechSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

export function germanVoices(): SpeechSynthesisVoice[] {
  if (!isSpeechSupported()) return [];
  return window.speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith("de"));
}

export function speechStatus(): SpeechStatus {
  if (!isSpeechSupported()) return "unsupported";
  return germanVoices().length > 0 ? "ready" : "no-german-voice";
}

function pickGermanVoice(): SpeechSynthesisVoice | undefined {
  const voices = germanVoices();
  const norm = (v: SpeechSynthesisVoice) => v.lang.toLowerCase().replace("_", "-");
  return (
    voices.find((v) => norm(v) === "de-de" && v.localService) ??
    voices.find((v) => norm(v) === "de-de") ??
    voices.find((v) => v.localService) ??
    voices[0]
  );
}

// Hold a reference to the in-flight utterance: some engines (Chrome, Firefox on
// Android) let it be garbage-collected mid-playback, which silently stops audio.
let current: SpeechSynthesisUtterance | null = null;

export function speak(text: string, opts: { rate?: number } = {}) {
  if (!isSpeechSupported()) return;
  const synth = window.speechSynthesis;

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "de-DE";
  utterance.rate = opts.rate ?? 0.9;

  const voice = pickGermanVoice();
  if (voice) utterance.voice = voice;

  utterance.onend = () => {
    if (current === utterance) current = null;
  };
  utterance.onerror = (e) => {
    if (current === utterance) current = null;
    if (e.error !== "interrupted" && e.error !== "canceled") {
      console.warn("Speech synthesis error:", e.error);
    }
  };

  // Only cancel when something is actually queued: a needless cancel() right
  // before speak() can cause the new utterance to be dropped on some engines.
  if (synth.speaking || synth.pending) synth.cancel();

  // speak() must run synchronously inside the click handler: iOS WebKit (which
  // every iPhone browser, Firefox included, is built on) refuses speech that
  // isn't started directly from a user gesture — no setTimeout here.
  current = utterance;
  // Engines can get stuck "paused" (e.g. after the tab was backgrounded),
  // which leaves new utterances queued forever.
  synth.resume();
  synth.speak(utterance);
}

export const SPEECH_HINT: Record<SpeechStatus, string | null> = {
  ready: null,
  "no-german-voice":
    "No German text-to-speech voice is installed on this system, so playback will use the default voice and may sound wrong. On Linux, install a German voice for speech-dispatcher (e.g. espeak-ng with the de voice).",
  unsupported: "This browser does not support the Web Speech API, so audio playback is unavailable.",
};
