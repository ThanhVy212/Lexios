/**
 * Build the combined Lexio vocabulary dataset.
 *
 * Sources:
 *   - scripts/data/words-base.json  : curated CEFR/IELTS/TOEIC dictionary (with definitions, examples, audio)
 *   - scripts/data/extra-vocab.txt  : compact additions (word | meaning | pos | level | topic | type)
 *
 * Output:
 *   - scripts/data/words.json       : deduplicated dataset consumed by scripts/seed.mjs and POST /api/seed
 *
 * Usage: node scripts/build-vocab.mjs
 */
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const root = process.cwd();
const dataDir = path.join(root, "scripts", "data");
const basePath = path.join(dataDir, "words-base.json");
const extraPath = path.join(dataDir, "extra-vocab.txt");
const outPath = path.join(dataDir, "words.json");

const VALID_LEVELS = new Set(["A1", "A2", "B1", "B2", "C1", "C2"]);
const VALID_TYPES = new Set(["word", "phrase", "idiom", "phrasal-verb"]);

function slugify(value) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function keyOf(word) {
  return word
    .trim()
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/\s+/g, " ");
}

async function readExtras() {
  let raw = "";
  try {
    raw = await fs.readFile(extraPath, "utf8");
  } catch {
    return [];
  }

  const rows = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const [word, meaning, pos, level, topic, type] = trimmed.split("|").map((part) => (part ?? "").trim());
    if (!word || !meaning) continue;
    if (!VALID_LEVELS.has(level)) continue;
    rows.push({
      word,
      meaning,
      partOfSpeech: pos || "word",
      level,
      topic: topic || "general",
      type: VALID_TYPES.has(type) ? type : word.includes(" ") ? "phrase" : "word",
    });
  }
  return rows;
}

async function main() {
  const base = JSON.parse(await fs.readFile(basePath, "utf8"));
  const extras = await readExtras();

  const seenWords = new Set();
  const seenIds = new Set();
  const merged = [];

  for (const word of base) {
    const key = keyOf(word.word);
    if (seenWords.has(key)) continue;
    seenWords.add(key);
    seenIds.add(word.id);
    merged.push(word);
  }

  let added = 0;
  let skipped = 0;
  for (const row of extras) {
    const key = keyOf(row.word);
    if (seenWords.has(key)) {
      skipped += 1;
      continue;
    }
    seenWords.add(key);

    let id = slugify(row.word) || `entry-${merged.length}`;
    if (seenIds.has(id)) id = `${id}-${merged.length}`;
    seenIds.add(id);

    merged.push({
      word: row.word,
      phoneticUs: "",
      phoneticUk: "",
      meaning: row.meaning,
      definition: "",
      example: "",
      exampleTranslation: "",
      level: row.level,
      topic: row.topic,
      partOfSpeech: row.partOfSpeech,
      type: row.type,
      imageUrl: "",
      imageCredit: "",
      audioUs: "",
      audioUk: "",
      synonyms: [],
      antonyms: [],
      collocations: [],
      source: "curated",
      id,
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    added += 1;
  }

  await fs.writeFile(outPath, JSON.stringify(merged, null, 0), "utf8");

  const levels = {};
  const topics = {};
  const types = {};
  for (const word of merged) {
    levels[word.level] = (levels[word.level] ?? 0) + 1;
    topics[word.topic] = (topics[word.topic] ?? 0) + 1;
    types[word.type] = (types[word.type] ?? 0) + 1;
  }

  console.log(`Base entries          : ${base.length.toLocaleString("en-US")}`);
  console.log(`Extra rows read       : ${extras.length.toLocaleString("en-US")}`);
  console.log(`Extra entries added   : ${added.toLocaleString("en-US")} (skipped duplicates: ${skipped})`);
  console.log(`Total unique entries  : ${merged.length.toLocaleString("en-US")}`);
  console.log(`Levels                : ${JSON.stringify(levels)}`);
  console.log(`Types                 : ${JSON.stringify(types)}`);
  console.log(`Topics                : ${Object.keys(topics).length}`);
  console.log(
    Object.entries(topics)
      .sort((a, b) => b[1] - a[1])
      .map(([key, count]) => `  ${key} (${count})`)
      .join("\n")
  );
  console.log(`Wrote                 : ${path.relative(root, outPath)}`);
}

main().catch((error) => {
  console.error("Build failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
