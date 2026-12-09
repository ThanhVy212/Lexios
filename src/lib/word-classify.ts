import type { PosClass, WordType } from "@/lib/types";

/**
 * Import files come from many sources: some label the word type as
 * `phrase`/`idiom`, others use Vietnamese labels such as "Cụm danh từ" or
 * "Thành ngữ". These helpers fold both spellings down to the values the app
 * stores, so an import never has to rely on a single language.
 */
export function foldLabel(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const TYPE_LABELS: Record<string, WordType> = {
  word: "word",
  "single word": "word",
  "tu don": "word",
  phrase: "phrase",
  "cum tu": "phrase",
  idiom: "idiom",
  "thanh ngu": "idiom",
  "phrasal verb": "phrasal-verb",
  "cum dong tu": "phrasal-verb",
};

/** Read an explicit type/word-type cell, accepting English or Vietnamese. */
export function normalizeWordType(value?: string): WordType | undefined {
  const label = foldLabel(value ?? "");
  return TYPE_LABELS[label];
}

/**
 * Map a free-form part-of-speech label ("Cụm danh từ", "noun phrase", "động
 * từ"...) onto the bucket the session filters use.
 */
export function posClassFromLabel(value?: string): PosClass {
  const label = foldLabel(value ?? "");
  if (!label) return "other";

  // Pronouns, prepositions and friends have no dedicated bucket yet.
  if (
    label.includes("dai tu") ||
    label.includes("gioi tu") ||
    label.includes("lien tu") ||
    label.includes("mao tu") ||
    label.includes("than tu") ||
    label.includes("pronoun") ||
    label.includes("preposition") ||
    label.includes("conjunction") ||
    label.includes("determiner") ||
    label.includes("article")
  ) {
    return "other";
  }

  if (label.includes("danh tu") || label.includes("noun")) return "noun";
  if (label.includes("tinh tu") || label.includes("adjective")) return "adjective";
  if (label.includes("pho tu") || label.includes("trang tu") || label.includes("adverb")) {
    return "adverb";
  }
  if (label.includes("dong tu") || label.includes("verb")) return "verb";
  return "other";
}

/** Particles that usually turn a verb into a phrasal verb. */
const PARTICLES = new Set([
  "about",
  "across",
  "after",
  "around",
  "away",
  "back",
  "by",
  "down",
  "for",
  "forward",
  "in",
  "into",
  "off",
  "on",
  "out",
  "over",
  "round",
  "through",
  "to",
  "together",
  "up",
  "upon",
  "with",
]);

/**
 * Infer the word type when the file has no explicit type column. The
 * part-of-speech label wins ("Thành ngữ" → idiom, "Cụm động từ" → phrasal
 * verb); otherwise a multi-word entry is treated as a phrase.
 */
export function inferWordType(word: string, partOfSpeech?: string): WordType {
  const label = foldLabel(partOfSpeech ?? "");
  if (label.includes("thanh ngu") || label.includes("idiom")) return "idiom";
  if (label.includes("cum dong tu") || label.includes("phrasal")) return "phrasal-verb";
  if (label.includes("cum ") || label.includes("phrase")) return "phrase";

  const cleanWord = word.trim();
  if (!cleanWord.includes(" ")) return "word";

  const tokens = cleanWord.toLowerCase().split(/\s+/);
  if (tokens.length === 2 && PARTICLES.has(tokens[1])) return "phrasal-verb";
  return "phrase";
}

export interface ClassifiedWord {
  type: WordType;
  posClass: PosClass;
}

/** Single entry point used by the text and Excel import parsers. */
export function classifyImportedWord(input: {
  word: string;
  partOfSpeech?: string;
  type?: string;
}): ClassifiedWord {
  const partOfSpeech = input.partOfSpeech?.trim() || undefined;
  const typeCell = input.type?.trim() || undefined;

  // A type cell may hold a real type ("phrase", "thành ngữ") or, in
  // hand-made sheets, the detailed POS ("Cụm danh từ"). Use it as a fallback
  // description so neither spelling loses the classification.
  return {
    type: normalizeWordType(typeCell) ?? inferWordType(input.word, partOfSpeech ?? typeCell),
    posClass: posClassFromLabel(partOfSpeech ?? typeCell),
  };
}
