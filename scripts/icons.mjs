#!/usr/bin/env node
/**
 * The Android launcher icon, drawn from the mark in src/ui/wordmark.tsx.
 *
 * Run: pnpm icons
 *
 * Nothing is designed here. The mark is a rounded square in the kit's
 * bg-primary with the letter in text-on-primary, which is what the sidebar
 * and every signed-out page already show. This renders it at the sizes
 * Android asks for, so the app on a home screen is the same thing as the app
 * in a browser tab.
 *
 * Two kinds of icon come out of it, because Android wants both:
 *
 *   * The adaptive icon (Android 8 and later, which is every phone this app
 *     supports): a background layer and a foreground layer, which the
 *     launcher masks into whatever shape the phone's theme uses — circle,
 *     squircle, teardrop. The foreground has to live inside the middle 66%
 *     or the mask eats it, so for that one the blue is the background and
 *     the letter alone is the foreground.
 *   * Flat PNGs at five densities, for anything older or anywhere the
 *     adaptive icon is not used.
 *
 * Chromium renders them, because it is already here for the end-to-end tests
 * and it draws SVG the way a browser does — which is where the mark came
 * from.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
// @playwright/test is what this project installs; playwright proper is not a
// direct dependency.
const { chromium } = require('@playwright/test');

const ROOT = process.cwd();
const RES = join(ROOT, 'android/app/src/main/res');

/**
 * From src/ui/theme.css: --color-primary and --color-on-primary. Written out
 * because an Android resource has no stylesheet to read tokens from; if those
 * tokens ever change, these change with them.
 */
const PRIMARY = '#1767d2';
const ON_PRIMARY = '#ffffff';

/** 48dp at each density, which is what a launcher icon is. */
const DENSITIES = [
  ['mdpi', 48],
  ['hdpi', 72],
  ['xhdpi', 96],
  ['xxhdpi', 144],
  ['xxxhdpi', 192],
];

/** The whole mark: rounded square, letter inside. */
function mark(size, rounded) {
  const radius = rounded ? size / 2 : size * 0.22;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
    <rect width="512" height="512" rx="${(radius / size) * 512}" fill="${PRIMARY}" />
    <text x="256" y="256" fill="${ON_PRIMARY}"
      font-family="Helvetica Neue, Helvetica, Arial, sans-serif"
      font-size="288" font-weight="600" text-anchor="middle"
      dominant-baseline="central">T</text>
  </svg>`;
}

/**
 * The adaptive foreground: the letter only, and smaller than it looks like it
 * should be. The launcher's mask can take the outer third, so anything that
 * strays out of the middle 66% is liable to be cut off on somebody's phone.
 */
function letterOnly(size) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 108 108">
    <text x="54" y="54" fill="${ON_PRIMARY}"
      font-family="Helvetica Neue, Helvetica, Arial, sans-serif"
      font-size="46" font-weight="600" text-anchor="middle"
      dominant-baseline="central">T</text>
  </svg>`;
}

const browser = await chromium.launch();
const page = await browser.newPage();

async function png(svg, size, path) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<html><body style="margin:0;background:transparent">${svg}</body></html>`,
  );
  const shot = await page.screenshot({ omitBackground: true });
  writeFileSync(path, shot);
}

for (const [density, size] of DENSITIES) {
  const dir = join(RES, `mipmap-${density}`);
  mkdirSync(dir, { recursive: true });

  await png(mark(size, false), size, join(dir, 'ic_launcher.png'));
  await png(mark(size, true), size, join(dir, 'ic_launcher_round.png'));
  // The adaptive foreground is drawn at 108dp, not 48dp.
  const adaptive = Math.round((size / 48) * 108);
  await png(letterOnly(adaptive), adaptive, join(dir, 'ic_launcher_foreground.png'));

  console.log(`${density}: ${size}px`);
}

await browser.close();

// The adaptive icon's background is a flat colour, which is one resource
// rather than five more PNGs.
writeFileSync(
  join(RES, 'values/ic_launcher_background.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<!-- The primary colour token from src/ui/theme.css. See scripts/icons.mjs.
     Written out because an Android resource cannot read a stylesheet, and
     spelled without the CSS prefix because two dashes end an XML comment. -->
<resources>
    <color name="ic_launcher_background">${PRIMARY}</color>
</resources>
`,
);

console.log('background colour set to', PRIMARY);
