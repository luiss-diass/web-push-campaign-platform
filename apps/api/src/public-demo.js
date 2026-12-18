import crypto from 'node:crypto';
import { rateLimit } from 'express-rate-limit';
import { createApp, createBaseApp, errorHandler, serveWeb } from './app.js';
import { createAuth } from './lib/auth.js';
import { openDatabase } from './db/index.js';
import { seedDemo } from './db/seed.js';
import { createWebPushTransport } from './services/push.js';

export const VISITOR_EMAIL = 'visitante@demo.local';
const MAX_DB_PAGES = 2048; // 2048 × 4 KiB = 8 MiB por visitante (o seed ocupa ~1 MiB)

/**
 * Demonstração pública (PUBLIC_DEMO=true).
 *
 * Cada visitante ganha um "sandbox": banco SQLite em memória com dados fictícios e sua própria instância
 * da aplicação (mesmas rotas e serviços da versão self-hosted). O cookie de sessão assinado carrega o id do
 * sandbox, então um visitante nunca lê nem altera os dados de outro. Sandboxes ociosos são descartados.
 *
 * Push real: só existe para inscrições criadas no próprio sandbox (o navegador do visitante) e é limitado
 * por sandbox. Login por senha e ingestão por X-Api-Key ficam desativados.
 */
