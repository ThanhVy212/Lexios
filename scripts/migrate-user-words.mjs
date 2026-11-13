/**
 * Move every legacy per-account collection (`user_words_<userId>`) into the
 * single `user_words` collection, tagging each document with its owner.
 *
 * Usage:
 *   node scripts/migrate-user-words.mjs           # copy (keeps the old collections)
 *   node scripts/migrate-user-words.mjs --drop    # copy, then drop the old ones
 *   npm run migrate:user-words
 *
 * Reads MONGODB_URI from .env.local (or the process environment). The copy is
 * idempotent: rows are upserted on `{ userId, id }`, so running it twice is safe.
 */
import dns from "node:dns";
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import mongoose from "mongoose";

const LEGACY_PREFIX = "user_words_";
const TARGET = "user_words";
const BATCH = 500;

const root = process.cwd();
const envFile = path.join(root, ".env.local");
const dropOld = process.argv.includes("--drop");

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

function isValidUserId(userId) {
  return /^[A-Za-z0-9_-]{1,64}$/.test(userId);
}

async function main() {
  await loadEnv();

  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error("MONGODB_URI is missing. Add it to .env.local first.");
    process.exit(1);
  }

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
  const db = mongoose.connection.db;
  const target = db.collection(TARGET);

  const names = (await db.listCollections().toArray())
    .map((info) => info.name)
    .filter((name) => name.startsWith(LEGACY_PREFIX) && name !== TARGET);

  if (!names.length) {
    console.log(`No legacy ${LEGACY_PREFIX}<userId> collections found. Nothing to migrate.`);
  } else {
    console.log(`Found ${names.length} legacy collection(s). Copying into "${TARGET}"...`);
  }

  let migrated = 0;
  let skipped = 0;

  for (const name of names) {
    const userId = name.slice(LEGACY_PREFIX.length);
    if (!isValidUserId(userId)) {
      console.warn(`Skipping "${name}": not a valid account id.`);
      skipped += 1;
      continue;
    }

    const docs = await db.collection(name).find({}).toArray();
    const operations = [];
    for (const doc of docs) {
      const word = { ...doc };
      delete word._id;
      const previousOwner = word.userId;
      delete word.userId;
      if (!word.id) continue;
      operations.push({
        updateOne: {
          filter: { userId, id: word.id },
          update: { $set: { ...word, userId } },
          upsert: true,
        },
      });
      if (previousOwner && previousOwner !== userId) {
        console.warn(`  ${name}: word ${word.id} was tagged with another owner, rewritten.`);
      }
    }

    for (let i = 0; i < operations.length; i += BATCH) {
      await target.bulkWrite(operations.slice(i, i + BATCH), { ordered: false });
    }
    migrated += operations.length;
    console.log(`  ${name}: ${operations.length} word(s) -> userId ${userId}`);

    if (dropOld) {
      await db.collection(name).drop();
      console.log(`  dropped ${name}`);
    }
  }

  // The runtime creates these too; doing it here means the indexes exist before
  // the first request after the deployment.
  await target.createIndex({ userId: 1, id: 1 }, { unique: true, name: "user_id_unique" });
  await target.createIndex({ userId: 1, topic: 1, level: 1 }, { name: "user_topic_level" });
  await target.createIndex({ userId: 1, word: 1 }, { name: "user_word_lookup" });

  console.log(`\nDone. Copied ${migrated} word(s) from ${names.length - skipped} account(s).`);
  if (names.length && !dropOld) {
    console.log("Old collections were kept. Re-run with --drop to remove them.");
  }
  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error("\nMigration failed:", error instanceof Error ? error.message : error);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
