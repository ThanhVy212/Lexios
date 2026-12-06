"use client";

import type { AppSettings, VoiceId } from "@/lib/types";
import { DEFAULT_VOICE } from "@/lib/voices";

let currentAudio: HTMLAudioElement | null = null;
/** Invalidates a pending playback when a newer request starts. */
let playbackToken = 0;

const MIN_RATE = 0.5;
const MAX_RATE = 2;

function clampRate(rate: number) {
  return Math.min(MAX_RATE, Math.max(MIN_RATE, rate));
}

/* ------------------------------------------------------------ TTS prefetch */

/** How many generated clips stay available as blob URLs in this tab. */
const TTS_CACHE_LIMIT = 60;
const ttsUrls = new Map<string, string>();
const ttsPending = new Map<string, Promise<string | null>>();

/** The rate is applied with playbackRate, so one clip serves every speed. */
function ttsKey(text: string, accent: "us" | "uk", voice: VoiceId) {
  return `${voice}|${accent}|${text}`;
}

/** Public so the offline downloader can warm the exact URL the player uses. */
export function ttsRequestUrl(text: string, accent: "us" | "uk", voice: VoiceId) {
  const params = new URLSearchParams({ text, accent, voice });
  return `/api/tts?${params.toString()}`;
}

/**
 * Generates a clip before the user asks for it and keeps the blob in this tab.
 * Called when a word appears (or a speak button is hovered), so the actual tap
 * plays from memory instead of waiting for ElevenLabs.
 */
export function prefetchTTS(
  text: string,
  options: { accent?: "us" | "uk"; voice?: VoiceId } = {}
): Promise<string | null> {
  if (typeof window === "undefined" || !text.trim()) return Promise.resolve(null);
  const accent = options.accent ?? "us";
  const voice = options.voice ?? preferences.voice;
  const key = ttsKey(text, accent, voice);

  const cached = ttsUrls.get(key);
  if (cached) {
    // Refresh the insertion order so the LRU keeps recently used clips.
    ttsUrls.delete(key);
    ttsUrls.set(key, cached);
    return Promise.resolve(cached);
  }
  const pending = ttsPending.get(key);
  if (pending) return pending;

  const task = fetch(ttsRequestUrl(text, accent, voice))
    .then((response) => {
      if (!response.ok) throw new Error(`TTS ${response.status}`);
      return response.blob();
    })
    .then((blob) => {
      const url = URL.createObjectURL(blob);
      ttsUrls.set(key, url);
      while (ttsUrls.size > TTS_CACHE_LIMIT) {
        const oldestKey = ttsUrls.keys().next().value;
        if (oldestKey === undefined) break;
        const oldUrl = ttsUrls.get(oldestKey);
        ttsUrls.delete(oldestKey);
        if (oldUrl) URL.revokeObjectURL(oldUrl);
      }
      return url;
    })
    .catch(() => null)
    .finally(() => {
      ttsPending.delete(key);
    });

  ttsPending.set(key, task);
  return task;
}

/* ------------------------------------------------------------- preferences */

type AudioPreferences = Pick<AppSettings, "masterVolume" | "voiceVolume" | "sfxVolume" | "voice">;

const preferences: AudioPreferences = {
  masterVolume: 1,
  voiceVolume: 1,
  sfxVolume: 1,
  voice: DEFAULT_VOICE,
};

const clampVolume = (value: number) => Math.min(1, Math.max(0, value));

/** Keeps the audio helpers in sync with the account's volume settings. */
export function configureAudio(next: Partial<AudioPreferences>) {
  if (typeof next.masterVolume === "number" && Number.isFinite(next.masterVolume)) {
    preferences.masterVolume = clampVolume(next.masterVolume);
  }
  if (typeof next.voiceVolume === "number" && Number.isFinite(next.voiceVolume)) {
    preferences.voiceVolume = clampVolume(next.voiceVolume);
  }
  if (typeof next.sfxVolume === "number" && Number.isFinite(next.sfxVolume)) {
    preferences.sfxVolume = clampVolume(next.sfxVolume);
  }
  if (next.voice) preferences.voice = next.voice;
}

/** Spoken audio honours both the master level and the voice level. */
function voiceGain() {
  return clampVolume(preferences.masterVolume * preferences.voiceVolume);
}

/** Sound effects honour both the master level and the SFX level. */
function sfxGain(name: SoundEffect) {
  // `correct` is 25% quieter than the other clips, then 25% quieter again
  // (0.75 × 0.75). It is intentionally subtle after a right answer.
  const base = name === "correct" ? 0.5625 : 1;
  return clampVolume(preferences.masterVolume * preferences.sfxVolume * base);
}

/* --------------------------------------------------------------- playback */

