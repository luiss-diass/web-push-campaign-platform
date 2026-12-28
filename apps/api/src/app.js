import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { createAuth } from './lib/auth.js';
import { HttpError } from './lib/errors.js';
import { adminRoutes } from './routes/admin.js';
import { publicRoutes } from './routes/public.js';
import { createAutomationService } from './services/automations.js';
import { createCampaignService } from './services/campaigns.js';
import { createDispatcher } from './services/dispatcher.js';
import { createWebPushTransport } from './services/push.js';
import { createScheduler } from './services/scheduler.js';
import { registerSqlFunctions } from './services/metrics.js';
import { createStatsService } from './services/stats.js';

/** Composição da aplicação (injeção de dependências facilita testes: db, transporte e relógio). */
export function createApp({ db, config, transport, clock = () => new Date(), logger = console }) {
  const auth = createAuth(config);
  registerSqlFunctions(db, clock);
  const dispatcher = createDispatcher({ db, transport: transport ?? createWebPushTransport(config), clock });
  const campaigns = createCampaignService({ db, dispatcher, clock });
  const automations = createAutomationService({ db, dispatcher, clock });
  const stats = createStatsService({ db, clock });
  const scheduler = createScheduler({ campaigns, automations, intervalMs: config.schedulerIntervalMs, logger });
  const ctx = { db, config, auth, dispatcher, campaigns, automations, stats, clock };

  const app = createBaseApp(config);
  app.use(express.json({ limit: '32kb' }));

  app.get('/health', (_req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));

  // API pública: CORS restrito à própria origem + CORS_ORIGINS (permite embutir o opt-in em outro site).
  app.use('/v1/public', cors({ origin: config.corsOrigins.length ? config.corsOrigins : false }), publicRoutes(ctx));
  app.use('/v1', adminRoutes(ctx));
  app.use('/v1', (_req, _res, next) => next(new HttpError(404, 'Rota não encontrada')));

  serveWeb(app, config.webDistDir);
  app.use(errorHandler(logger));

  return { app, scheduler, ...ctx };
}

/** Express com cabeçalhos de segurança (CSP restrita à própria origem). */
export function createBaseApp(config) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy ?? 'loopback');
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          workerSrc: ["'self'"],
          upgradeInsecureRequests: null,
        },
      },
    }),
  );
  return app;
}

/** Front-end compilado (npm run build) servido pela própria API: um único endereço. */
export function serveWeb(app, dir) {
  if (!fs.existsSync(dir)) return;
  app.use(express.static(dir, { index: false, maxAge: '1h', setHeaders: (res, file) => {
    if (file.endsWith('sw.js') || file.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
    // Capa de compartilhamento: pré-visualizadores podem embuti-la a partir de outra origem.
    if (file.endsWith('og-cover.png')) res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  } }));
  app.get('/subscribe', (_req, res) => res.sendFile(path.join(dir, 'subscribe.html')));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(dir, 'index.html')));
}

export function errorHandler(logger = console) {
  // eslint-disable-next-line no-unused-vars
  return (err, _req, res, _next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Payload muito grande' });
    if (/SQLITE_FULL|database or disk is full/i.test(`${err.code} ${err.message}`)) {
      return res.status(507).json({ error: 'Limite de armazenamento da demonstração atingido. Use "Recriar dados".' });
    }
    const status = err instanceof HttpError ? err.status : 500;
    if (status >= 500) logger.error(err);
    res.status(status).json({ error: status >= 500 ? 'Erro interno' : err.message, ...(err.details ? { details: err.details } : {}) });
  };
}
