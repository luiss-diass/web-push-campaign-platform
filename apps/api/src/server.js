import { createApp } from './app.js';
import { assertConfig, completePublicDemoSecrets, loadConfig } from './config.js';
import { openDatabase } from './db/index.js';
import { seedDemo } from './db/seed.js';
import { createPublicDemo } from './public-demo.js';

const config = completePublicDemoSecrets(loadConfig());
assertConfig(config);

let app, scheduler, close;
if (config.publicDemo) {
  // Demonstração pública: nenhum banco em disco; cada visitante recebe um SQLite em memória isolado.
  ({ app, scheduler, close } = createPublicDemo({ config }));
} else {
  const db = openDatabase(config.databasePath);
  if (config.demoMode && db.prepare('SELECT COUNT(*) AS n FROM contacts').get().n === 0) {
    const r = seedDemo(db);
    console.log(`[demo] dados sintéticos criados: ${r.contacts} contatos, ${r.campaigns} campanhas, ${r.deliveries} entregas`);
  }
  ({ app, scheduler } = createApp({ db, config }));
  close = () => db.close();
}

scheduler.start();
const server = app.listen(config.port, config.host, () => {
  console.log(`Web Push Campaign Platform em http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}`);
  if (config.publicDemo) console.log(`Demonstração pública: sandboxes isolados (máx. ${config.publicDemoMaxSandboxes}, ociosidade ${config.publicDemoIdleMinutes} min)`);
  else console.log(`Modo demonstrativo: ${config.demoMode ? 'ativo' : 'desligado'} · Push dry-run: ${config.pushDryRun ? 'sim' : 'não'}`);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    scheduler.stop();
    server.close(() => {
      close();
      process.exit(0);
    });
  });
}
