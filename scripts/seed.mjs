/**
 * Seed the Lexio vocabulary dataset into MongoDB.
 *
 * Usage:
 *   node scripts/seed.mjs
 *   npm run seed
 *
 * Reads MONGODB_URI from .env.local (or the process environment).
 */
import dns from "node:dns";
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import mongoose from "mongoose";

const root = process.cwd();
const envFile = path.join(root, ".env.local");

async function loadEnv() {
  try {
    const raw = await fs.readFile(envFile, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
      if (!match) continue;
      const [, key, value] = match;
      if (!process.env[key]) {
        process.env[key] = value.replace(/^['"]|['"]$/g, "");
      }
    }
  } catch {
    // .env.local is optional when the environment is already populated
  }
}

const WordSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    word: { type: String, required: true, index: true },
    phoneticUs: { type: String, default: "" },
    phoneticUk: { type: String, default: "" },
    meaning: { type: String, required: true },
    meaningEn: { type: String, default: "" },
    meaningZh: { type: String, default: "" },
    definition: { type: String, default: "" },
    example: { type: String, default: "" },
    exampleTranslation: { type: String, default: "" },
    level: { type: String, required: true, index: true },
    topic: { type: String, required: true, index: true },
    partOfSpeech: { type: String, default: "word" },
    posClass: { type: String, default: "other", index: true },
    type: { type: String, default: "word", index: true },
    imageUrl: { type: String, default: "" },
    imageCredit: { type: String, default: "" },
    audioUs: { type: String, default: "" },
    audioUk: { type: String, default: "" },
    synonyms: { type: [String], default: [] },
    antonyms: { type: [String], default: [] },
    collocations: { type: [String], default: [] },
    source: { type: String, default: "manual", index: true },
    createdAt: { type: String, default: () => new Date().toISOString() },
  },
  { timestamps: false, versionKey: false }
);

WordSchema.index({ level: 1, topic: 1, source: 1 });

async function main() {
  await loadEnv();

  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error("MONGODB_URI is missing. Add it to .env.local first.");
    process.exit(1);
  }

  const wordsPath = path.join(root, "scripts", "data", "words.json");
  const raw = await fs.readFile(wordsPath, "utf8");
  const words = JSON.parse(raw);
  console.log(`Loaded ${words.length.toLocaleString("en-US")} words from scripts/data/words.json`);

  const Word = mongoose.models.Word || mongoose.model("Word", WordSchema);

  // Atlas needs SRV lookups; some Windows setups inherit a loopback stub resolver.
  const dnsServers = process.env.MONGODB_DNS_SERVERS?.split(",")
    .map((server) => server.trim())
    .filter(Boolean);
  if (dnsServers?.length) {
    dns.setServers(dnsServers);
  } else if (dns.getServers().every((server) => server === "127.0.0.1" || server === "::1")) {
    dns.setServers(["8.8.8.8", "1.1.1.1"]);
  }

  console.log("Connecting to MongoDB...");
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
  console.log("Connected. Ensuring indexes...");
  await Word.createIndexes();

  const operations = words.map((word) => ({
    updateOne: {
      filter: { id: word.id },
      update: { $set: word },
      upsert: true,
    },
  }));

  let done = 0;
  for (let i = 0; i < operations.length; i += 500) {
    const batch = operations.slice(i, i + 500);
    await Word.bulkWrite(batch, { ordered: false });
    done += batch.length;
    process.stdout.write(`\rSeeded ${done.toLocaleString("en-US")} / ${words.length.toLocaleString("en-US")}`);
  }

  const total = await Word.countDocuments();
  console.log(`\nDone. MongoDB now contains ${total.toLocaleString("en-US")} words.`);
  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error("\nSeeding failed:", error instanceof Error ? error.message : error);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
