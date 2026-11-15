import ExcelJS from "exceljs";
import { LEVEL_ORDER, TOPIC_KEYS } from "@/data/topics";
import type { AdminWord, Level, Word, WordType } from "@/lib/types";

/**
 * The spreadsheet bridge for the word manager: one workbook format serves both
 * directions, so an exported file can be edited and imported back unchanged.
 * Headers are stable English keys; a few Vietnamese aliases are accepted on
 * import so hand-made sheets still work.
 */

const COLUMNS: Array<{ key: string; header: string; width: number; aliases: string[] }> = [
  { key: "id", header: "id", width: 22, aliases: ["mã", "ma"] },
  { key: "word", header: "word", width: 22, aliases: ["từ", "tu", "từ vựng", "word (english)"] },
  { key: "phoneticUs", header: "phoneticUs", width: 18, aliases: ["phiên âm us", "phien am us", "us"] },
  { key: "phoneticUk", header: "phoneticUk", width: 18, aliases: ["phiên âm uk", "phien am uk", "uk"] },
  { key: "meaning", header: "meaning", width: 28, aliases: ["nghĩa", "nghia", "nghĩa tiếng việt"] },
  { key: "definition", header: "definition", width: 36, aliases: ["định nghĩa", "dinh nghia"] },
  { key: "example", header: "example", width: 40, aliases: ["ví dụ", "vi du", "câu ví dụ"] },
  {
    key: "exampleTranslation",
    header: "exampleTranslation",
    width: 36,
    aliases: ["dịch ví dụ", "dich vi du", "nghĩa câu ví dụ"],
  },
  { key: "level", header: "level", width: 10, aliases: ["cấp độ", "cap do", "cefr"] },
  { key: "topic", header: "topic", width: 16, aliases: ["chủ đề", "chu de"] },
  { key: "partOfSpeech", header: "partOfSpeech", width: 14, aliases: ["từ loại", "tu loai", "pos"] },
  { key: "type", header: "type", width: 14, aliases: ["loại", "loai"] },
  { key: "imageUrl", header: "imageUrl", width: 32, aliases: ["ảnh", "anh", "image"] },
  { key: "synonyms", header: "synonyms", width: 24, aliases: ["từ đồng nghĩa", "tu dong nghia"] },
  { key: "antonyms", header: "antonyms", width: 24, aliases: ["từ trái nghĩa", "tu trai nghia"] },
  { key: "collocations", header: "collocations", width: 28, aliases: ["cụm từ", "cum tu"] },
];

const LEVELS = new Set<string>(LEVEL_ORDER);
const TYPES = new Set<WordType>(["word", "phrase", "idiom", "phrasal-verb"]);
const TOPICS = new Set<string>(TOPIC_KEYS);

export interface WordImportRow {
  /** 1-based row number in the sheet, for error messages. */
  row: number;
  id?: string;
  word: string;
  meaning: string;
  phoneticUs: string;
  phoneticUk: string;
  definition: string;
  example: string;
  exampleTranslation: string;
  level: Level;
  topic: string;
  partOfSpeech: string;
  type: WordType;
  imageUrl: string;
  synonyms: string[];
  antonyms: string[];
  collocations: string[];
}

export interface WordImportParse {
  rows: WordImportRow[];
  errors: Array<{ row: number; message: string }>;
  ignored: number;
}

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") {
    if ("text" in value && typeof value.text === "string") return value.text.trim();
    if ("richText" in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text).join("").trim();
    }
    if ("result" in value) return cellText(value.result as ExcelJS.CellValue);
    if ("hyperlink" in value && typeof value.hyperlink === "string") return value.hyperlink.trim();
  }
  return "";
}

