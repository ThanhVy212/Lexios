/**
 * Migrate achievement claims to the sparse per-user document.
 *
 * Old shape: one `user_achievements` document per account with an `achievements`
 * array holding *every* catalogue id (`claimedAt: null` on unearned rows), plus
 * the even older `achievements` collection with one row per claim.
 *
 * New shape: one small document per account, listing only claims:
 *
 *   { userId, claims: [{ id, claimedAt }], showcase: [...] }
 *
 * Usage:
 *   node scripts/migrate-achievements.mjs           # migrate (keeps the old collection)
 *   node scripts/migrate-achievements.mjs --drop    # migrate, then drop the old one
 *   npm run migrate:achievements
 *
 * The catalogue lives in `src/lib/achievements.ts`; its ids are read from there
 * so unknown legacy ids can be reported and skipped.
 */
import dns from "node:dns";
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import mongoose from "mongoose";

const LEGACY = "achievements";
const TARGET = "user_achievements";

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

/** The 54 catalogue ids, in catalogue order. */
async function readCatalogueIds() {
  const source = await fs.readFile(
    path.join(root, "src", "lib", "achievements.ts"),
    "utf8"
  );
  return [...source.matchAll(/^ {4}id: "([^"]+)"/gm)].map((match) => match[1]);
}

/** Add every earned claim of `rows` to a userId → (id → date) map. */
function collectClaims(byUser, userId, rows, ids, known) {
  let claims = byUser.get(userId);
  if (!claims) {
    claims = new Map();
    byUser.set(userId, claims);
  }
  for (const row of rows) {
    const id = row.id ?? row.achievementId;
    const at = row.claimedAt ?? row.unlockedAt;
    if (!id || !at) continue;
    if (!ids.includes(id)) {
      if (!known.has(id)) {
        console.warn(`Skipping unknown achievement "${id}".`);
        known.add(id);
      }
      continue;
    }
    // A stored claim always wins over a null legacy row; earliest date is kept.
    if (!claims.has(id) || new Date(at) < new Date(claims.get(id))) {
      claims.set(id, at);
    }
  }
}

async function main() {
  await loadEnv();

  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error("MONGODB_URI is missing. Add it to .env.local first.");
    process.exit(1);
  }

  const ids = await readCatalogueIds();
  if (!ids.length) {
    console.error(`Could not read any achievement id from src/lib/achievements.ts`);
    process.exit(1);
  }
  console.log(`Catalogue: ${ids.length} achievement(s).`);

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

  const legacyExists = await db.listCollections({ name: LEGACY }).hasNext();
  const legacy = legacyExists ? await db.collection(LEGACY).find({}).toArray() : [];
  console.log(`Found ${legacy.length} legacy claim row(s).`);

  const target = db.collection(TARGET);
  const existing = await target.find({}).toArray();
  console.log(`Found ${existing.length} existing per-user document(s).`);

  // userId (string) -> achievementId -> claim date.
  const byUser = new Map();
  const showcaseByUser = new Map();
  const known = new Set();

  for (const doc of existing) {
    const userId = String(doc.userId);
    if (Array.isArray(doc.showcase)) {
      showcaseByUser.set(userId, doc.showcase.filter((id) => typeof id === "string"));
    }
    collectClaims(byUser, userId, doc.claims ?? [], ids, known);
    // The old embedded catalogue: null rows are unearned and simply dropped.
    collectClaims(byUser, userId, doc.achievements ?? [], ids, known);
  }
  for (const row of legacy) {
    if (!row.userId) continue;
    collectClaims(byUser, String(row.userId), [row], ids, known);
  }

  await target.createIndex({ userId: 1 }, { unique: true, name: "user_unique" });

  let written = 0;
  let removed = 0;
  for (const [userId, claimMap] of byUser) {
    // A profile slot must point at a claimed plate; stale ids are dropped.
    const showcase = (showcaseByUser.get(userId) ?? []).filter((id) => claimMap.has(id));
    if (!claimMap.size && !showcase.length) {
      // Old seeding left documents with no claims at all; they are just cruft.
      await target.deleteOne({ userId: new mongoose.Types.ObjectId(userId) });
      removed += 1;
      continue;
    }

    // Catalogue order keeps the document stable when read back.
    const claims = ids
      .filter((id) => claimMap.has(id))
      .map((id) => ({ id, claimedAt: new Date(claimMap.get(id)) }));

    const now = new Date();
    await target.updateOne(
      { userId: new mongoose.Types.ObjectId(userId) },
      {
        $set: { claims, showcase, updatedAt: now },
        $setOnInsert: { createdAt: now },
        $unset: { achievements: "" },
      },
      { upsert: true }
    );
    written += 1;
    console.log(`  ${userId}: ${claims.length} claim(s), ${showcase.length} showcase slot(s)`);
  }

  if (legacyExists && dropOld) {
    await db.collection(LEGACY).drop();
    console.log(`Dropped ${LEGACY}.`);
  }

  console.log(`\nDone. Wrote ${written} document(s), removed ${removed} empty one(s).`);
  if (legacyExists && !dropOld) {
    console.log(`Old collection "${LEGACY}" was kept. Re-run with --drop to remove it.`);
  }
  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error("\nMigration failed:", error instanceof Error ? error.message : error);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
