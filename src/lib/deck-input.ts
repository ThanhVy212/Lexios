import {
  COLOR_PATTERN,
  ID_PATTERN,
  InputError,
  asRecord,
  readRequiredString,
  readString,
  readStringArray,
} from "@/lib/validation";

const DECK_NAME_MAX = 100;
const DECK_DESCRIPTION_MAX = 500;
const DECK_TAGS_MAX = 10;
const DECK_TAG_MAX = 50;
const DECK_WORDS_DEFAULT_MAX = 1000;

function readColor(value: unknown) {
  const color = readString(value, "color", { maxLength: 9, pattern: COLOR_PATTERN });
  return color || undefined;
}

function readDeckFields(raw: unknown) {
  const body = asRecord(raw);
  return { body };
}

export interface ParsedDeckCreate {
  name: string;
  description?: string;
  color?: string;
  tags?: string[];
  wordIds?: string[];
}

export function parseDeckCreate(raw: unknown): ParsedDeckCreate {
  const { body } = readDeckFields(raw);
  const clean: ParsedDeckCreate = {
    name: readRequiredString(body.name, "name", { maxLength: DECK_NAME_MAX }),
  };

  const description = readString(body.description, "description", {
    maxLength: DECK_DESCRIPTION_MAX,
  });
  if (description !== undefined) clean.description = description;

  const color = readColor(body.color);
  if (color !== undefined) clean.color = color;

  const tags = readStringArray(body.tags, "tags", {
    maxItems: DECK_TAGS_MAX,
    maxItemLength: DECK_TAG_MAX,
  });
  if (tags !== undefined) clean.tags = tags;

  const wordIds = readStringArray(body.wordIds, "wordIds", {
    maxItems: DECK_WORDS_DEFAULT_MAX,
    maxItemLength: 80,
    pattern: ID_PATTERN,
    patternMessage: "wordIds contains an invalid id",
  });
  if (wordIds !== undefined) clean.wordIds = wordIds;

  return clean;
}

export type ParsedDeckPatch = Omit<ParsedDeckCreate, "name"> & { name?: string };

export function parseDeckPatch(raw: unknown): ParsedDeckPatch {
  const { body } = readDeckFields(raw);
  const clean: ParsedDeckPatch = {};

  const name = readString(body.name, "name", { maxLength: DECK_NAME_MAX, minLength: 1 });
  if (name !== undefined) clean.name = name;

  const description = readString(body.description, "description", {
    maxLength: DECK_DESCRIPTION_MAX,
  });
  if (description !== undefined) clean.description = description;

  const color = readColor(body.color);
  if (color !== undefined) clean.color = color;

  const tags = readStringArray(body.tags, "tags", {
    maxItems: DECK_TAGS_MAX,
    maxItemLength: DECK_TAG_MAX,
  });
  if (tags !== undefined) clean.tags = tags;

  const wordIds = readStringArray(body.wordIds, "wordIds", {
    maxItems: DECK_WORDS_DEFAULT_MAX,
    maxItemLength: 80,
    pattern: ID_PATTERN,
    patternMessage: "wordIds contains an invalid id",
  });
  if (wordIds !== undefined) clean.wordIds = wordIds;

  return clean;
}

export function parseDeckWordIds(raw: unknown, maxItems = 500): string[] {
  const wordIds = readStringArray(raw, "wordIds", {
    maxItems,
    maxItemLength: 80,
    pattern: ID_PATTERN,
    patternMessage: "wordIds contains an invalid id",
  });
  if (!wordIds?.length) throw new InputError("wordIds array required");
  return wordIds;
}

export function parseDeckAction(raw: unknown): "add" | "remove" {
  if (raw === undefined || raw === null || raw === "") return "add";
  if (raw === "add" || raw === "remove") return raw;
  throw new InputError('action must be "add" or "remove"');
}
