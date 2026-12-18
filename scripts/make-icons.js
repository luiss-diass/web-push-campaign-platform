// Gera icon-192.png e badge-72.png a partir do SVG usando o Chrome instalado (playwright-core, sem download de navegador).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = createRequire(path.join(root, 'apps/web/package.json'))('playwright-core');
const pub = path.join(root, 'apps/web/public');
const svg = fs.readFileSync(path.join(pub, 'icon.svg'), 'utf8');
const badge = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M32 8c-8 0-14 6-14 14v10l-5 8v3h38v-3l-5-8V22c0-8-6-14-14-14z" fill="#fff"/><circle cx="32" cy="52" r="5" fill="#fff"/></svg>';

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
for (const [file, markup, size] of [['icon-192.png', svg, 192], ['badge-72.png', badge, 72]]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{width:${size}px;height:${size}px;display:block}</style>${markup}`);
  await page.screenshot({ path: path.join(pub, file), omitBackground: true });
}
await browser.close();
console.log('Ícones gerados em apps/web/public');
