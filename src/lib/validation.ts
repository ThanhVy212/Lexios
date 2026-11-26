/**
 * Shared input guards for the API layer.
 *
 * The API accepts JSON from browsers, so every field is untrusted even when the
 * TypeScript type says otherwise. These helpers reject the wrong shape instead
 * of letting `String(value)` or an unchecked `$set` decide what reaches Mongo.
 */

export class InputError extends Error {
  readonly status = 400;

  constructor(message: string) {
    super(message);
    this.name = "InputError";
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function asRecord(value: unknown, label = "body"): Record<string, unknown> {
  if (!isRecord(value)) throw new InputError(`${label} must be a JSON object`);
  return value;
}

interface StringOptions {
  minLength?: number;
  maxLength?: number;
  pattern?: RegExp;
  patternMessage?: string;
}

/**
 * Returns `undefined` when the field is absent or `null`, so patches can keep
 * the stored value. A present but invalid field throws a 400-level error.
 */
export function readString(
  value: unknown,
  field: string,
  { minLength = 0, maxLength = 1000, pattern, patternMessage }: StringOptions = {}
): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new InputError(`${field} must be a string`);

  const text = value.trim();
  if (text.length < minLength) {
    throw new InputError(`${field} must be at least ${minLength} characters`);
  }
  if (text.length > maxLength) {
    throw new InputError(`${field} must be at most ${maxLength} characters`);
  }
  if (pattern && text && !pattern.test(text)) {
    throw new InputError(patternMessage ?? `${field} has an invalid format`);
  }
  return text;
}

export function readRequiredString(value: unknown, field: string, options: StringOptions = {}) {
  const text = readString(value, field, { ...options, minLength: options.minLength ?? 1 });
  if (!text) throw new InputError(`${field} is required`);
  return text;
}

interface StringArrayOptions {
  maxItems?: number;
  maxItemLength?: number;
  pattern?: RegExp;
  patternMessage?: string;
}

export function readStringArray(
  value: unknown,
  field: string,
  { maxItems = 50, maxItemLength = 120, pattern, patternMessage }: StringArrayOptions = {}
): string[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) throw new InputError(`${field} must be an array of strings`);
  if (value.length > maxItems) {
    throw new InputError(`${field} must contain at most ${maxItems} items`);
  }

  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") throw new InputError(`${field} must contain only strings`);
    const text = item.trim();
    if (!text) continue;
    if (text.length > maxItemLength) {
      throw new InputError(`${field} items must be at most ${maxItemLength} characters`);
    }
    if (pattern && !pattern.test(text)) {
      throw new InputError(patternMessage ?? `${field} contains an invalid value`);
    }
    result.push(text);
  }
  return Array.from(new Set(result));
}

export function readEnum<T extends string>(
  value: unknown,
  field: string,
  allowed: readonly T[]
): T | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    throw new InputError(`${field} must be one of: ${allowed.join(", ")}`);
  }
  return value as T;
}

/**
 * Only absolute http(s) URLs and same-origin paths are accepted. This keeps
 * `javascript:` and `data:` values out of image/audio fields.
 */
export function readUrl(value: unknown, field: string, maxLength = 2048): string | undefined {
  const text = readString(value, field, { maxLength });
  if (text === undefined || text === "") return text;

  if (text.startsWith("/")) {
    const local = new URL(text, "http://lexio.invalid");
    if (local.origin !== "http://lexio.invalid") {
      throw new InputError(`${field} must stay on this site or use http(s)`);
    }
    return text;
  }

  try {
    const url = new URL(text);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw new InputError(`${field} must use http or https`);
    }
    return text;
  } catch (error) {
    if (error instanceof InputError) throw error;
    throw new InputError(`${field} must be a valid URL`);
  }
}

/** Numeric query strings: invalid values fall back instead of becoming `NaN`. */
export function clampInteger(
  value: unknown,
  fallback: number,
  min: number,
  max: number
): number {
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim()
        ? Number(value)
        : Number.NaN;
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

/** Search terms are capped before they become regexes. */
export function searchText(value: unknown, maxLength = 200): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

export function errorResponse(error: unknown, fallback = "Invalid request") {
  if (error instanceof InputError) {
    return Response.json({ error: error.message }, { status: error.status });
  }
  return Response.json({ error: fallback }, { status: 500 });
}

export const ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;
export const OWNER_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
export const COLOR_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
