import ExcelJS from "exceljs";
import { connectDB, isDbConfigured } from "@/lib/db";
import { parseDeckCreate, parseDeckPatch, parseDeckWordIds } from "@/lib/deck-input";
import { UserDeckModel } from "@/lib/models/UserDeck";
import { WordModel } from "@/lib/models/Word";
import { ensureUserWordsCollection, findUserWords, insertUserWord, isValidUserId } from "@/lib/user-words";
import type { Level, UserDeck, Word, WordType } from "@/lib/types";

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
}

export interface DeckImportResult {
  added: number;
  totalParsed: number;
  errors: string[];
}

/** Parse CSV or TSV text into word rows. */
export function parseTextRows(content: string): ImportWordRow[] {
  const lines = content.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  if (!lines.length) return [];

  // Detect tab vs comma delimiter
  const firstLine = lines[0];
  const isTab = firstLine.includes("\t");
  const delimiter = isTab ? "\t" : ",";

  const rows: ImportWordRow[] = [];
  const startIndex = firstLine.toLowerCase().includes("word") ? 1 : 0;

  for (let i = startIndex; i < lines.length; i++) {
    const parts = lines[i].split(delimiter).map((p) => p.trim().replace(/^"|"$/g, ""));
    const word = parts[0];
    const meaning = parts[1];
    if (!word || !meaning) continue;

    rows.push({
      word,
      meaning,
      phoneticUs: parts[2] || "",
      definition: parts[3] || "",
      example: parts[4] || "",
      level: "B1",
      topic: "general",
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

  const rows: ImportWordRow[] = [];
  const headerMap = new Map<string, number>();

  const firstRow = sheet.getRow(1);
  firstRow.eachCell((cell, colNumber) => {
    const text = String(cell.value ?? "").toLowerCase().trim();
    if (text) headerMap.set(text, colNumber);
  });

  const getVal = (row: ExcelJS.Row, keys: string[]) => {
    for (const k of keys) {
      const col = headerMap.get(k);
      if (col) {
        const val = row.getCell(col).value;
        if (val) return String(val).trim();
      }
    }
    return "";
  };

  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const word = getVal(row, ["word", "từ", "tu", "word (english)"]);
    const meaning = getVal(row, ["meaning", "nghĩa", "nghia"]);
    if (!word || !meaning) return;

    rows.push({
      word,
      meaning,
      phoneticUs: getVal(row, ["phoneticus", "phiên âm", "us"]),
      phoneticUk: getVal(row, ["phoneticuk", "uk"]),
      definition: getVal(row, ["definition", "định nghĩa"]),
      example: getVal(row, ["example", "ví dụ"]),
      exampleTranslation: getVal(row, ["exampletranslation", "dịch ví dụ"]),
      level: (getVal(row, ["level", "cấp độ"]) as Level) || "B1",
      topic: getVal(row, ["topic", "chủ đề"]) || "general",
      partOfSpeech: getVal(row, ["partofspeech", "từ loại"]) || "word",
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
      if (userWordCollection) {
        const existingUserWord = await userWordCollection.findOne({
          userId,
          word: new RegExp(`^${escapedWord}$`, "i"),
        });
        if (existingUserWord) {
          wordId = (existingUserWord as unknown as Word).id;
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
          type: "word" as WordType,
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
