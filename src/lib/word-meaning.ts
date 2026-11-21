import type { Language } from "@/lib/i18n";
import type { Word } from "@/lib/types";

/** First non-empty string, so a missing translation never becomes a blank option. */
function firstText(...values: Array<string | undefined>) {
  for (const value of values) {
    const text = value?.trim();
    if (text) return text;
  }
  return "";
}

/**
 * Reads the meaning that is already stored on the word record. Quizzes must not
 * translate or look words up on demand: the English round uses the record's
 * English definition (then its cached English meaning), the Chinese round uses
 * the stored Chinese meaning, and Vietnamese uses the original meaning.
 *
 * Falling back to `meaning` keeps a word usable when a translation has not been
 * cached yet instead of inventing text from another source.
 */
export function meaningForLanguage(
  word: Pick<Word, "meaning" | "meaningEn" | "meaningZh" | "definition">,
  language: Language
) {
  if (language === "en") return firstText(word.definition, word.meaningEn, word.meaning);
  if (language === "zh") return firstText(word.meaningZh, word.meaning);
  return word.meaning;
}

/**
 * Returns copies of the words whose `meaning` is the database value for the
 * selected language. Multiple-choice games can keep reading `word.meaning`
 * while the source of that text stays inside the word record.
 */
export function wordsInLanguage(words: Word[], language: Language): Word[] {
  if (language === "vi") return words;
  return words.map((word) => ({ ...word, meaning: meaningForLanguage(word, language) }));
}
