#!/usr/bin/env node
/**
 * Renders the brand mark into the raster formats Google and the social
 * networks insist on. Run it after changing the isotype in
 * `src/components/Logo.tsx` and commit the output.
 *
 * The mark is defined once, here, as the same two paths the component draws.
 * Keeping a second copy is unavoidable — a browser draws SVG, Google Search
 * wants a PNG of a specific pixel size — so the aim is to make regenerating
 * cheap enough that the two never drift.
 *
 *   src/app/icon.png         favicon. Google requires a square multiple of 48.
 *   src/app/apple-icon.png   home-screen icon on iOS.
 *   src/app/favicon.ico      the path crawlers request without being told to.
 *   public/images/logo.png   Organization.logo in the structured data.
 *   public/images/og-*.png   link previews.
 *
 * On ink rather than on paper for the icons: a favicon renders at about 16px
 * against the white of a search result, and a near-white mark on near-white
 * chrome disappears. The dark tile is what makes it findable in a tab strip.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';

const INK = '#14181f';
const PAPER = '#fbf9f5';
const LIME = '#a6ff00';

/** The isotype, in its own 48x44 viewBox. Mirrors `Isotype` in Logo.tsx. */
const OUTER = 'M18.6 2h10.8L48 42H36.4L24 14.2 11.6 42H0L18.6 2Z';
const COUNTER = 'M24 22.6 32.6 42H15.4L24 22.6Z';

/**
 * @param {object} o
 * @param {number} o.size    square edge in px
 * @param {string} o.bg      tile colour
 * @param {string} o.fg      colour of the letterform
 * @param {number} o.inset   fraction of the tile left empty around the mark
 */
function tile({ size, bg, fg, inset = 0.22 }) {
  const box = size * (1 - inset * 2);
  // The mark is wider than it is tall, so height is the binding dimension.
  const h = box;
  const w = (h * 48) / 44;
  const x = (size - w) / 2;
  const y = (size - h) / 2;

  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">` +
      `<rect width="${size}" height="${size}" fill="${bg}"/>` +
      `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="0 0 48 44">` +
      `<path d="${OUTER}" fill="${fg}"/>` +
      `<path d="${COUNTER}" fill="${LIME}"/>` +
      `</svg></svg>`,
  );
}

/**
 * A .ico holding a single PNG. The container is a 6-byte directory, one
 * 16-byte entry, then the image verbatim.
 */
function ico(png, size) {
  const header = Buffer.alloc(22);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(1, 4); // one image
  header.writeUInt8(size, 6); // width
  header.writeUInt8(size, 7); // height
  header.writeUInt8(0, 8); // palette size: not paletted
  header.writeUInt8(0, 9); // reserved
  header.writeUInt16LE(1, 10); // colour planes
  header.writeUInt16LE(32, 12); // bits per pixel
  header.writeUInt32LE(png.length, 14);
  header.writeUInt32LE(22, 18); // offset of the image data
  return Buffer.concat([header, png]);
}

/** 1200x630 card: mark, masthead, tagline, on ink. */
function card(title, subtitle) {
  const W = 1200;
  const H = 630;
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">` +
      `<rect width="${W}" height="${H}" fill="${INK}"/>` +
      `<rect x="0" y="0" width="${W}" height="8" fill="${LIME}"/>` +
      `<svg x="96" y="190" width="87" height="80" viewBox="0 0 48 44">` +
      `<path d="${OUTER}" fill="${PAPER}"/>` +
      `<path d="${COUNTER}" fill="${LIME}"/>` +
      `</svg>` +
      `<text x="96" y="370" fill="${PAPER}" font-family="Georgia, 'Times New Roman', serif" ` +
      `font-size="76" font-weight="600" letter-spacing="-1.5">${title}</text>` +
      `<text x="96" y="440" fill="#9aa0a8" font-family="Helvetica, Arial, sans-serif" ` +
      `font-size="30">${subtitle}</text>` +
      `</svg>`,
  );
}

const root = process.cwd();
await mkdir(join(root, 'public/images'), { recursive: true });

/**
 * Rasterises at 4x and scales back down. `density` multiplies the SVG's own
 * width and height rather than sampling it more finely, so the resize is what
 * actually turns the extra pixels into a clean edge — and is also what pins
 * the output to the exact dimension Google checks for.
 */
const png = (svg, width, height = width) =>
  sharp(svg, { density: 288 })
    .resize(width, height, { fit: 'fill' })
    .png({ compressionLevel: 9 })
    .toBuffer();

// Favicon and app icons: light mark on the ink tile.
const icon192 = await png(tile({ size: 192, bg: INK, fg: PAPER }), 192);
await writeFile(join(root, 'src/app/icon.png'), icon192);

const apple = await png(tile({ size: 180, bg: INK, fg: PAPER, inset: 0.18 }), 180);
await writeFile(join(root, 'src/app/apple-icon.png'), apple);

const icon48 = await png(tile({ size: 48, bg: INK, fg: PAPER }), 48);
await writeFile(join(root, 'src/app/favicon.ico'), ico(icon48, 48));

// Structured-data logo: Google composites this onto white, so it is the one
// asset that has to be the ink mark on paper.
const logo = await png(tile({ size: 512, bg: PAPER, fg: INK, inset: 0.14 }), 512);
await writeFile(join(root, 'public/images/logo.png'), logo);

const og = await png(
  card('AI Capital Wire', 'AI, capital and geopolitics — decoded for investors.'),
  1200,
  630,
);
await writeFile(join(root, 'public/images/og-default.png'), og);

for (const [name, buf] of [
  ['src/app/icon.png', icon192],
  ['src/app/apple-icon.png', apple],
  ['src/app/favicon.ico', icon48],
  ['public/images/logo.png', logo],
  ['public/images/og-default.png', og],
]) {
  console.log(`  ${name.padEnd(32)} ${(buf.length / 1024).toFixed(1)} KB`);
}
