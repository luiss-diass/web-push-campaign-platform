// Gera apps/web/public/og-cover.png (1200×630): captura real do dashboard (demo em memória, dados
// sintéticos) composta com o logo original. Uso: `npm run build && npm run og:cover` (usa o Chrome instalado).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { completePublicDemoSecrets, loadConfig, ROOT_DIR } from '../apps/api/src/config.js';
import { createPublicDemo } from '../apps/api/src/public-demo.js';

const { chromium } = createRequire(path.join(ROOT_DIR, 'apps/web/package.json'))('playwright-core');
const out = path.join(ROOT_DIR, 'apps/web/public/og-cover.png');
const logo = fs.readFileSync(path.join(ROOT_DIR, 'apps/web/public/icon.svg')).toString('base64');

const { app, close } = createPublicDemo({
  config: completePublicDemoSecrets(loadConfig({ skipEnvFile: true, publicDemo: true })),
});
const server = app.listen(0, '127.0.0.1');
await new Promise((ok) => server.once('listening', ok));
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const dash = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  await dash.goto(`http://localhost:${server.address().port}/`);
  await dash.click('text=Explorar demonstração');
  await dash.waitForSelector('text=Notificações enviadas por dia');
  await dash.waitForTimeout(2000);
  const shot = (await dash.screenshot()).toString('base64');

  const cover = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await cover.setContent(`<!doctype html><meta charset="utf-8"><style>
    * { margin:0; padding:0; box-sizing:border-box }
    body { width:1200px; height:630px; overflow:hidden; position:relative; color:#fff; background:#020617;
      font-family:-apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif; -webkit-font-smoothing:antialiased }
    .glow { position:absolute; inset:0; background:
      radial-gradient(700px 420px at 12% 0%, rgba(99,102,241,.38), transparent 70%),
      radial-gradient(520px 360px at 100% 8%, rgba(249,115,22,.14), transparent 70%),
      radial-gradient(900px 420px at 50% 100%, rgba(67,56,202,.45), transparent 70%) }
    header { position:absolute; left:72px; right:72px; top:42px; display:flex; align-items:center; gap:30px }
    header img { width:112px; height:112px; filter:drop-shadow(0 10px 30px rgba(99,102,241,.55)) }
    h1 { font-size:46px; line-height:1.15; letter-spacing:-.028em; font-weight:750; white-space:nowrap }
    p { margin-top:14px; font-size:27px; color:#a5b4fc; font-weight:500 }
    .frame { position:absolute; left:72px; top:184px; width:1056px; border-radius:16px 16px 0 0; overflow:hidden;
      border:1px solid rgba(165,180,252,.28); border-bottom:0; background:#0f172a;
      box-shadow:0 -6px 60px rgba(99,102,241,.28), 0 30px 80px rgba(0,0,0,.6) }
    .bar { height:34px; display:flex; align-items:center; gap:8px; padding:0 14px }
    .bar i { width:10px; height:10px; border-radius:50%; background:#334155 }
    .bar span { margin-left:auto; display:flex; align-items:center; gap:7px; font-size:14px; font-weight:600; color:#cbd5e1; letter-spacing:.01em }
    .bar span i { width:8px; height:8px; background:#f97316 }
    .frame img { display:block; width:100% }
  </style>
  <div class="glow"></div>
  <header>
    <img src="data:image/svg+xml;base64,${logo}" alt="">
    <div><h1>Pulse — Web Push Campaign Platform</h1>
    <p>Segmentation · Campaigns · Automation · Analytics</p></div>
  </header>
  <div class="frame"><div class="bar"><i></i><i></i><i></i><span><i></i>Live Demo · Synthetic Data</span></div><img src="data:image/png;base64,${shot}" alt=""></div>`);
  await cover.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
  await cover.screenshot({ path: out });
  console.log(`Capa salva em ${path.relative(ROOT_DIR, out)} (${Math.round(fs.statSync(out).size / 1024)} KiB)`);
} finally {
  await browser.close();
  server.close();
  close();
}
