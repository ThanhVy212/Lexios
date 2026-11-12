/**
 * Render the home-screen launch images (`apple-touch-startup-image`) for every
 * iPhone and iPad size, in both orientations, into public/assets/splash and write
 * the matching media-query map to src/data/splash-screens.json, which the root
 * layout hands to `appleWebApp.startupImage`.
 *
 * Usage:
 *   node scripts/generate-splash.mjs
 *
 * The artwork mirrors the app's first paint — the cream `#fbf8f3` base plus the
 * same two radial glows as `body` in globals.css, with the mascot mark centred —
 * so an installed app never flashes a plain white screen while it boots, and
 * rotating the device never falls back to a blank launch frame either.
 */
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import sharp from "sharp";

const root = process.cwd();
const markPath = path.join(root, "public", "assets", "brand", "lexio-mark.webp");
const outDir = path.join(root, "public", "assets", "splash");
const mapPath = path.join(root, "src", "data", "splash-screens.json");

/**
 * CSS point sizes iOS reports per device plus the pixel ratio that goes with
 * them. Portrait is the reference orientation; landscape swaps the two axes.
 */
const DEVICES = [
  { name: "se", width: 320, height: 568, scale: 2, family: "iphone" },
  { name: "se-2", width: 375, height: 667, scale: 2, family: "iphone" },
  { name: "plus", width: 414, height: 736, scale: 3, family: "iphone" },
  { name: "mini", width: 375, height: 812, scale: 3, family: "iphone" },
  { name: "xr", width: 414, height: 896, scale: 2, family: "iphone" },
  { name: "xs-max", width: 414, height: 896, scale: 3, family: "iphone" },
  { name: "12", width: 390, height: 844, scale: 3, family: "iphone" },
  { name: "12-pro-max", width: 428, height: 926, scale: 3, family: "iphone" },
  { name: "14-pro", width: 393, height: 852, scale: 3, family: "iphone" },
  { name: "14-pro-max", width: 430, height: 932, scale: 3, family: "iphone" },
  { name: "16-pro", width: 402, height: 874, scale: 3, family: "iphone" },
  { name: "16-pro-max", width: 440, height: 956, scale: 3, family: "iphone" },
  { name: "air", width: 420, height: 912, scale: 3, family: "iphone" },
  { name: "ipad-mini-5", width: 768, height: 1024, scale: 2, family: "ipad" },
  { name: "ipad", width: 810, height: 1080, scale: 2, family: "ipad" },
  { name: "ipad-mini", width: 744, height: 1133, scale: 2, family: "ipad" },
  { name: "ipad-10", width: 820, height: 1180, scale: 2, family: "ipad" },
  { name: "ipad-pro-11", width: 834, height: 1194, scale: 2, family: "ipad" },
  { name: "ipad-pro-12-9", width: 1024, height: 1366, scale: 2, family: "ipad" },
  { name: "ipad-pro-13", width: 1032, height: 1376, scale: 2, family: "ipad" },
];

const ORIENTATIONS = ["portrait", "landscape"];

/** Launch screens are authored against a 390 × 844 CSS px viewport. */
const BASE_WIDTH = 390;
const BASE_HEIGHT = 844;

function splashSvg(width, height, markUri) {
  const sx = width / BASE_WIDTH;
  const sy = height / BASE_HEIGHT;
  // Scaling off the short edge keeps the mark the same physical size whether the
  // device is held upright or sideways, and stops it swallowing an iPad frame.
  const markSize = Math.round(Math.min(width, height) * 0.34);
  const markX = Math.round((width - markSize) / 2);
  const markY = Math.round(height * 0.46 - markSize / 2);

  // The two glows copy `body`'s background stack; `r="1"` plus a scale
  // transform gives each one its own elliptical radius.
  const violet = {
    cx: Math.round(width * 0.85),
    cy: Math.round(-height * 0.1),
    rx: Math.round(1200 * sx),
    ry: Math.round(700 * sy),
  };
  const amber = {
    cx: Math.round(-width * 0.1),
    cy: Math.round(height * 0.2),
    rx: Math.round(900 * sx),
    ry: Math.round(600 * sy),
  };

  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <radialGradient id="violet" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="translate(${violet.cx} ${violet.cy}) scale(${violet.rx} ${violet.ry})">
      <stop offset="0" stop-color="#6c4cf1" stop-opacity="0.12"/>
      <stop offset="0.6" stop-color="#6c4cf1" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="amber" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="translate(${amber.cx} ${amber.cy}) scale(${amber.rx} ${amber.ry})">
      <stop offset="0" stop-color="#ffd166" stop-opacity="0.2"/>
      <stop offset="0.55" stop-color="#ffd166" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="#fbf8f3"/>
  <rect width="${width}" height="${height}" fill="url(#violet)"/>
  <rect width="${width}" height="${height}" fill="url(#amber)"/>
  <image x="${markX}" y="${markY}" width="${markSize}" height="${markSize}" xlink:href="${markUri}"/>
</svg>`;
}

async function main() {
  // librsvg (sharp's SVG rasteriser) has no WebP decoder, so the mark is
  // re-encoded as PNG before it goes into the data URI.
  const mark = await sharp(markPath).png().toBuffer();
  const markUri = `data:image/png;base64,${mark.toString("base64")}`;

  await fs.rm(outDir, { recursive: true, force: true });
  await fs.mkdir(outDir, { recursive: true });

  const screens = [];
  const total = DEVICES.length * ORIENTATIONS.length;
  for (const device of DEVICES) {
    for (const orientation of ORIENTATIONS) {
      // Landscape reports the same points with the axes swapped, which is exactly
      // what iOS matches against in the media query.
      const landscape = orientation === "landscape";
      const cssWidth = landscape ? device.height : device.width;
      const cssHeight = landscape ? device.width : device.height;
      const width = cssWidth * device.scale;
      const height = cssHeight * device.scale;
      const file = `${device.name}-${orientation}-${width}x${height}.png`;

      await sharp(Buffer.from(splashSvg(width, height, markUri)))
        // Full colour, not a palette: the very low-alpha glows band badly at 256
        // colours, and a smooth launch frame is the whole point of this artwork.
        .png({ compressionLevel: 9, effort: 10 })
        .toFile(path.join(outDir, file));

      screens.push({
        url: `/assets/splash/${file}`,
        media: `(device-width: ${cssWidth}px) and (device-height: ${cssHeight}px) and (-webkit-device-pixel-ratio: ${device.scale}) and (orientation: ${orientation})`,
      });
      process.stdout.write(`\rrendered ${screens.length}/${total} ${file}          `);
    }
  }

  console.log("");
  await fs.writeFile(mapPath, `${JSON.stringify(screens, null, 2)}\n`, "utf8");
  const iphones = DEVICES.filter((device) => device.family === "iphone").length;
  console.log(
    `Wrote ${screens.length} launch images (${iphones} iPhone + ${DEVICES.length - iphones} iPad sizes, two orientations) to ${path.relative(root, outDir)}`
  );
  console.log(`Wrote the media map to ${path.relative(root, mapPath)}`);
}

main().catch((error) => {
  console.error("Splash generation failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
