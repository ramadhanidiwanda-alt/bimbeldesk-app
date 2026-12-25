// Renders the PNG app icons in apps/web/public/icons from the SVG sources, with the
// Playwright Chromium the e2e suite already uses (no extra image library).
// Run after changing apps/web/public/icon.svg or icons/icon-maskable.svg:
//   npx tsx scripts/pwa-icons.ts        (PW_CHROMIUM=<path to chrome> to pick a browser)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const pub = fileURLToPath(new URL('../apps/web/public/', import.meta.url));
const svg = (f: string) => `data:image/svg+xml;base64,${readFileSync(pub + f).toString('base64')}`;

// "any" icons keep the rounded square. Maskable and Apple icons are full-bleed, because the
// platform applies its own mask; their glyph sits inside the maskable safe zone.
const keluaran: [string, string, number][] = [
  ['icon.svg', 'icons/icon-192.png', 192],
  ['icon.svg', 'icons/icon-512.png', 512],
  ['icons/icon-maskable.svg', 'icons/icon-maskable-512.png', 512],
  ['icons/icon-maskable.svg', 'icons/apple-touch-icon.png', 180],
];

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const page = await browser.newPage();
for (const [sumber, tujuan, ukuran] of keluaran) {
  await page.setViewportSize({ width: ukuran, height: ukuran });
  await page.setContent(`<style>*{margin:0}body{background:transparent}</style><img src="${svg(sumber)}" width="${ukuran}" height="${ukuran}">`);
  await page.locator('img').screenshot({ path: pub + tujuan, omitBackground: true });
  console.log(tujuan);
}
await browser.close();