export function stopAudio() {
  playbackToken += 1;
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
  options: { accent?: "us" | "uk"; rate?: number; onEnded?: () => void } = {}
) {
  if (typeof window === "undefined" || !window.speechSynthesis) return false;
  stopAudio();
  const utterance = new SpeechSynthesisUtterance(text);
  const accent = options.accent ?? "us";
  utterance.lang = accent === "uk" ? "en-GB" : "en-US";
  utterance.rate = clampRate(options.rate ?? 1);
  utterance.pitch = 1;
  utterance.volume = voiceGain();
  const voice = pickVoice(accent);
  if (voice) utterance.voice = voice;
  if (options.onEnded) {
    utterance.onend = () => options.onEnded?.();
    utterance.onerror = () => options.onEnded?.();
  }
  window.speechSynthesis.speak(utterance);
  return true;
}

export function playAudioUrl(
  url: string,
  options: { onEnded?: () => void } = {}
) {
  if (typeof window === "undefined") return;
  stopAudio();
  const audio = new Audio(url);
  audio.volume = voiceGain();
  currentAudio = audio;

  if (options.onEnded) {
    const handleEnd = () => {
      audio.removeEventListener("ended", handleEnd);
      audio.removeEventListener("error", handleEnd);
      options.onEnded?.();
    };
    audio.addEventListener("ended", handleEnd, { once: true });
    audio.addEventListener("error", handleEnd, { once: true });
  }

  audio.play().catch(() => {
    currentAudio = null;
    options.onEnded?.();
  });
}

/**
 * Streams a pronunciation from `/api/tts` (ElevenLabs) with the selected voice.
 * Returns false when the request/playback failed so callers can fall back.
 */
export async function playTTS(
  text: string,
  options: { accent?: "us" | "uk"; rate?: number; voice?: VoiceId; onEnded?: () => void } = {}
) {
  if (typeof window === "undefined") return false;
  stopAudio();
  const token = playbackToken;
  const voice = options.voice ?? preferences.voice;
  const accent = options.accent ?? "us";
  const rate = clampRate(options.rate ?? 1);
  const key = ttsKey(text, accent, voice);

  // A prefetched clip (or one already generated in this tab) starts instantly.
  let src = ttsUrls.get(key);
  if (src) {
    ttsUrls.delete(key);
    ttsUrls.set(key, src);
  } else if (ttsPending.has(key)) {
    // Join the in-flight prefetch instead of asking the server twice.
    src = (await ttsPending.get(key)) ?? undefined;
  }
  if (token !== playbackToken) {
    // Another clip started while we waited for the prefetch; treat this as
    // handled so the caller does not fall back to the previous word.
    return true;
  }
  if (!src) src = ttsRequestUrl(text, accent, voice);

  const audio = new Audio(src);
  audio.volume = voiceGain();
  audio.playbackRate = rate;
  currentAudio = audio;

  if (options.onEnded) {
    const handleEnd = () => {
      audio.removeEventListener("ended", handleEnd);
      audio.removeEventListener("error", handleEnd);
      options.onEnded?.();
    };
    audio.addEventListener("ended", handleEnd, { once: true });
    audio.addEventListener("error", handleEnd, { once: true });
  }

  try {
    await audio.play();
    return true;
  } catch {
    if (currentAudio === audio) currentAudio = null;
    return false;
  }
}

export async function pronounceWord(
  word: string,
  options: {
    audioUs?: string;
    audioUk?: string;
    settings?: Pick<AppSettings, "accent" | "rate"> & { voice?: VoiceId };
    /** Kept for call-site compatibility; TTS is always preferred now. */
    preferTts?: boolean;
    onEnded?: () => void;
  } = {}
) {
  const accent = options.settings?.accent ?? "us";
  const rate = clampRate(options.settings?.rate ?? 1);
  const voice = options.settings?.voice ?? preferences.voice;

  let endedFired = false;
  const onEndedOnce = options.onEnded
    ? () => {
        if (endedFired) return;
        endedFired = true;
        options.onEnded?.();
      }
    : undefined;

  // Every word goes through the chosen ElevenLabs voice, so the account hears
  // the same speaker everywhere. If the request fails, try the bundled
  // dictionary recording and finally the browser voice.
  if (await playTTS(word, { accent, voice, rate, onEnded: onEndedOnce })) return true;

  const audioUrl = accent === "uk" ? options.audioUk : options.audioUs;
  if (audioUrl) {
    playAudioUrl(audioUrl, { onEnded: onEndedOnce });
    return true;
  }
  return speak(word, { accent, rate, onEnded: onEndedOnce });
}

/**
 * Pronounces a word and waits until playback finishes, then waits an additional
 * postDelayMs (default 450ms) before resolving.
 * Includes a safety fallback timeout (default 3200ms) so caller flow never hangs
 * if audio is muted, blocked, or unavailable.
 */
