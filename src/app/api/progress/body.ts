/** Shared input parsing for the progress endpoints. */
import { ID_PATTERN } from "@/lib/validation";

const LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;
const MAX_TOPIC = 80;
const MAX_WORD = 160;

/**
 * Word ids come from the client. Reject anything that is not shaped like an id
 * so fake values cannot create progress rows or inflate the activity counters.
 */
export function readWordId(body: Record<string, unknown> | null) {
  const value = body?.wordId;
  if (typeof value !== "string") return "";
  const id = value.trim();
  return ID_PATTERN.test(id) ? id : "";
}

/**
 * Optional metadata cached on the progress row for dashboards. Only known
 * levels and bounded text are kept; an invalid value is dropped instead of
 * failing the whole answer.
 */
export function readWordMeta(body: Record<string, unknown> | null) {
  const meta: { level?: string; topic?: string; word?: string } = {};
  if (typeof body?.level === "string" && LEVELS.includes(body.level as (typeof LEVELS)[number])) {
    meta.level = body.level;
  }
  if (typeof body?.topic === "string") {
    const topic = body.topic.trim();
    if (topic) meta.topic = topic.slice(0, MAX_TOPIC);
  }
  if (typeof body?.word === "string") {
    const word = body.word.trim();
    if (word) meta.word = word.slice(0, MAX_WORD);
  }
  return meta;
}

export function readCorrect(body: Record<string, unknown> | null) {
  return body?.correct === true;
}

/**
 * Local clock of the learner (0–23). The habits are measured on the learner's
 * own day, while the server may well be running in another timezone.
 */
export function readHour(body: Record<string, unknown> | null) {
  const value = Number(body?.hour);
  return Number.isFinite(value) && value >= 0 && value < 24 ? Math.floor(value) : undefined;
}

/**
 * Optional client id for a progress answer. The client puts one on every write
 * so a queued offline answer replayed after reconnect remains a single event.
 * Anything not shaped like a uuid is dropped rather than rejecting the answer.
 */
export function readMutationId(body: Record<string, unknown> | null) {
  const value = body?.mutationId;
  if (typeof value !== "string") return "";
  const id = value.trim();
  return /^[A-Za-z0-9_-]{8,80}$/.test(id) ? id : "";
}
