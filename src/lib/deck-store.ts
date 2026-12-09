import ExcelJS from "exceljs";
import { connectDB, isDbConfigured } from "@/lib/db";
import { parseDeckCreate, parseDeckPatch, parseDeckWordIds } from "@/lib/deck-input";
import { UserDeckModel } from "@/lib/models/UserDeck";
import { WordModel } from "@/lib/models/Word";
import { deletePersonalWords } from "@/lib/server-words";
import {
  ensureUserWordsCollection,
  findUserWords,
  insertUserWord,
  isValidUserId,
  updateUserWord,
} from "@/lib/user-words";
import type { Level, PosClass, UserDeck, Word, WordType } from "@/lib/types";
import { classifyImportedWord } from "@/lib/word-classify";

export interface CreateDeckInput {
  name: string;
  description?: string;
  color?: string;
  tags?: string[];
  wordIds?: string[];
}

export interface UpdateDeckInput {
  name?: string;
  description?: string;
  color?: string;
  tags?: string[];
  wordIds?: string[];
}

export async function getUserDecks(userId: string): Promise<UserDeck[]> {
  if (!isDbConfigured() || !isValidUserId(userId)) return [];
  await connectDB();

  const docs = await UserDeckModel.find({ userId }).sort({ updatedAt: -1 }).lean();
  return (docs as unknown as UserDeck[]).map((doc) => ({
    ...doc,
    wordCount: doc.wordIds?.length ?? 0,
  }));
}

export async function getUserDeck(
  userId: string,
  deckId: string,
  populateWords = false
): Promise<{ deck: UserDeck; words?: Word[] } | null> {
  if (!isDbConfigured() || !isValidUserId(userId)) return null;
  await connectDB();

  const doc = (await UserDeckModel.findOne({ userId, id: deckId }).lean()) as unknown as UserDeck | null;
  if (!doc) return null;

  const deck: UserDeck = {
    ...doc,
    wordCount: doc.wordIds?.length ?? 0,
  };

  if (!populateWords || !deck.wordIds?.length) {
    return { deck, words: [] };
  }

  // Fetch from dictionary and personal user_words
  const [dictWords, userWords] = await Promise.all([
    WordModel.find({ id: { $in: deck.wordIds } }, { _id: 0 }).lean(),
    findUserWords(userId, deck.wordIds),
  ]);

  const wordMap = new Map<string, Word>();
  for (const w of dictWords as unknown as Word[]) {
    wordMap.set(w.id, w);
  }
  for (const w of userWords as unknown as Word[]) {
    wordMap.set(w.id, { ...w, personal: true });
  }

  // Preserve order in deck
  const words: Word[] = [];
  for (const id of deck.wordIds) {
    const word = wordMap.get(id);
    if (word) words.push(word);
  }

  return { deck, words };
}