export function pronounceWordAsync(
  word: string,
  options: {
    audioUs?: string;
    audioUk?: string;
    settings?: Pick<AppSettings, "accent" | "rate"> & { voice?: VoiceId };
    preferTts?: boolean;
    postDelayMs?: number;
    maxTimeoutMs?: number;
  } = {}
): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();

  const postDelayMs = options.postDelayMs ?? 450;
  const maxTimeoutMs = options.maxTimeoutMs ?? 3200;

  return new Promise((resolve) => {
    let completed = false;
    let postTimer: ReturnType<typeof setTimeout> | null = null;
    let safetyTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanupAndResolve = () => {
      if (completed) return;
      completed = true;
      if (postTimer !== null) clearTimeout(postTimer);
      if (safetyTimer !== null) clearTimeout(safetyTimer);
      resolve();
    };

    safetyTimer = setTimeout(cleanupAndResolve, maxTimeoutMs);

    void pronounceWord(word, {
      audioUs: options.audioUs,
      audioUk: options.audioUk,
      settings: options.settings,
      preferTts: options.preferTts,
      onEnded: () => {
        if (completed) return;
        postTimer = setTimeout(cleanupAndResolve, postDelayMs);
      },
    }).then((started) => {
      if (!started && !completed) {
        postTimer = setTimeout(cleanupAndResolve, Math.max(800, postDelayMs));
      }
    });
  });
}

/* ------------------------------------------------------------ sound effects */

export type SoundEffect =
  | "mobile-menu-popon-off"
  | "mobile-loading-app"
  | "button"
  | "achivement-receive"
  | "correct"
  | "incorrect"
  | "learn-button";

const SFX_NAMES: SoundEffect[] = [
  "mobile-menu-popon-off",
  "mobile-loading-app",
  "button",
  "achivement-receive",
  "correct",
  "incorrect",
  "learn-button",
];

type DecodedSfx = {
  buffer: AudioBuffer;
  /** Where the actual sound starts, i.e. after any leading silence. */
  offset: number;
};

let audioContext: AudioContext | null = null;
const sfxCache = new Map<SoundEffect, DecodedSfx>();
const sfxLoading = new Map<SoundEffect, Promise<DecodedSfx | null>>();
const lastSfxPlay: Partial<Record<SoundEffect, number>> = {};

function getAudioContext() {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioContext) {
    try {
      audioContext = new Ctor();
    } catch {
      return null;
    }
  }
  return audioContext;
}

/**
 * Decodes an SFX once and measures how much silence the file opens with. Some
 * of the bundled mp3s carry a short lead-in; the player skips it, so a tap is
 * heard immediately.
 */
async function loadSfx(name: SoundEffect): Promise<DecodedSfx | null> {
  const cached = sfxCache.get(name);
  if (cached) return cached;
  const pending = sfxLoading.get(name);
  if (pending) return pending;

  const context = getAudioContext();
  if (!context) return null;

  const task = fetch(`/audio/${name}.mp3`)
    .then((response) => {
      if (!response.ok) throw new Error(`SFX ${name}: ${response.status}`);
      return response.arrayBuffer();
    })
    .then((bytes) => context.decodeAudioData(bytes))
    .then((buffer) => {
      const channel = buffer.getChannelData(0);
      let peak = 0;
      for (let index = 0; index < channel.length; index += 1) {
        peak = Math.max(peak, Math.abs(channel[index]));
      }
      const threshold = Math.max(0.005, peak * 0.02);
      let firstSound = 0;
      while (firstSound < channel.length && Math.abs(channel[firstSound]) < threshold) {
        firstSound += 1;
      }
      // Keep a whisker of the attack so the transient is not clipped.
      const offset = Math.max(0, firstSound / buffer.sampleRate - 0.003);
      const decoded: DecodedSfx = { buffer, offset };
      sfxCache.set(name, decoded);
      return decoded;
    })
    .catch(() => null)
    .finally(() => {
      sfxLoading.delete(name);
    });

  sfxLoading.set(name, task);
  return task;
}

/** Warms the SFX cache at app start, so the first button press is instant. */
export function preloadSfx() {
  if (typeof window === "undefined") return;
  for (const name of SFX_NAMES) void loadSfx(name);
}

function playDecodedSfx(name: SoundEffect, decoded: DecodedSfx) {
  const context = getAudioContext();
  if (!context) return false;
  if (context.state === "suspended") void context.resume().catch(() => {});
  const source = context.createBufferSource();
  const gain = context.createGain();
  source.buffer = decoded.buffer;
  gain.gain.value = sfxGain(name);
  source.connect(gain);
  gain.connect(context.destination);
  const start = Math.min(decoded.offset, Math.max(0, decoded.buffer.duration - 0.001));
  source.start(0, start);
  return true;
}

export function playSfx(name: SoundEffect) {
  if (typeof window === "undefined") return;
  const now = Date.now();
  // Debounce achievement receive (and others) so multiple simultaneous triggers play only once
  if (name === "achivement-receive" && now - (lastSfxPlay["achivement-receive"] ?? 0) < 600) {
    return;
  }
  lastSfxPlay[name] = now;

  const decoded = sfxCache.get(name);
  if (decoded && playDecodedSfx(name, decoded)) return;

  // Not decoded yet: play the file directly and warm the trimmed copy for the
  // next trigger. The volume stays consistent across both paths.
  try {
    const audio = new Audio(`/audio/${name}.mp3`);
    audio.volume = sfxGain(name);
    audio.play().catch(() => {});
  } catch {}
  void loadSfx(name);
}
