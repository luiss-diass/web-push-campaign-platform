// Validação visual: percorre as telas no Chrome instalado, registra erros de console e salva capturas em docs/screenshots.
// Uso: servidor rodando (npm start) e depois `npm run screenshots`. Lê a senha do .env sem imprimi-la.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = createRequire(path.join(root, 'apps/web/package.json'))('playwright-core');
process.loadEnvFile(path.join(root, '.env'));
const BASE = process.env.BASE_URL || `http://localhost:${process.env.PORT || 3000}`;
const out = path.join(root, 'docs/screenshots');
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome' });
const errors = [];
async function session(viewport) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  const page = await ctx.newPage();
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('status of 401') && errors.push(`${page.url()}: ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message}`));
  return { ctx, page };
}

const { ctx, page } = await session({ width: 1440, height: 900 });
await page.goto(`${BASE}/`);
await page.screenshot({ path: path.join(out, '00-login.png') });
await page.fill('input[type=email]', process.env.ADMIN_EMAIL);
await page.fill('input[type=password]', process.env.ADMIN_PASSWORD);
await page.click('button[type=submit]');
await page.waitForSelector('text=Visão geral');

const shots = [
  ['01-overview', '/', 'text=Notificações enviadas por dia'],
  ['02-campaigns', '/campaigns', 'text=Black Week'],
  ['03-campaign-new', '/campaigns/new', 'text=Pré-visualização'],
  ['05-segments', '/segments', 'text=Clientes VIP'],
  ['06-contacts', '/contacts', 'text=contatos'],
  ['07-automations', '/automations', 'text=Carrinho abandonado'],
  ['08-events', '/events', 'text=Simulador de eventos'],
  ['09-devices', '/devices', 'text=Inscrições reais'],
];
for (const [name, url, wait] of shots) {
  await page.goto(`${BASE}${url}`);
  await page.waitForSelector(wait);
  await page.waitForTimeout(1300);
  await page.screenshot({ path: path.join(out, `${name}.png`), fullPage: name !== '06-contacts' });
}
// Detalhe de uma campanha enviada
await page.goto(`${BASE}/campaigns`);
await page.click('text=Black Week — abertura');
await page.waitForSelector('text=Funil');
await page.waitForTimeout(1300);
await page.screenshot({ path: path.join(out, '04-campaign-detail.png'), fullPage: true });
// Ficha de contato (edição de dados, tags e histórico)
await page.goto(`${BASE}/contacts`);
await page.locator('tbody tr').first().click();
await page.waitForSelector('[role=dialog] >> text=Notificações recebidas');
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(out, '13-contact-edit.png') });
// Página pública de inscrição
await page.goto(`${BASE}/subscribe`);
await page.waitForSelector('text=Ofertas que chegam até você');
await page.waitForTimeout(500);
await page.screenshot({ path: path.join(out, '10-subscribe.png') });

// Mobile
const m = await session({ width: 390, height: 844 });
await m.page.goto(`${BASE}/`);
await m.page.fill('input[type=email]', process.env.ADMIN_EMAIL);
await m.page.fill('input[type=password]', process.env.ADMIN_PASSWORD);
await m.page.click('button[type=submit]');
await m.page.waitForSelector('text=Notificações enviadas por dia');
await m.page.waitForTimeout(1300);
await m.page.screenshot({ path: path.join(out, '11-mobile-overview.png') });
await m.page.click('[aria-label="Abrir menu"]');
await m.page.waitForTimeout(300);
await m.page.screenshot({ path: path.join(out, '12-mobile-menu.png') });

await ctx.close();
await m.ctx.close();
await browser.close();
console.log(`Capturas salvas em docs/screenshots (${fs.readdirSync(out).length} arquivos).`);
if (errors.length) {
  console.error('Erros de console encontrados:\n' + errors.join('\n'));
  process.exit(1);
}
console.log('Nenhum erro de console.');