export function createPublicDemo({ config, transport, clock = () => new Date(), logger = console, now = () => Date.now() }) {
  const auth = createAuth(config);
  const idleMs = config.publicDemoIdleMinutes * 60_000;
  const baseTransport = transport ?? createWebPushTransport(config);
  /** @type {Map<string, { id: string, ctx: any, lastSeen: number, realSends: number }>} */
  const sandboxes = new Map();

  function destroy(id) {
    const sbx = sandboxes.get(id);
    if (!sbx) return;
    sandboxes.delete(id);
    try {
      sbx.ctx.db.close();
    } catch {
      /* já fechado */
    }
  }

  function sweep() {
    for (const [id, sbx] of sandboxes) if (now() - sbx.lastSeen > idleMs) destroy(id);
  }

  function create() {
    sweep();
    while (sandboxes.size >= config.publicDemoMaxSandboxes) {
      // Capacidade esgotada: descarta o sandbox usado há mais tempo (Map preserva ordem de uso, ver touch()).
      destroy(sandboxes.keys().next().value);
    }
    const id = crypto.randomBytes(16).toString('base64url');
    const db = openDatabase(':memory:');
    seedDemo(db, { now: clock() });
    db.exec(`PRAGMA max_page_count = ${MAX_DB_PAGES}`);
    const sbx = { id, lastSeen: now(), realSends: 0 };
    const limitedTransport = async (sub, payload) => {
      if (sbx.realSends >= config.publicDemoRealPushLimit) {
        return { status: 'failed', error: 'Limite de envios reais da demonstração atingido' };
      }
      sbx.realSends++;
      return baseTransport(sub, payload);
    };
    sbx.ctx = createApp({
      db,
      clock,
      logger,
      transport: limitedTransport,
      config: { ...config, demoMode: true, eventsApiKey: '', adminPassword: '', webDistDir: '/nonexistent' },
    });
    sandboxes.set(id, sbx);
    return sbx;
  }

  function touch(sbx) {
    sbx.lastSeen = now();
    sandboxes.delete(sbx.id); // reinsere no fim: ordem do Map = ordem LRU
    sandboxes.set(sbx.id, sbx);
  }

  function current(req) {
    const session = auth.sessionFrom(req);
    const sbx = session?.sbx ? sandboxes.get(session.sbx) : null;
    if (sbx && now() - sbx.lastSeen > idleMs) {
      destroy(sbx.id);
      return null;
    }
    return sbx ?? null;
  }

  const limiterOpts = { standardHeaders: 'draft-8', legacyHeaders: false };
  // Por IP: volume geral e criação de ambientes (protege memória e CPU do servidor gratuito).
  const ipLimiter = rateLimit({ ...limiterOpts, windowMs: 60_000, limit: config.publicDemoIpRateLimit ?? 300 });
  const createLimiter = rateLimit({
    ...limiterOpts,
    windowMs: 60 * 60_000,
    limit: config.publicDemoCreateLimit ?? 15,
    message: { error: 'Muitas demonstrações iniciadas a partir deste endereço. Tente novamente mais tarde.' },
  });
  // Por sandbox: escritas (POST/PUT/PATCH/DELETE).
  const writeLimiter = rateLimit({
    ...limiterOpts,
    windowMs: 60_000,
    limit: config.publicDemoWriteLimit ?? 60,
    keyGenerator: (req) => req.sandbox.id,
    skip: (req) => req.method === 'GET',
    message: { error: 'Muitas alterações em pouco tempo. Aguarde um minuto.' },
  });

  const app = createBaseApp(config);
  app.get('/health', (_req, res) => res.json({ status: 'ok', mode: 'public-demo', time: new Date().toISOString() }));

  app.use('/v1', ipLimiter);
  app.get('/v1/demo/info', (_req, res) =>
    res.json({ publicDemo: true, idleMinutes: config.publicDemoIdleMinutes, realPushLimit: config.publicDemoRealPushLimit }),
  );
  // Diagnóstico de proxy (TRUST_PROXY): devolve ao visitante apenas o próprio IP visto pelo servidor.
  app.get('/v1/demo/ip', (req, res) => res.json({ ip: req.ip }));
  app.post('/v1/auth/login', (_req, res) =>
    res.status(403).json({ error: 'Login por senha desativado na demonstração pública. Use "Explorar demonstração".' }),
  );
  app.post('/v1/auth/demo', createLimiter, (req, res) => {
    const previous = current(req);
    if (previous) destroy(previous.id);
    const sbx = create();
    auth.setSession(res, VISITOR_EMAIL, { sbx: sbx.id });
    res.status(201).json({ email: VISITOR_EMAIL });
  });
  app.post('/v1/auth/logout', (req, res) => {
    const sbx = current(req);
    if (sbx) destroy(sbx.id);
    auth.clearSession(res);
    res.status(204).end();
  });

  // Página pública de inscrição aberta sem sessão: cria um sandbox para o visitante (mesmo limite de criação).
  app.use('/v1/public', (req, res, next) => {
    if (current(req)) return next();
    createLimiter(req, res, () => {
      const sbx = create();
      auth.setSession(res, VISITOR_EMAIL, { sbx: sbx.id });
      req.newSandbox = sbx;
      next();
    });
  });

  app.use('/v1', (req, res, next) => {
    const sbx = req.newSandbox ?? current(req);
    if (!sbx) return res.status(401).json({ error: 'Sessão de demonstração expirada. Clique em "Explorar demonstração".' });
    touch(sbx);
    req.sandbox = sbx;
    next();
  });
  app.use('/v1', writeLimiter);
  app.use('/v1', (req, res, next) => {
    // Repassa a requisição para a aplicação isolada do visitante (as rotas /v1/public não exigem sessão).
    req.url = req.originalUrl; // app.use('/v1') remove o prefixo; a aplicação do sandbox espera o caminho completo
    req.sandbox.ctx.app(req, res, next);
  });

  serveWeb(app, config.webDistDir);
  app.use(errorHandler(logger));

  // Um único agendador percorre todos os sandboxes (campanhas agendadas e automações com atraso).
  let timer = null;
  let ticking = false;
  async function tick() {
    if (ticking) return;
    ticking = true;
    try {
      sweep();
      for (const sbx of [...sandboxes.values()]) await sbx.ctx.scheduler.tick();
    } finally {
      ticking = false;
    }
  }

  return {
    app,
    sandboxes,
    tick,
    scheduler: {
      start() {
        timer ??= setInterval(tick, config.schedulerIntervalMs);
        timer.unref?.();
      },
      stop() {
        clearInterval(timer);
        timer = null;
      },
    },
    close() {
      for (const id of [...sandboxes.keys()]) destroy(id);
    },
  };
}