export async function createUserDeck(userId: string, input: CreateDeckInput): Promise<UserDeck> {
  if (!isDbConfigured() || !isValidUserId(userId)) throw new Error("Database not configured");
  const clean = parseDeckCreate(input);
  await connectDB();

  const id = `deck_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const now = new Date().toISOString();

  const doc = await UserDeckModel.create({
    id,
    userId,
    name: clean.name,
    description: clean.description ?? "",
    color: clean.color ?? "#6C4CF1",
    tags: clean.tags ?? [],
    wordIds: Array.from(new Set(clean.wordIds ?? [])),
    createdAt: now,
    updatedAt: now,
  });

  const deck = doc.toObject() as unknown as UserDeck;
  return { ...deck, wordCount: deck.wordIds?.length ?? 0 };
}

export async function updateUserDeck(
  userId: string,
  deckId: string,
  patch: UpdateDeckInput
): Promise<UserDeck | null> {
  if (!isDbConfigured() || !isValidUserId(userId)) return null;
  const clean = parseDeckPatch(patch);
  await connectDB();

  const update: Record<string, unknown> = {
    updatedAt: new Date().toISOString(),
  };

  if (clean.name !== undefined) update.name = clean.name;
  if (clean.description !== undefined) update.description = clean.description;
  if (clean.color !== undefined) update.color = clean.color;
  if (clean.tags !== undefined) update.tags = clean.tags;
  if (clean.wordIds !== undefined) {
    update.wordIds = Array.from(new Set(clean.wordIds));
  }

  const doc = await UserDeckModel.findOneAndUpdate(
    { userId, id: deckId },
    { $set: update },
    { new: true }
  ).lean();

  if (!doc) return null;
  const deck = doc as unknown as UserDeck;
  return { ...deck, wordCount: deck.wordIds?.length ?? 0 };
}

export async function deleteUserDeck(userId: string, deckId: string): Promise<boolean> {
  if (!isDbConfigured() || !isValidUserId(userId)) return false;
  await connectDB();

  const deck = (await UserDeckModel.findOne(
    { userId, id: deckId },
    { wordIds: 1 }
  ).lean()) as { wordIds?: string[] } | null;
  if (!deck) return false;

  // Personal words are created from inside a deck. When this deck is the last
  // one holding a custom word, delete the word (and its progress) with the deck
  // instead of leaving an unreachable row behind. A word still used by another
  // deck is kept so that deck keeps working.
  const wordIds = deck.wordIds ?? [];
  if (wordIds.length) {
    const personal = (await findUserWords(userId, wordIds)) as unknown as Word[];
    if (personal.length) {
      const personalIds = personal.map((word) => word.id);
      const otherDecks = (await UserDeckModel.find(
        { userId, id: { $ne: deckId }, wordIds: { $in: personalIds } },
        { wordIds: 1 }
      ).lean()) as Array<{ wordIds?: string[] }>;
      const shared = new Set(otherDecks.flatMap((other) => other.wordIds ?? []));
      const orphanIds = personalIds.filter((id) => !shared.has(id));
      if (orphanIds.length) await deletePersonalWords(userId, orphanIds);
    }
  }

  const res = await UserDeckModel.deleteOne({ userId, id: deckId });
  return (res.deletedCount ?? 0) > 0;
}

export async function addWordsToDeck(
  userId: string,
  deckId: string,
  wordIds: string[]
): Promise<UserDeck | null> {
  if (!isDbConfigured() || !isValidUserId(userId) || !Array.isArray(wordIds) || !wordIds.length) {
    return null;
  }
  const cleanIds = parseDeckWordIds(wordIds, 2000);
  await connectDB();

  const doc = await UserDeckModel.findOneAndUpdate(
    { userId, id: deckId },
    {
      $addToSet: { wordIds: { $each: cleanIds } },
      $set: { updatedAt: new Date().toISOString() },
    },
    { new: true }
  ).lean();

  if (!doc) return null;
  const deck = doc as unknown as UserDeck;
  return { ...deck, wordCount: deck.wordIds?.length ?? 0 };
}

export async function removeWordsFromDeck(
  userId: string,
  deckId: string,
  wordIds: string[]
): Promise<UserDeck | null> {
  if (!isDbConfigured() || !isValidUserId(userId) || !Array.isArray(wordIds) || !wordIds.length) {
    return null;
  }
  const cleanIds = parseDeckWordIds(wordIds, 2000);
  await connectDB();

  const doc = await UserDeckModel.findOneAndUpdate(
    { userId, id: deckId },
    {
      $pull: { wordIds: { $in: cleanIds } } as never,
      $set: { updatedAt: new Date().toISOString() },
    },
    { new: true }
  ).lean();

  if (!doc) return null;
  const deck = doc as unknown as UserDeck;
  return { ...deck, wordCount: deck.wordIds?.length ?? 0 };
}

/** Export words in a deck to an Excel workbook (.xlsx buffer). */
export async function exportDeckToExcel(deck: UserDeck, words: Word[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Flashcard App";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(deck.name.slice(0, 31) || "Deck", {
    views: [{ state: "frozen", ySplit: 1 }],
  });

  sheet.columns = [
    { key: "word", header: "Word", width: 22 },
    { key: "meaning", header: "Meaning (Vietnamese)", width: 28 },
    { key: "phoneticUs", header: "Phonetic US", width: 18 },
    { key: "phoneticUk", header: "Phonetic UK", width: 18 },
    { key: "definition", header: "Definition", width: 36 },
    { key: "example", header: "Example", width: 40 },
    { key: "exampleTranslation", header: "Example Translation", width: 36 },
    { key: "level", header: "Level", width: 10 },
    { key: "topic", header: "Topic", width: 16 },
    { key: "partOfSpeech", header: "Part of Speech", width: 14 },
    { key: "deck", header: "Deck", width: 20 },
    { key: "tags", header: "Tags", width: 24 },
  ];

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF6C4CF1" },
  };
  headerRow.height = 24;

  const tagString = (deck.tags ?? []).join(", ");
  for (const word of words) {
    sheet.addRow({
      word: word.word,
      meaning: word.meaning,
      phoneticUs: word.phoneticUs || "",
      phoneticUk: word.phoneticUk || "",
      definition: word.definition || "",
      example: word.example || "",
      exampleTranslation: word.exampleTranslation || "",
      level: word.level || "B1",
      topic: word.topic || "general",
      partOfSpeech: word.partOfSpeech || "word",
      deck: deck.name,
      tags: tagString,
    });
  }

  const raw = await workbook.xlsx.writeBuffer();
  return Buffer.from(raw);
}

/** Export words in a deck to an Anki-compatible TSV format. */
export function exportDeckToAnki(deck: UserDeck, words: Word[]): string {
  const lines: string[] = [
    "#separator:tab",
    "#html:true",
    "#tags column:6",
    "#columns:Word\tMeaning\tPhonetics\tDefinition\tExample\tTags",
  ];

  const tags = (deck.tags ?? []).map((t) => t.replace(/\s+/g, "_")).join(" ");

  for (const word of words) {
    const front = word.word.replace(/\t/g, " ");
    const phonetics = [word.phoneticUs, word.phoneticUk].filter(Boolean).join(" / ").replace(/\t/g, " ");
    const meaning = word.meaning.replace(/\t/g, " ");
    const definition = (word.definition || "").replace(/\t/g, " ");
    const example = [word.example, word.exampleTranslation].filter(Boolean).join("<br>").replace(/\t/g, " ");

    lines.push(`${front}\t${meaning}\t${phonetics}\t${definition}\t${example}\t${tags}`);
  }

  return lines.join("\n");
}

export interface ImportWordRow {
  word: string;
  meaning: string;
  phoneticUs?: string;
  phoneticUk?: string;
  definition?: string;
  example?: string;
  exampleTranslation?: string;
  level?: Level;
  topic?: string;
  partOfSpeech?: string;
  /** Parsed from a dedicated type column, or inferred from the POS label. */
  type?: WordType;
  posClass?: PosClass;
}

export interface DeckImportResult {
  added: number;
  totalParsed: number;
  errors: string[];
}

/** Header labels (lowercase) used to map CSV/TSV columns by name. */
const HEADER_ALIASES = {
  word: ["word", "term", "từ", "tu", "từ vựng", "tu vung", "front", "english", "word (english)"],
  meaning: [
    "meaning",
    "nghĩa",
    "nghia",
    "back",
    "vietnamese",
    "tiếng việt",
    "tieng viet",
    "định nghĩa",
    "dinh nghia",
    "definition",
  ],
  phonetic: ["phonetic", "phonetics", "phiên âm", "phien am", "ipa", "pronunciation"],
  phoneticUs: ["phoneticus", "phonetic us", "us phonetic"],
  phoneticUk: ["phoneticuk", "phonetic uk", "uk phonetic"],
  definition: ["definition", "pattern", "usage", "định nghĩa", "dinh nghia"],
  example: ["example", "examples", "ví dụ", "vi du", "example sentence"],
  exampleTranslation: ["exampletranslation", "example translation", "dịch ví dụ", "dich vi du"],
  topic: ["topic", "chủ đề", "chu de"],
  partOfSpeech: ["part of speech", "partofspeech", "pos", "từ loại", "tu loai"],
  type: ["type", "word type", "wordtype", "loại từ", "loai tu"],
  level: ["level", "cấp độ", "cap do"],
} as const;

const KNOWN_HEADERS = new Set<string>(Object.values(HEADER_ALIASES).flat());

function pickHeaderIndex(
  headers: string[],
  aliases: readonly string[],
  used?: Set<number>
): number {
  for (const alias of aliases) {
    const index = headers.indexOf(alias);
    if (index >= 0 && !used?.has(index)) return index;
  }
  return -1;
}

/** Split delimited text into records, respecting quoted fields and escaped quotes. */
function splitDelimitedRecords(content: string, delimiter: string): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let field = "";
  let inQuotes = false;

  const pushField = () => {
    record.push(field);
    field = "";
  };
  const pushRecord = () => {
    pushField();
    records.push(record);
    record = [];
  };

  for (let i = 0; i < content.length; i++) {
    const char = content[i];
    if (inQuotes) {
      if (char === '"') {
        if (content[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === delimiter) {
      pushField();
    } else if (char === "\n") {
      pushRecord();
    } else if (char === "\r") {
      if (content[i + 1] !== "\n") pushRecord();
    } else {
      field += char;
    }
  }

  if (field !== "" || record.length > 0) pushRecord();
  return records;
}

/** Parse CSV or TSV text into word rows. */
export function parseTextRows(content: string): ImportWordRow[] {
  const clean = content.replace(/^\uFEFF/, "");
  const firstLine =
    clean.split(/\r?\n/).find((line) => line.trim() && !line.trimStart().startsWith("#")) ?? "";
  if (!firstLine) return [];

  // Detect tab vs comma delimiter from the first data line
  const delimiter = firstLine.includes("\t") ? "\t" : ",";

  const records = splitDelimitedRecords(clean, delimiter)
    .map((record) => record.map((cell) => cell.trim()))
    .filter((record) => record.some((cell) => cell !== ""))
    .filter((record) => !record[0].startsWith("#"));

  if (!records.length) return [];

  // A header row either names a word + meaning pair or contains at least
  // three known column labels (e.g. Term, Definition, Part of speech...).
  const headers = records[0].map((cell) => cell.toLowerCase());
  const knownHeaderCount = headers.filter((cell) => KNOWN_HEADERS.has(cell)).length;
  const hasWordColumn = HEADER_ALIASES.word.some((alias) => headers.includes(alias));
  const hasMeaningColumn = HEADER_ALIASES.meaning.some((alias) => headers.includes(alias));
  const hasHeader = (hasWordColumn && hasMeaningColumn) || knownHeaderCount >= 3;

  if (!hasHeader) {
    // Positional layout: word, meaning, phonetics, definition, example
    return records
      .map((cells) => {
        const word = cells[0] ?? "";
        const { type, posClass } = classifyImportedWord({ word });
        return {
          word,
          meaning: cells[1] ?? "",
          phoneticUs: cells[2] ?? "",
          definition: cells[3] ?? "",
          example: cells[4] ?? "",
          level: "B1" as Level,
          topic: "general",
          type,
          posClass,
        };
      })
      .filter((row) => row.word && row.meaning);
  }

  const used = new Set<number>();
  const takeIndex = (aliases: readonly string[]) => {
    const index = pickHeaderIndex(headers, aliases, used);
    if (index >= 0) used.add(index);
    return index;
  };

  const wordIndex = takeIndex(HEADER_ALIASES.word);
  const meaningIndex = takeIndex(HEADER_ALIASES.meaning);
  const definitionIndex = takeIndex(HEADER_ALIASES.definition);
  const exampleIndex = takeIndex(HEADER_ALIASES.example);
  const exampleTranslationIndex = takeIndex(HEADER_ALIASES.exampleTranslation);
  const phoneticUsIndex = takeIndex(HEADER_ALIASES.phoneticUs);
  const phoneticUkIndex = takeIndex(HEADER_ALIASES.phoneticUk);
  const phoneticIndex = takeIndex(HEADER_ALIASES.phonetic);
  const topicIndex = takeIndex(HEADER_ALIASES.topic);
  const partOfSpeechIndex = takeIndex(HEADER_ALIASES.partOfSpeech);
  const typeIndex = takeIndex(HEADER_ALIASES.type);
  const levelIndex = takeIndex(HEADER_ALIASES.level);

  const at = (cells: string[], index: number) => (index >= 0 ? cells[index] ?? "" : "");

  const rows: ImportWordRow[] = [];
  for (const cells of records.slice(1)) {
    const word = at(cells, wordIndex);
    const meaning = at(cells, meaningIndex);
    if (!word || !meaning) continue;

    const level = at(cells, levelIndex).toUpperCase();
    const partOfSpeech = at(cells, partOfSpeechIndex) || undefined;
    const { type, posClass } = classifyImportedWord({
      word,
      partOfSpeech,
      type: at(cells, typeIndex) || undefined,
    });
    rows.push({
      word,
      meaning,
      phoneticUs: at(cells, phoneticUsIndex) || at(cells, phoneticIndex),
      phoneticUk: at(cells, phoneticUkIndex),
      definition: at(cells, definitionIndex),
      example: at(cells, exampleIndex),
      exampleTranslation: at(cells, exampleTranslationIndex),
      level: /^[ABC][12]$/.test(level) ? (level as Level) : "B1",
      topic: at(cells, topicIndex) || "general",
      partOfSpeech,
      type,
      posClass,
    });
  }

  return rows;
}

/** Parse Excel buffer into word rows. */
export async function parseExcelRows(buffer: Buffer): Promise<ImportWordRow[]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as never);
  const sheet = workbook.worksheets[0];
  if (!sheet) return [];

  const headerRow = sheet.getRow(1);
  const headers: string[] = [];
  headerRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
    headers[colNumber - 1] = String(cell.value ?? "").toLowerCase().trim();
  });

  const used = new Set<number>();
  const takeCol = (aliases: readonly string[]) => {
    const index = pickHeaderIndex(headers, aliases, used);
    if (index >= 0) used.add(index);
    return index + 1; // Excel cells are 1-based; 0 means "not found"
  };

  const wordCol = takeCol(HEADER_ALIASES.word);
  const meaningCol = takeCol(HEADER_ALIASES.meaning);
  const definitionCol = takeCol(HEADER_ALIASES.definition);
  const exampleCol = takeCol(HEADER_ALIASES.example);
  const exampleTranslationCol = takeCol(HEADER_ALIASES.exampleTranslation);
  const phoneticUsCol = takeCol(HEADER_ALIASES.phoneticUs);
  const phoneticUkCol = takeCol(HEADER_ALIASES.phoneticUk);
  const phoneticCol = takeCol(HEADER_ALIASES.phonetic);
  const topicCol = takeCol(HEADER_ALIASES.topic);
  const partOfSpeechCol = takeCol(HEADER_ALIASES.partOfSpeech);
  const typeCol = takeCol(HEADER_ALIASES.type);
  const levelCol = takeCol(HEADER_ALIASES.level);

  const getVal = (row: ExcelJS.Row, col: number) => {
    if (!col) return "";
    const value = row.getCell(col).value;
    return value == null ? "" : String(value).trim();
  };

  const rows: ImportWordRow[] = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const word = getVal(row, wordCol);
    const meaning = getVal(row, meaningCol);
    if (!word || !meaning) return;

    const level = getVal(row, levelCol).toUpperCase();
    const partOfSpeech = getVal(row, partOfSpeechCol) || undefined;
    const { type, posClass } = classifyImportedWord({
      word,
      partOfSpeech,
      type: getVal(row, typeCol) || undefined,
    });
    rows.push({
      word,
      meaning,
      phoneticUs: getVal(row, phoneticUsCol) || getVal(row, phoneticCol),
      phoneticUk: getVal(row, phoneticUkCol),
      definition: getVal(row, definitionCol),
      example: getVal(row, exampleCol),
      exampleTranslation: getVal(row, exampleTranslationCol),
      level: /^[ABC][12]$/.test(level) ? (level as Level) : "B1",
      topic: getVal(row, topicCol) || "general",
      partOfSpeech,
      type,
      posClass,
    });
  });

  return rows;
}

/** Import parsed rows into user's dictionary and link them to the target deck. */
export async function importRowsIntoDeck(
  userId: string,
  deckId: string,
  rows: ImportWordRow[]
): Promise<DeckImportResult> {
  if (!isValidUserId(userId) || !rows.length) {
    return { added: 0, totalParsed: 0, errors: ["Dữ liệu không hợp lệ"] };
  }

  const wordsToAdd: string[] = [];
  const errors: string[] = [];
  const userWordCollection = await ensureUserWordsCollection();

  for (const row of rows) {
    try {
      const cleanWord = row.word.trim();
      if (!cleanWord) continue;

      const escapedWord = cleanWord.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

      // Check if user already added this word to their personal collection
      let wordId: string | null = null;
      let existingUserWord: Word | null = null;
      if (userWordCollection) {
        const found = await userWordCollection.findOne({
          userId,
          word: new RegExp(`^${escapedWord}$`, "i"),
        });
        if (found) {
          existingUserWord = found as unknown as Word;
          wordId = existingUserWord.id;
        }
      }

      if (existingUserWord) {
        // Imports made before the classifier landed stored every row as
        // `type: "word"` and left posClass empty. Re-importing the file repairs
        // that classification without touching fields the learner may have
        // edited by hand.
        const patch: Partial<Word> = {};
        if (
          row.type &&
          row.type !== "word" &&
          (!existingUserWord.type || existingUserWord.type === "word")
        ) {
          patch.type = row.type;
        }
        if (
          row.posClass &&
          row.posClass !== "other" &&
          (!existingUserWord.posClass || existingUserWord.posClass === "other")
        ) {
          patch.posClass = row.posClass;
        }
        if (row.partOfSpeech && !existingUserWord.partOfSpeech) {
          patch.partOfSpeech = row.partOfSpeech;
        }
        if (Object.keys(patch).length) {
          await updateUserWord(userId, existingUserWord.id, patch);
        }
      }

      if (!wordId) {
        // Look up dictionary word for enriching phonetic/audio/topic/level if missing
        const dictWord = (await WordModel.findOne({
          word: new RegExp(`^${escapedWord}$`, "i"),
        }).lean()) as unknown as Word | null;

        const cleanId = `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const newWord: Word = {
          id: cleanId,
          word: cleanWord,
          phoneticUs: row.phoneticUs || dictWord?.phoneticUs || "",
          phoneticUk: row.phoneticUk || dictWord?.phoneticUk || "",
          meaning: row.meaning.trim(),
          definition: row.definition || dictWord?.definition || "",
          example: row.example || dictWord?.example || "",
          exampleTranslation: row.exampleTranslation || dictWord?.exampleTranslation || "",
          level: (row.level || dictWord?.level || "B1") as Word["level"],
          topic: row.topic || dictWord?.topic || "general",
          partOfSpeech: row.partOfSpeech || dictWord?.partOfSpeech || "word",
          posClass: row.posClass ?? dictWord?.posClass,
          type:
            row.type ??
            dictWord?.type ??
            (cleanWord.includes(" ") ? ("phrase" as WordType) : ("word" as WordType)),
          imageUrl: dictWord?.imageUrl || "",
          imageCredit: dictWord?.imageCredit || "",
          audioUs: dictWord?.audioUs || "",
          audioUk: dictWord?.audioUk || "",
          synonyms: dictWord?.synonyms || [],
          antonyms: dictWord?.antonyms || [],
          collocations: dictWord?.collocations || [],
          source: "manual",
          createdAt: new Date().toISOString(),
        };

        await insertUserWord(userId, newWord);
        wordId = cleanId;
      }

      if (wordId && !wordsToAdd.includes(wordId)) {
        wordsToAdd.push(wordId);
      }
    } catch (err) {
      errors.push(`Lỗi khi nhập "${row.word}": ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (wordsToAdd.length > 0) {
    await addWordsToDeck(userId, deckId, wordsToAdd);
  }

  return {
    added: wordsToAdd.length,
    totalParsed: rows.length,
    errors,
  };
}
