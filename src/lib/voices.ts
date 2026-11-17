import type { VoiceId } from "@/lib/types";

export interface VoiceOption {
  id: VoiceId;
  /** The name ElevenLabs gives the voice; shown in Settings. */
  name: string;
  accent: "us" | "uk";
  gender: "male" | "female";
  /** Server-side environment variable that holds the ElevenLabs voice id. */
  envKey: string;
}

/**
 * The six ElevenLabs voices the app offers. These are premade voices, which
 * work on the Free plan; library/professional voices require a paid plan.
 * Only the environment variable names reach the client bundle: the actual ids
 * stay in `.env.local`, and `/api/tts` resolves them on the server.
 */
export const VOICES: VoiceOption[] = [
  {
    id: "roger",
    name: "Roger",
    accent: "us",
    gender: "male",
    envKey: "ELEVENLABS_VOICE_ROGER",
  },
  {
    id: "eric",
    name: "Eric",
    accent: "us",
    gender: "male",
    envKey: "ELEVENLABS_VOICE_ERIC",
  },
  {
    id: "daniel",
    name: "Daniel",
    accent: "uk",
    gender: "male",
    envKey: "ELEVENLABS_VOICE_DANIEL",
  },
  {
    id: "sarah",
    name: "Sarah",
    accent: "us",
    gender: "female",
    envKey: "ELEVENLABS_VOICE_SARAH",
  },
  {
    id: "jessica",
    name: "Jessica",
    accent: "us",
    gender: "female",
    envKey: "ELEVENLABS_VOICE_JESSICA",
  },
  {
    id: "alice",
    name: "Alice",
    accent: "uk",
    gender: "female",
    envKey: "ELEVENLABS_VOICE_ALICE",
  },
];

export const DEFAULT_VOICE: VoiceId = "roger";

/** Accounts saved before the premade switch keep their nearest new voice. */
const LEGACY_VOICE_IDS: Record<string, VoiceId> = {
  alistair: "daniel",
  mark: "roger",
  max: "eric",
  shelley: "alice",
  cassidy: "sarah",
  nichalia: "jessica",
};

export function isVoiceId(value: unknown): value is VoiceId {
  return typeof value === "string" && VOICES.some((voice) => voice.id === value);
}

/** Accepts current and legacy voice keys, so old accounts keep working. */
export function normalizeVoiceId(value: unknown): VoiceId | undefined {
  if (isVoiceId(value)) return value;
  if (typeof value === "string") return LEGACY_VOICE_IDS[value];
  return undefined;
}

export function voiceOption(id: string | undefined | null): VoiceOption {
  const normalized = normalizeVoiceId(id);
  return (
    VOICES.find((voice) => voice.id === normalized) ??
    VOICES.find((voice) => voice.id === DEFAULT_VOICE)!
  );
}
