import { createApp } from './app.js';
import { assertConfig, loadConfig } from './config.js';
import { openDatabase } from './db/index.js';
import { seedDemo } from './db/seed.js';

const config = loadConfig();
assertConfig(config);
const db = openDatabase(config.databasePath);

if (config.demoMode && db.prepare('SELECT COUNT(*) AS n FROM contacts').get().n === 0) {
  const r = seedDemo(db);
  console.log(`[demo] dados sintéticos criados: ${r.contacts} contatos, ${r.campaigns} campanhas, ${r.deliveries} entregas`);
}

const { app, scheduler } = createApp({ db, config });
scheduler.start();
const server = app.listen(config.port, '127.0.0.1', () => {
  console.log(`Web Push Campaign Platform em http://localhost:${config.port}`);
  console.log(`Modo demonstrativo: ${config.demoMode ? 'ativo' : 'desligado'} · Push dry-run: ${config.pushDryRun ? 'sim' : 'não'}`);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    scheduler.stop();
    server.close(() => {
      db.close();
      process.exit(0);
    });
  });
}
