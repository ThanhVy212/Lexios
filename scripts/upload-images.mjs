/**
 * Upload the topic illustrations in public/assets/images to Cloudinary and
 * write the resulting URL map to src/data/topic-images.json.
 *
 * Usage:
 *   node scripts/upload-images.mjs          # upload everything, write the map
 *   node scripts/upload-images.mjs --dry    # only print what would be uploaded
 *
 * Requires CLOUDINARY_CLOUD_NAME / CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET
 * in .env.local (or the process environment).
 */
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { v2 as cloudinary } from "cloudinary";

const root = process.cwd();
const imagesDir = path.join(root, "public", "assets", "images");
const outPath = path.join(root, "src", "data", "topic-images.json");
const IMAGE_EXT = new Set([".jpg", ".jpeg", ".png", ".webp", ".avif", ".gif"]);
const dryRun = process.argv.includes("--dry");

async function loadEnv() {
  try {
    const raw = await fs.readFile(path.join(root, ".env.local"), "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
      if (!match) continue;
      const [, key, value] = match;
      if (!process.env[key]) process.env[key] = value.replace(/^['"]|['"]$/g, "");
    }
  } catch {
    // optional when the environment is already populated
  }
}

function slugify(value) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

async function listImages() {
  const entries = await fs.readdir(imagesDir, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .filter((entry) => IMAGE_EXT.has(path.extname(entry.name).toLowerCase()))
    .map((entry) => entry.name)
    .sort();
}

async function main() {
  await loadEnv();

  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret) {
    console.error("Cloudinary credentials are missing. Add them to .env.local first.");
    process.exit(1);
  }

  cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true });

  const files = await listImages();
  console.log(`Found ${files.length} images in public/assets/images`);

  if (dryRun) {
    for (const file of files) console.log(`  would upload ${file} -> lexio/topics/${slugify(path.parse(file).name)}`);
    return;
  }

  const map = {};
  const failures = [];
  const seen = new Set();

  for (const file of files) {
    const base = slugify(path.parse(file).name);
    if (seen.has(base)) continue;
    seen.add(base);
    try {
      const result = await cloudinary.uploader.upload(path.join(imagesDir, file), {
        public_id: base,
        folder: "lexio/topics",
        overwrite: true,
        invalidate: true,
        resource_type: "image",
      });
      map[base] = result.secure_url;
      process.stdout.write(`\ruploaded ${Object.keys(map).length}/${files.length} ${file}          `);
    } catch (error) {
      failures.push({ file, message: error instanceof Error ? error.message : String(error) });
    }
  }

  console.log("");
  await fs.writeFile(outPath, `${JSON.stringify(map, null, 2)}\n`, "utf8");
  console.log(`Wrote ${Object.keys(map).length} URLs to ${path.relative(root, outPath)}`);

  if (failures.length) {
    console.log(`\n${failures.length} uploads failed:`);
    for (const failure of failures) console.log(`  ${failure.file}: ${failure.message}`);
  }
}

main().catch((error) => {
  console.error("Upload failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