function splitList(value: string) {
  return value
    .split(/[,;|\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeHeader(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Builds the workbook the manager downloads (or the empty template). */
export async function buildWordWorkbook(words: Array<Word | AdminWord>, template = false) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Lexio";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("words", {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  sheet.columns = COLUMNS.map((column) => ({
    header: column.header,
    key: column.key,
    width: column.width,
  }));

  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: "FFF3F5FB" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF6C4CF1" } };
  header.alignment = { vertical: "middle" };
  header.height = 22;

  if (!template) {
    for (const word of words) {
      sheet.addRow({
        id: word.id,
        word: word.word,
        phoneticUs: word.phoneticUs,
        phoneticUk: word.phoneticUk,
        meaning: word.meaning,
        definition: word.definition,
        example: word.example,
        exampleTranslation: word.exampleTranslation,
        level: word.level,
        topic: word.topic,
        partOfSpeech: word.partOfSpeech,
        type: word.type,
        imageUrl: word.imageUrl,
        synonyms: word.synonyms.join(", "),
        antonyms: word.antonyms.join(", "),
        collocations: word.collocations.join(", "),
      });
    }
  }

  sheet.autoFilter = { from: "A1", to: `${String.fromCharCode(64 + COLUMNS.length)}1` };

  // A second sheet documents the format without ever being imported.
  const guide = workbook.addWorksheet("guide");
  guide.columns = [{ width: 22 }, { width: 90 }];
  guide.addRow(["Column", "Notes"]);
  guide.getRow(1).font = { bold: true };
  guide.addRow(["id", "Leave empty to create a new word. Keep it to update an existing row."]);
  guide.addRow(["word", "Required. The English word or phrase."]);
  guide.addRow(["meaning", "Required. Vietnamese meaning."]);
  guide.addRow(["level", `One of ${LEVEL_ORDER.join(", ")}. Defaults to B1.`]);
  guide.addRow(["topic", `One of ${TOPIC_KEYS.join(", ")}. Defaults to general.`]);
  guide.addRow(["type", "word, phrase, idiom or phrasal-verb."]);
  guide.addRow(["synonyms/antonyms/collocations", "Separate items with a comma."]);
  guide.addRow(["Other columns", "Optional; empty cells keep the current value when updating."]);
  guide.addRow([
    "Import target",
    "Rows always land in the shared dictionary. A known id, or a word that already exists, is updated instead of duplicated.",
  ]);

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

/** Reads the first sheet and turns it into validated rows for the importer. */
export async function parseWordWorkbook(buffer: Buffer): Promise<WordImportParse> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error("empty workbook");

  const byHeader = new Map<string, string>();
  for (const column of COLUMNS) {
    byHeader.set(normalizeHeader(column.header), column.key);
    for (const alias of column.aliases) byHeader.set(normalizeHeader(alias), column.key);
  }

  const headerRow = sheet.getRow(1);
  const indexToKey = new Map<number, string>();
  headerRow.eachCell({ includeEmpty: false }, (cell, col) => {
    const key = byHeader.get(normalizeHeader(cellText(cell.value)));
    if (key) indexToKey.set(col, key);
  });
  if (!Array.from(indexToKey.values()).includes("word")) {
    throw new Error("missing word column");
  }

  const rows: WordImportRow[] = [];
  const errors: Array<{ row: number; message: string }> = [];
  let ignored = 0;

  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return;
    const values: Record<string, string> = {};
    row.eachCell({ includeEmpty: false }, (cell, col) => {
      const key = indexToKey.get(col);
      if (key) values[key] = cellText(cell.value);
    });

    const word = values.word ?? "";
    const meaning = values.meaning ?? "";
    if (!word && !meaning) {
      ignored += 1;
      return;
    }
    if (!word || !meaning) {
      errors.push({ row: rowNumber, message: "word and meaning are required" });
      return;
    }

    const rawLevel = (values.level ?? "").toUpperCase();
    const level: Level = LEVELS.has(rawLevel) ? (rawLevel as Level) : "B1";
    const rawTopic = (values.topic ?? "").trim().toLowerCase();
    const topic = TOPICS.has(rawTopic) ? rawTopic : "general";
    const rawType = (values.type ?? "").trim().toLowerCase() as WordType;
    const type: WordType = TYPES.has(rawType)
      ? rawType
      : word.includes(" ")
        ? "phrase"
        : "word";

    rows.push({
      row: rowNumber,
      id: values.id || undefined,
      word,
      meaning,
      phoneticUs: values.phoneticUs ?? "",
      phoneticUk: values.phoneticUk ?? "",
      definition: values.definition ?? "",
      example: values.example ?? "",
      exampleTranslation: values.exampleTranslation ?? "",
      level,
      topic,
      partOfSpeech: values.partOfSpeech || "noun",
      type,
      imageUrl: values.imageUrl ?? "",
      synonyms: splitList(values.synonyms ?? ""),
      antonyms: splitList(values.antonyms ?? ""),
      collocations: splitList(values.collocations ?? ""),
    });
  });

  return { rows, errors, ignored };
}
