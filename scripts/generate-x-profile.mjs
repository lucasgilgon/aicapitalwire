#!/usr/bin/env node
/**
 * Renders the X (Twitter) profile picture and header banner from the brand
 * mark. Upload the two files in brand/x/ by hand under Edit profile; X has
 * no API for it that a free account can use.
 *
 *   brand/x/avatar.png              400x400. X crops it to a circle.
 *   brand/x/banner-1500x600.png     2.5:1, the shape of X's header today.
 *
 * Why 2.5:1 and not the 1500x500 X still asks for: in December 2026 the web
 * profile shows the header in a 2.5:1 box (815x325 on screen) and the upload
 * dialog crops to the same shape (750x302). A 3:1 image at the minimum zoom
 * loses about 140px off each side, which cut the start of the masthead. An
 * image already at 2.5:1 goes through the crop whole. The name carries the
 * size so that a download of an older file cannot pass for this one.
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

const BANNER = { width: 1500, height: 600 };

/**
 * Header: the link-preview card at 2.5:1. Lime rule on top, masthead and
 * tagline in the upper left, the mark large and quiet on the right.
 *
 * What X puts on top of it sets where the type can go:
 *  - The avatar overlaps the bottom-left corner: on the web it covers about
 *    x 40–380, y 430–600 of this image.
 *  - The apps may still show the header at 3:1, which takes 50px off the top
 *    and the bottom and moves the avatar up to about y 380.
 * So the type sits between y≈150 and y≈350, clear of both, and the big mark
 * is decoration that can lose its edges.
 */
function banner() {
  const { width: W, height: H } = BANNER;
  /** Left edge of the type. */
  const L = 120;
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">` +
      `<rect width="${W}" height="${H}" fill="${INK}"/>` +
      mark({ x: 1000, y: 90, h: 600, fg: INK_RAISED }) +
      `<rect x="0" y="0" width="${W}" height="8" fill="${LIME}"/>` +
      `<text x="${L}" y="168" fill="${LIME}" font-family="${SANS}" font-size="20" ` +
      `font-weight="600" letter-spacing="4">AICAPITALWIRE.COM</text>` +
      // The serif's capital A has a wider side bearing than Inter's: pulled
      // back so the two left edges line up by eye.
      `<text x="${L - 6}" y="282" fill="${PAPER}" font-family="${SERIF}" font-size="116" ` +
      `font-weight="600" letter-spacing="-2">AI Capital Wire</text>` +
      `<text x="${L}" y="342" fill="${MUTE}" font-family="${SANS}" font-size="32">` +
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

const bannerName = `banner-${BANNER.width}x${BANNER.height}.png`;
for (const [name, buf] of [
  ['avatar.png', await png(avatar(), 400)],
  [bannerName, await png(banner(), BANNER.width, BANNER.height)],
]) {
  await writeFile(join(out, name), buf);
  console.log(`  brand/x/${name.padEnd(22)} ${(buf.length / 1024).toFixed(1)} KB`);
}
