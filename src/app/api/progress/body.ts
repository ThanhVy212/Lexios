/** Shared input parsing for the progress endpoints. */
export function readWordId(body: Record<string, unknown> | null) {
  const value = body?.wordId;
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

export function readWordMeta(body: Record<string, unknown> | null) {
  const meta: { level?: string; topic?: string; word?: string } = {};
  if (typeof body?.level === "string" && body.level) meta.level = body.level;
  if (typeof body?.topic === "string" && body.topic) meta.topic = body.topic;
  if (typeof body?.word === "string" && body.word) meta.word = body.word;
  return meta;
}

export function readCorrect(body: Record<string, unknown> | null) {
  return body?.correct === true;
}

export function readCount(body: Record<string, unknown> | null) {
  const value = Number(body?.count);
  return Number.isFinite(value) && value > 0 ? value : 1;
}
