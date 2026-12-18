import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { randomToken } from '../lib/random.js';
import { iso } from '../lib/time.js';
import { automationInput, campaignInput, eventInput, idParam, parse } from '../lib/validate.js';
import { EVENT_TYPES } from '../services/automations.js';
import { CLICKED } from '../services/metrics.js';
import { audienceCounts, parseStoredRules, rulesSchema } from '../services/segments.js';
import { seedDemo } from '../db/seed.js';
import { transaction } from '../db/index.js';
import { SIMULATED_ENDPOINT_PREFIX } from '../services/push.js';

const id = (req) => parse(idParam, req.params.id);

export function adminRoutes(ctx) {
  const { db, config, auth, campaigns, automations, stats, dispatcher, clock } = ctx;
  const r = Router();

  // ---------- Autenticação ----------
  const loginLimiter = rateLimit({ windowMs: 15 * 60_000, limit: config.loginRateLimit ?? 20, standardHeaders: 'draft-8', legacyHeaders: false, validate: { creationStack: false } });
  r.post('/auth/login', loginLimiter, (req, res) => {
    const { email, password } = parse(z.object({ email: z.string().max(200), password: z.string().max(200) }), req.body);
    if (!auth.checkCredentials(email, password)) return res.status(401).json({ error: 'E-mail ou senha inválidos' });
    auth.setSession(res, config.adminEmail);
    res.json({ email: config.adminEmail });
  });
  // Informa ao front-end se esta instância é a demonstração pública (a versão pública sobrescreve esta rota).
  r.get('/demo/info', (_req, res) => res.json({ publicDemo: false }));
  r.post('/auth/logout', (_req, res) => {
    auth.clearSession(res);
    res.status(204).end();
  });

  // Ingestão de eventos aceita sessão do painel OU X-Api-Key (integração servidor-a-servidor).
  r.post('/events', auth.requireSessionOrApiKey, async (req, res) => {
    const input = parse(eventInput, req.body);
    const contact = input.contactId
      ? db.prepare('SELECT * FROM contacts WHERE id = ?').get(input.contactId)
      : db.prepare('SELECT * FROM contacts WHERE external_id = ?').get(input.externalId);
    if (!contact) throw notFound('Contato');
    const effects = await automations.ingestEvent({
      type: input.type,
      contactId: contact.id,
      payload: input.payload,
      source: req.authKind === 'api_key' ? 'api' : 'dashboard',
      isSimulated: !!contact.is_simulated,
    });
    res.status(202).json(effects);
  });

  r.use(auth.requireSession);

  r.get('/auth/me', (req, res) => res.json({ email: req.session.sub }));

  r.get('/meta', (_req, res) => {
    res.json({
      demoMode: config.demoMode,
      publicDemo: !!config.publicDemo,
      publicDemoIdleMinutes: config.publicDemo ? config.publicDemoIdleMinutes : undefined,
      pushDryRun: config.pushDryRun,
      vapidConfigured: !!config.vapid.publicKey,
      eventTypes: EVENT_TYPES,
      tags: db.prepare(`SELECT t.*, (SELECT COUNT(*) FROM contact_tags ct WHERE ct.tag_id = t.id) AS contacts FROM tags t ORDER BY t.label`).all(),
      cities: db.prepare('SELECT DISTINCT city FROM contacts WHERE city IS NOT NULL ORDER BY city').all().map((c) => c.city),
      plans: ['free', 'plus', 'premium'],
    });
  });

  // ---------- Dashboard ----------
  r.get('/stats/overview', (req, res) => {
    const q = parse(z.object({ source: z.enum(['all', 'real', 'simulated']).default('all'), days: z.coerce.number().int().min(1).max(90).default(30) }), req.query);
    res.json(stats.overview(q));
  });

  // ---------- Contatos ----------
  r.get('/contacts', (req, res) => {
    const q = parse(z.object({
      search: z.string().max(80).optional(),
      tagId: z.coerce.number().int().positive().optional(),
      source: z.enum(['all', 'real', 'simulated']).default('all'),
      plan: z.enum(['free', 'plus', 'premium']).optional(),
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(25),
    }), req.query);
    const where = ['1 = 1'];
    const params = [];
    if (q.search) {
      where.push('(c.name LIKE ? OR c.email LIKE ? OR c.external_id LIKE ?)');
      params.push(...Array(3).fill(`%${q.search}%`));
    }
    if (q.tagId) {
      where.push('EXISTS (SELECT 1 FROM contact_tags ct WHERE ct.contact_id = c.id AND ct.tag_id = ?)');
      params.push(q.tagId);
    }
    if (q.plan) {
      where.push('c.plan = ?');
      params.push(q.plan);
    }
    if (q.source !== 'all') where.push(`c.is_simulated = ${q.source === 'simulated' ? 1 : 0}`);
    const w = where.join(' AND ');
    const total = db.prepare(`SELECT COUNT(*) AS n FROM contacts c WHERE ${w}`).get(...params).n;
    const items = db
      .prepare(`SELECT c.*,
          (SELECT COUNT(*) FROM subscriptions s WHERE s.contact_id = c.id AND s.status = 'active') AS active_subscriptions,
          (SELECT GROUP_CONCAT(ct.tag_id) FROM contact_tags ct WHERE ct.contact_id = c.id) AS tag_ids
        FROM contacts c WHERE ${w} ORDER BY c.is_simulated ASC, c.created_at DESC LIMIT ? OFFSET ?`)
      .all(...params, q.pageSize, (q.page - 1) * q.pageSize)
      .map((c) => ({ ...c, tag_ids: c.tag_ids ? c.tag_ids.split(',').map(Number) : [] }));
    res.json({ items, total, page: q.page, pageSize: q.pageSize });
  });

  r.get('/contacts/:id', (req, res) => {
    const contact = db.prepare('SELECT * FROM contacts WHERE id = ?').get(id(req));
    if (!contact) throw notFound('Contato');
    res.json({
      ...contact,
      tag_ids: db.prepare('SELECT tag_id FROM contact_tags WHERE contact_id = ?').all(contact.id).map((t) => t.tag_id),
      subscriptions: db.prepare('SELECT id, status, is_simulated, user_agent, created_at FROM subscriptions WHERE contact_id = ?').all(contact.id),
      events: db.prepare('SELECT id, type, payload, source, created_at FROM events WHERE contact_id = ? ORDER BY created_at DESC LIMIT 20').all(contact.id),
      deliveries: db
        .prepare(`SELECT d.id, d.status, d.created_at, CASE WHEN ${CLICKED} THEN d.clicked_at END AS clicked_at, COALESCE(cp.name, a.name, 'Teste') AS origin
          FROM deliveries d JOIN subscriptions s ON s.id = d.subscription_id
          LEFT JOIN campaigns cp ON cp.id = d.campaign_id
          LEFT JOIN automation_runs r ON r.id = d.automation_run_id LEFT JOIN automations a ON a.id = r.automation_id
          WHERE s.contact_id = ? ORDER BY d.created_at DESC LIMIT 20`)
        .all(contact.id),
    });
  });

  // Contatos criados no painel são fictícios (is_simulated = 1): nunca recebem push real.
  const contactInput = z.object({
    name: z.string().trim().min(2).max(80),
    email: z.string().trim().email().max(120).optional().nullable().or(z.literal('').transform(() => null)),
    city: z.string().trim().max(60).optional().nullable().or(z.literal('').transform(() => null)),
    plan: z.enum(['free', 'plus', 'premium']).default('free'),
  });
  r.post('/contacts', (req, res) => {
    const c = parse(contactInput.extend({
      tagIds: z.array(z.number().int().positive()).max(50).default([]),
      simulatedDevice: z.boolean().default(true),
    }), req.body);
    const now = iso(clock());
    const created = transaction(db, () => {
      const out = db.prepare(`INSERT INTO contacts (external_id, name, email, city, plan, is_simulated, created_at)
        VALUES (?, ?, ?, ?, ?, 1, ?)`).run(`sim-m${randomToken(5)}`, c.name, c.email ?? null, c.city ?? null, c.plan, now);
      const contactId = Number(out.lastInsertRowid);
      const tagIns = db.prepare('INSERT OR IGNORE INTO contact_tags (contact_id, tag_id) SELECT ?, id FROM tags WHERE id = ?');
      for (const t of c.tagIds) tagIns.run(contactId, t);
      if (c.simulatedDevice) {
        db.prepare(`INSERT INTO subscriptions (contact_id, endpoint, p256dh, auth, user_agent, status, is_simulated, created_at, updated_at)
          VALUES (?, ?, ?, ?, 'Navegador simulado', 'active', 1, ?, ?)`)
          .run(contactId, `${SIMULATED_ENDPOINT_PREFIX}${randomToken(12)}`, randomToken(43), randomToken(11), now, now);
      }
      return contactId;
    });
    res.status(201).json(db.prepare('SELECT * FROM contacts WHERE id = ?').get(created));
  });
  r.put('/contacts/:id', (req, res) => {
    const contactId = id(req);
    const c = parse(contactInput, req.body);
    const out = db.prepare('UPDATE contacts SET name = ?, email = ?, city = ?, plan = ? WHERE id = ?')
      .run(c.name, c.email ?? null, c.city ?? null, c.plan, contactId);
    if (!out.changes) throw notFound('Contato');
    res.json(db.prepare('SELECT * FROM contacts WHERE id = ?').get(contactId));
  });
  // Exclusão remove inscrições, tags, eventos e histórico do contato (ON DELETE CASCADE) — vale também para reais.
  r.delete('/contacts/:id', (req, res) => {
    if (!db.prepare('DELETE FROM contacts WHERE id = ?').run(id(req)).changes) throw notFound('Contato');
    res.status(204).end();
  });

  r.put('/contacts/:id/tags', (req, res) => {
    const contactId = id(req);
    const { tagIds } = parse(z.object({ tagIds: z.array(z.number().int().positive()).max(50) }), req.body);
    if (!db.prepare('SELECT 1 FROM contacts WHERE id = ?').get(contactId)) throw notFound('Contato');
    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM contact_tags WHERE contact_id = ?').run(contactId);
      const ins = db.prepare('INSERT OR IGNORE INTO contact_tags (contact_id, tag_id) SELECT ?, id FROM tags WHERE id = ?');
      for (const t of tagIds) ins.run(contactId, t);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    res.json({ tagIds: db.prepare('SELECT tag_id FROM contact_tags WHERE contact_id = ?').all(contactId).map((t) => t.tag_id) });
  });

  // ---------- Tags ----------
  r.post('/tags', (req, res) => {
    const t = parse(z.object({ label: z.string().trim().min(2).max(40), color: z.string().regex(/^[a-z]{3,10}$/).default('slate') }), req.body);
    const name = t.label.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (db.prepare('SELECT 1 FROM tags WHERE name = ?').get(name)) throw conflict('Tag já existe');
    const out = db.prepare('INSERT INTO tags (name, label, color) VALUES (?, ?, ?)').run(name, t.label, t.color);
    res.status(201).json(db.prepare('SELECT * FROM tags WHERE id = ?').get(Number(out.lastInsertRowid)));
  });

  // ---------- Segmentos ----------
  const segmentInput = z.object({ name: z.string().trim().min(2).max(80), description: z.string().max(240).optional().nullable(), rules: rulesSchema });
  const segmentOut = (s) => {
    const rules = parseStoredRules(s.rules);
    return { ...s, rules, audience: audienceCounts(db, rules) };
  };
  r.get('/segments', (_req, res) => res.json(db.prepare('SELECT * FROM segments ORDER BY name').all().map(segmentOut)));
  r.post('/segments/preview', (req, res) => res.json(audienceCounts(db, parse(rulesSchema, req.body))));
  r.post('/segments', (req, res) => {
    const s = parse(segmentInput, req.body);
    if (db.prepare('SELECT 1 FROM segments WHERE name = ?').get(s.name)) throw conflict('Já existe um segmento com esse nome');
    const out = db.prepare('INSERT INTO segments (name, description, rules, created_at) VALUES (?, ?, ?, ?)').run(s.name, s.description ?? null, JSON.stringify(s.rules), iso(clock()));
    res.status(201).json(segmentOut(db.prepare('SELECT * FROM segments WHERE id = ?').get(Number(out.lastInsertRowid))));
  });
  r.put('/segments/:id', (req, res) => {
    const sid = id(req);
    const s = parse(segmentInput, req.body);
    if (db.prepare('SELECT 1 FROM segments WHERE name = ? AND id <> ?').get(s.name, sid)) throw conflict('Já existe um segmento com esse nome');
    const out = db.prepare('UPDATE segments SET name = ?, description = ?, rules = ? WHERE id = ?').run(s.name, s.description ?? null, JSON.stringify(s.rules), sid);
    if (!out.changes) throw notFound('Segmento');
    res.json(segmentOut(db.prepare('SELECT * FROM segments WHERE id = ?').get(sid)));
  });
  r.delete('/segments/:id', (req, res) => {
    const sid = id(req);
    const busy = db.prepare(`SELECT 1 FROM campaigns WHERE segment_id = ? AND status IN ('scheduled','sending')`).get(sid);
    if (busy) throw conflict('Segmento em uso por campanha agendada');
    if (!db.prepare('DELETE FROM segments WHERE id = ?').run(sid).changes) throw notFound('Segmento');
    res.status(204).end();
  });

  // ---------- Campanhas ----------
  r.get('/campaigns', (req, res) => {
    const { status } = parse(z.object({ status: z.enum(['draft', 'scheduled', 'sending', 'sent', 'failed', 'canceled']).optional() }), req.query);
    res.json(campaigns.list({ status }));
  });
  r.post('/campaigns', (req, res) => res.status(201).json(campaigns.create(parse(campaignInput, req.body))));
  r.get('/campaigns/:id', (req, res) => res.json(campaigns.detail(id(req))));
  r.get('/campaigns/:id/deliveries', (req, res) => {
    const q = parse(z.object({ limit: z.coerce.number().int().min(1).max(200).default(50), offset: z.coerce.number().int().min(0).default(0) }), req.query);
    res.json(campaigns.deliveries(id(req), q));
  });
  r.put('/campaigns/:id', (req, res) => res.json(campaigns.update(id(req), parse(campaignInput, req.body))));
  r.delete('/campaigns/:id', (req, res) => {
    campaigns.remove(id(req));
    res.status(204).end();
  });
  r.post('/campaigns/:id/send', async (req, res) => res.json(await campaigns.send(id(req))));
  r.post('/campaigns/:id/schedule', (req, res) => {
    const { scheduledAt } = parse(z.object({ scheduledAt: z.iso.datetime({ offset: true }) }), req.body);
    res.json(campaigns.schedule(id(req), new Date(scheduledAt)));
  });
  r.post('/campaigns/:id/cancel', (req, res) => res.json(campaigns.cancel(id(req))));
  r.post('/campaigns/:id/duplicate', (req, res) => res.status(201).json(campaigns.duplicate(id(req))));

  // ---------- Automações ----------
  r.get('/automations', (_req, res) => res.json(automations.list()));
  r.post('/automations', (req, res) => res.status(201).json(automations.create(parse(automationInput, req.body))));
  r.put('/automations/:id', (req, res) => res.json(automations.update(id(req), parse(automationInput, req.body))));
  r.patch('/automations/:id', (req, res) => {
    const { enabled } = parse(z.object({ enabled: z.boolean() }), req.body);
    res.json(automations.setEnabled(id(req), enabled));
  });
  r.delete('/automations/:id', (req, res) => {
    automations.remove(id(req));
    res.status(204).end();
  });
  r.get('/automations/runs', (req, res) => {
    const q = parse(z.object({ automationId: z.coerce.number().int().positive().optional(), limit: z.coerce.number().int().min(1).max(200).default(50) }), req.query);
    res.json(automations.runs(q.automationId, q));
  });
  r.post('/automations/process-due', async (_req, res) => res.json(await automations.processDueRuns()));

  // ---------- Eventos ----------
  r.get('/events', (req, res) => {
    const { limit } = parse(z.object({ limit: z.coerce.number().int().min(1).max(200).default(50) }), req.query);
    res.json(db
      .prepare(`SELECT e.*, c.name AS contact_name, c.external_id,
          (SELECT COUNT(*) FROM automation_runs r WHERE r.event_id = e.id) AS runs
        FROM events e JOIN contacts c ON c.id = e.contact_id ORDER BY e.created_at DESC, e.id DESC LIMIT ?`)
      .all(limit)
      .map((e) => ({ ...e, payload: JSON.parse(e.payload) })));
  });

  // ---------- Inscrições reais ----------
  r.get('/subscriptions', (_req, res) => {
    res.json(db
      .prepare(`SELECT s.id, s.status, s.user_agent, s.created_at, s.updated_at, c.id AS contact_id, c.name AS contact_name, c.external_id,
          substr(s.endpoint, 1, instr(substr(s.endpoint, 9), '/') + 8) AS push_service
        FROM subscriptions s JOIN contacts c ON c.id = s.contact_id WHERE s.is_simulated = 0 ORDER BY s.created_at DESC`)
      .all());
  });
  r.post('/subscriptions/:id/test', async (req, res) => {
    const sub = db
      .prepare(`SELECT s.id, s.endpoint, s.p256dh, s.auth, s.is_simulated, s.status, c.name FROM subscriptions s
        JOIN contacts c ON c.id = s.contact_id WHERE s.id = ?`)
      .get(id(req));
    if (!sub) throw notFound('Inscrição');
    if (sub.status !== 'active') throw badRequest('Inscrição inativa');
    const summary = await dispatcher.deliver([sub], {
      buildMessage: () => ({ title: 'Notificação de teste', body: 'Se você está vendo isto, o Web Push está funcionando 🎉', url: '/subscribe' }),
    });
    res.json(summary);
  });

  r.post('/subscriptions/:id/revoke', (req, res) => {
    const subId = id(req);
    const out = db.prepare(`UPDATE subscriptions SET status = 'unsubscribed', updated_at = ? WHERE id = ? AND is_simulated = 0`).run(iso(clock()), subId);
    if (!out.changes) throw notFound('Inscrição');
    res.json({ id: subId, status: 'unsubscribed' });
  });

  // ---------- Modo demonstrativo ----------
  r.post('/demo/reset', (_req, res) => {
    if (!config.demoMode) throw badRequest('Disponível apenas com DEMO_MODE=true');
    res.json(seedDemo(db, { now: clock() }));
  });

  return r;
}
