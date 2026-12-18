import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { badRequest, notFound } from '../lib/errors.js';
import { randomToken } from '../lib/random.js';
import { iso } from '../lib/time.js';
import { parse, subscriptionInput } from '../lib/validate.js';
import { isAllowedPushEndpoint } from '../services/push.js';


/** Endpoints públicos usados pela página de inscrição e pelo service worker. */
export function publicRoutes({ db, config, automations, clock }) {
  const r = Router();
  const limiter = rateLimit({ windowMs: 60_000, limit: config.publicRateLimit ?? 60, standardHeaders: 'draft-8', legacyHeaders: false, validate: { creationStack: false } });
  r.use(limiter);

  r.get('/config', (_req, res) => {
    const interests = db.prepare('SELECT name, label FROM tags WHERE is_public = 1 ORDER BY label').all();
    res.json({ vapidPublicKey: config.vapid.publicKey, brand: 'Lumen Store', interests, publicDemo: !!config.publicDemo });
  });

  r.post('/subscriptions', async (req, res) => {
    const input = parse(subscriptionInput, req.body);
    const { endpoint, keys } = input.subscription;
    if (!isAllowedPushEndpoint(endpoint)) throw badRequest('Endpoint de push não reconhecido');
    const now = iso(clock());
    const ua = String(req.get('user-agent') || '').slice(0, 200);

    const existing = db.prepare('SELECT * FROM subscriptions WHERE endpoint = ?').get(endpoint);
    let contact = existing
      ? db.prepare('SELECT * FROM contacts WHERE id = ?').get(existing.contact_id)
      : input.externalId
        ? db.prepare('SELECT * FROM contacts WHERE external_id = ? AND is_simulated = 0').get(input.externalId)
        : null;
    let created = false;
    if (!contact) {
      const externalId = `web-${randomToken(9)}`;
      const c = db
        .prepare(`INSERT INTO contacts (external_id, name, plan, is_simulated, created_at) VALUES (?, ?, 'free', 0, ?)`)
        .run(externalId, input.name || null, now);
      contact = db.prepare('SELECT * FROM contacts WHERE id = ?').get(Number(c.lastInsertRowid));
      created = true;
    } else if (input.name) {
      db.prepare('UPDATE contacts SET name = ? WHERE id = ?').run(input.name, contact.id);
    }

    if (input.interests.length) {
      const tagIds = db
        .prepare(`SELECT id, name FROM tags WHERE is_public = 1 AND name IN (${input.interests.map(() => '?').join(',')})`)
        .all(...input.interests);
      const ins = db.prepare('INSERT OR IGNORE INTO contact_tags (contact_id, tag_id) VALUES (?, ?)');
      for (const t of tagIds) ins.run(contact.id, t.id);
    }

    let subscriptionId;
    if (existing) {
      db.prepare(`UPDATE subscriptions SET p256dh = ?, auth = ?, status = 'active', user_agent = ?, updated_at = ? WHERE id = ?`)
        .run(keys.p256dh, keys.auth, ua, now, existing.id);
      subscriptionId = existing.id;
    } else {
      const s = db
        .prepare(`INSERT INTO subscriptions (contact_id, endpoint, p256dh, auth, user_agent, status, is_simulated, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, 'active', 0, ?, ?)`)
        .run(contact.id, endpoint, keys.p256dh, keys.auth, ua, now, now);
      subscriptionId = Number(s.lastInsertRowid);
    }

    // Novo contato dispara o evento "signup" (automação de boas-vindas, se ativa).
    let effects = null;
    if (created) effects = await automations.ingestEvent({ type: 'signup', contactId: contact.id, source: 'web' });
    res.status(existing ? 200 : 201).json({ subscriptionId, externalId: contact.external_id, welcome: effects?.executed?.length > 0 });
  });

  r.post('/unsubscribe', (req, res) => {
    const { endpoint } = parse(z.object({ endpoint: z.string().url().max(1000) }), req.body);
    const out = db.prepare(`UPDATE subscriptions SET status = 'unsubscribed', updated_at = ? WHERE endpoint = ? AND is_simulated = 0`)
      .run(iso(clock()), endpoint);
    if (!out.changes) throw notFound('Inscrição');
    res.status(204).end();
  });

  /** Chamado pelo service worker: confirma exibição e clique (métricas reais). */
  r.post('/track', (req, res) => {
    const { token, action } = parse(z.object({ token: z.string().min(10).max(64), action: z.enum(['shown', 'click']) }), req.body);
    const now = iso(clock());
    const sql = action === 'shown'
      ? 'UPDATE deliveries SET shown_at = COALESCE(shown_at, ?) WHERE token = ?'
      : 'UPDATE deliveries SET clicked_at = COALESCE(clicked_at, ?), shown_at = COALESCE(shown_at, ?) WHERE token = ?';
    const out = action === 'shown' ? db.prepare(sql).run(now, token) : db.prepare(sql).run(now, now, token);
    if (!out.changes) throw notFound('Entrega');
    res.status(204).end();
  });

  return r;
}
