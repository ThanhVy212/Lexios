/**
 * Badge plates arrive with the tier numeral (`#Streak_count`, one path per plate)
 * drawn into the artwork. The app shows the account's real streak instead, so
 * this script hides that path and records where its ink sits — that geometry is
 * what `StreakBadge` uses to place the live number.
 *
 * The live number keeps the artwork's lettering: `streak-count.svg` holds the
 * ten stylised digits, and their outlines are extracted into
 * `src/data/streak-digits.json` so a badge can compose any streak from them
 * instead of falling back to a UI font.
 *
 * The plates also animate themselves: the halo, heat and sparks are keyframed
 * inside the SVG, so the CSS opt-out used elsewhere never reached them. The
 * script adds one reduced-motion rule to each plate's own stylesheet.
 *
 * Running it again is safe: hidden plates are skipped and already guarded ones
 * are left alone.
 */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ASSET_DIR = path.join("public", "assets", "streak-badge");
const COUNT_FILE = path.join("src", "data", "streak-count.json");
const DIGIT_FILE = path.join("src", "data", "streak-digits.json");
const DIGIT_SHEET = path.join(ASSET_DIR, "streak-count.svg");
const STILL = "@media (prefers-reduced-motion: reduce) { svg * { animation: none !important; } }";

// Rasterise a probe this many times larger than the artwork so its ink box is
// measured to a fraction of a viewBox unit.
const SCALE = 8;

const round = (value) => Math.round(value * 100) / 100;

/** Alpha-scans one rendered path and returns its ink box, in probe pixels. */
async function inkBox(viewBox, d, transform) {
  const [, w, h] = viewBox.map(Number);
  const probe = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w * SCALE}" height="${h * SCALE}"><path transform="${transform}" fill="#000" d="${d}"/></svg>`;
  const { data, info } = await sharp(Buffer.from(probe)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });

  let minX = info.width;
  let minY = info.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < info.height; y += 1) {
    for (let x = 0; x < info.width; x += 1) {
      if (data[(y * info.width + x) * 4 + 3] < 8) continue;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  return maxX < 0 ? null : { minX, minY, maxX, maxY };
}

/** The digit sheet, converted to one entry per numeral for the badge to compose. */
async function readDigits() {
  if (!fs.existsSync(DIGIT_SHEET)) return null;
  const source = fs.readFileSync(DIGIT_SHEET, "utf8");
  const viewBox = source.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  if (!viewBox) return null;

  const digits = {};
  let cap = 0;
  const groups = source.matchAll(
    /<g id="digit-(\d)" transform="translate\(([-\d.]+) ([-\d.]+)\)">([\s\S]*?)<\/g>/g
  );
  for (const [, char, tx, ty, inner] of groups) {
    const pathData = inner.match(/<path[^>]*\sd="([^"]*)"/);
    if (!pathData) continue;
    const d = pathData[1];
    const box = await inkBox(viewBox, d, `translate(${tx} ${ty})`);
    if (!box) continue;

    const minX = box.minX / SCALE;
    const minY = box.minY / SCALE;
    digits[char] = {
      // Path data stays in the sheet's coordinates; dx/dy shift the ink box to
      // the origin so the badge can lay digits out side by side, and `w` is the
      // ink width used as the advance.
      d,
      dx: round(Number(tx) - minX),
      dy: round(Number(ty) - minY),
      w: round((box.maxX - box.minX + 1) / SCALE),
    };
    cap = Math.max(cap, (box.maxY - box.minY + 1) / SCALE);
  }

  if (Object.keys(digits).length !== 10) return null;
  const ordered = Object.fromEntries(Object.entries(digits).sort(([a], [b]) => Number(a) - Number(b)));
  // Digits have no descenders, so the tallest ink box is the cap height and the
  // gap is a tenth of it — wide enough to separate two strokes, tight enough to
  // read as one number.
  return { height: round(cap), gap: round(cap * 0.1), digits: ordered };
}

/* ------------------------------------------------------------------ plates */

const existing = fs.existsSync(COUNT_FILE) ? JSON.parse(fs.readFileSync(COUNT_FILE, "utf8")) : {};
const plates = fs
  .readdirSync(ASSET_DIR)
  .filter((file) => file.endsWith(".svg"))
  .sort();

const counts = {};
let touched = 0;

for (const file of plates) {
  const name = file.replace(/\.svg$/, "");
  const fire = name.match(/^fire-streak-badge-(small|full)-(\d+)$/);
  const ice = name.match(/^ice-streak-badge-(small|full)$/);
  const key = fire ? `${fire[1]}-${fire[2]}` : ice ? `${ice[1]}-ice` : null;
  if (!key) continue; // square glyphs and the digit sheet carry no numeral

  const full = path.join(ASSET_DIR, file);
  const source = fs.readFileSync(full, "utf8");
  const viewBox = source.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  const ink = source.match(/<path id="Streak_count"[^>]*>/);
  if (!viewBox || !ink) {
    if (existing[key]) counts[key] = existing[key];
    continue;
  }

  const [, w, h] = viewBox.map(Number);
  const transform = ink[0].match(/transform="([^"]*)"/)?.[1] ?? "";
  const fill = ink[0].match(/fill="([^"]*)"/)?.[1] ?? "#FFF4CF";
  const d = ink[0].match(/\sd="([^"]*)"/)?.[1] ?? "";

  // Rasterise the numeral alone and scan for its ink box.
  const box = await inkBox(viewBox, d, transform);
  if (!box) {
    if (existing[key]) counts[key] = existing[key];
    continue;
  }

  const centreX = ((box.minX + box.maxX + 1) / 2 / SCALE / w) * 100;
  const centreY = ((box.minY + box.maxY + 1) / 2 / SCALE / h) * 100;
  // `ink` is the numeral's height as a percentage of the plate width, i.e. the
  // exact size the digit run should be drawn at.
  const inkHeight = (box.maxY - box.minY + 1) / SCALE;

  counts[key] = {
    left: Math.round(centreX * 10) / 10,
    top: Math.round(centreY * 10) / 10,
    ink: Math.round((inkHeight / w) * 100 * 10) / 10,
    color: fill,
  };

  let next = source;
  if (!/display="none"/.test(ink[0])) {
    next = next.replace(/(<path id="Streak_count")/, '$1 display="none"');
  }
  if (!next.includes("prefers-reduced-motion")) {
    next = next.replace("<style>", `<style>\n${STILL}`);
  }
  if (next !== source) {
    fs.writeFileSync(full, next);
    touched += 1;
  }
}

const sorted = Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
fs.writeFileSync(COUNT_FILE, `${JSON.stringify(sorted, null, 2)}\n`);

const digits = await readDigits();
if (digits) {
  fs.writeFileSync(DIGIT_FILE, `${JSON.stringify(digits, null, 2)}\n`);
} else {
  console.warn(`no usable digit sheet at ${DIGIT_SHEET}`);
}

console.log(
  `plates=${plates.length} written=${touched} counted=${Object.keys(sorted).length} digits=${
    digits ? Object.keys(digits.digits).length : 0
  }`
);
