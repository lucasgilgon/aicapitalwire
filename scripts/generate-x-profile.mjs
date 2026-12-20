#!/usr/bin/env node
/**
 * Renders the X (Twitter) profile picture and header banner from the brand
 * mark. Upload the two files in brand/x/ by hand under Edit profile; X has
 * no API for it that a free account can use.
 *
 *   brand/x/avatar.png   400x400. X crops it to a circle.
 *   brand/x/banner.png   1500x500. X shows it at 3:1 and lays the avatar
 *                        over its bottom-left corner.
 *
 * The banner sets the masthead in Source Serif 4, as the site does. next/font
 * downloads it for the site at build time, but librsvg can only draw a font
 * the system has, so install the 60pt SemiBold cut first (Google Fonts) or the
 * masthead falls back to Georgia. Inter sets the furniture, as on the site.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';

import { COUNTER, INK, LIME, OUTER, PAPER } from './brand-mark.mjs';

/** Grey of the tagline on the link-preview card, on ink. */
const MUTE = '#9aa0a8';
/** One step up from ink: the big mark on the banner, present but quiet. */
const INK_RAISED = '#1c2129';

const SERIF = `'Source Serif 4 60pt', 'Source Serif 4', Georgia, serif`;
const SANS = `Inter, 'Helvetica Neue', Arial, sans-serif`;

/** The isotype at (x, y), `h` tall, in its own colours. */
function mark({ x, y, h, fg, counter = LIME }) {
  const w = (h * 48) / 44;
  return (
    `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="0 0 48 44">` +
    `<path d="${OUTER}" fill="${fg}"/>` +
    `<path d="${COUNTER}" fill="${counter}"/>` +
    `</svg>`
  );
}

/**
 * Profile picture: the favicon's composition, paper mark on ink, at the size
 * X stores. X masks it to a circle and shows it as small as 32px in the
 * timeline, so the mark takes as much of the circle as it can without the
 * bottom corners of the A touching the edge.
 *
 * The A carries its weight low, so centring its box reads as sitting low:
 * it is lifted by 3% of the tile to look centred inside the circle.
 */
function avatar() {
  const S = 400;
  const h = S * 0.54;
  const w = (h * 48) / 44;
  const x = (S - w) / 2;
  const y = (S - h) / 2 - S * 0.03;
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">` +
      `<rect width="${S}" height="${S}" fill="${INK}"/>` +
      mark({ x, y, h, fg: PAPER }) +
      `</svg>`,
  );
}

/**
 * Header: the link-preview card stretched to 3:1. Lime rule on top, masthead
 * and tagline in the upper left, the mark large and quiet on the right.
 *
 * Where things can go is set by what X does to the image:
 *
 *  - The web profile (December 2026) shows the header in a 2.5:1 box, not
 *    3:1, and fills it by cropping: about 125px of the 1500 go off each side.
 *    So nothing that matters sits left of x=200 or right of x=1300.
 *  - The avatar overlaps the bottom-left corner. Across both crops it covers
 *    at most x 40–445 and y 330–500 of this image, so the type stays above
 *    y≈300.
 *  - Phones can trim a strip off the top and bottom.
 *
 * The big mark on the right is decoration that can lose its edges.
 */
function banner() {
  const W = 1500;
  const H = 500;
  /** Left edge of the type: clear of the 2.5:1 crop, with a margin. */
  const L = 200;
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">` +
      `<rect width="${W}" height="${H}" fill="${INK}"/>` +
      mark({ x: 960, y: 70, h: 520, fg: INK_RAISED }) +
      `<rect x="0" y="0" width="${W}" height="8" fill="${LIME}"/>` +
      `<text x="${L}" y="130" fill="${LIME}" font-family="${SANS}" font-size="19" ` +
      `font-weight="600" letter-spacing="3.8">AICAPITALWIRE.COM</text>` +
      // The serif's capital A has a wider side bearing than Inter's: pulled
      // back so the two left edges line up by eye.
      `<text x="${L - 6}" y="236" fill="${PAPER}" font-family="${SERIF}" font-size="108" ` +
      `font-weight="600" letter-spacing="-2">AI Capital Wire</text>` +
      `<text x="${L}" y="292" fill="${MUTE}" font-family="${SANS}" font-size="30">` +
      `AI, capital and geopolitics — decoded for investors.</text>` +
      `</svg>`,
  );
}

const root = process.cwd();
const out = join(root, 'brand/x');
await mkdir(out, { recursive: true });

/** Rasterises at 4x and scales back down, as generate-brand-assets does. */
const png = (svg, width, height = width) =>
  sharp(svg, { density: 288 })
    .resize(width, height, { fit: 'fill' })
    .png({ compressionLevel: 9 })
    .toBuffer();

for (const [name, buf] of [
  ['avatar.png', await png(avatar(), 400)],
  ['banner.png', await png(banner(), 1500, 500)],
]) {
  await writeFile(join(out, name), buf);
  console.log(`  brand/x/${name.padEnd(12)} ${(buf.length / 1024).toFixed(1)} KB`);
}
