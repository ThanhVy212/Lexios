"use client";

import type { AppSettings } from "@/lib/types";

let currentAudio: HTMLAudioElement | null = null;

export function stopAudio() {
  if (currentAudio) {
    currentAudio.pause();
    currentAudio.currentTime = 0;
    currentAudio = null;
  }
  if (typeof window !== "undefined" && window.speechSynthesis) {
    window.speechSynthesis.cancel();
  }
}

function pickVoice(accent: "us" | "uk") {
  if (typeof window === "undefined" || !window.speechSynthesis) return null;
  const voices = window.speechSynthesis.getVoices();
  const lang = accent === "uk" ? "en-GB" : "en-US";
  return (
    voices.find((voice) => voice.lang === lang && /natural|google|samantha|daniel/i.test(voice.name)) ??
    voices.find((voice) => voice.lang === lang) ??
    voices.find((voice) => voice.lang.startsWith("en")) ??
    null
  );
}

export function speak(
  text: string,
  options: { accent?: "us" | "uk"; rate?: number } = {}
) {
  if (typeof window === "undefined" || !window.speechSynthesis) return false;
  stopAudio();
  const utterance = new SpeechSynthesisUtterance(text);
  const accent = options.accent ?? "us";
  utterance.lang = accent === "uk" ? "en-GB" : "en-US";
  utterance.rate = options.rate ?? 0.9;
  utterance.pitch = 1;
  const voice = pickVoice(accent);
  if (voice) utterance.voice = voice;
  window.speechSynthesis.speak(utterance);
  return true;
}

export function playAudioUrl(url: string) {
  if (typeof window === "undefined") return;
  stopAudio();
  const audio = new Audio(url);
  currentAudio = audio;
  audio.play().catch(() => {
    currentAudio = null;
  });
}

export async function playTTS(text: string, accent: "us" | "uk" = "us") {
  if (typeof window === "undefined") return;
  const url = `/api/tts?text=${encodeURIComponent(text)}&accent=${accent}`;
  stopAudio();
  const audio = new Audio(url);
  currentAudio = audio;
  try {
    await audio.play();
  } catch {
    currentAudio = null;
    speak(text, { accent });
  }
}

export function pronounceWord(
  word: string,
  options: {
    audioUs?: string;
    audioUk?: string;
    settings?: Pick<AppSettings, "accent" | "rate">;
    preferTts?: boolean;
  } = {}
) {
  const accent = options.settings?.accent ?? "us";
  const rate = options.settings?.rate ?? 0.9;
  const audioUrl = accent === "uk" ? options.audioUk : options.audioUs;

  if (!options.preferTts && audioUrl) {
    playAudioUrl(audioUrl);
    return;
  }

  speak(word, { accent, rate });
}
