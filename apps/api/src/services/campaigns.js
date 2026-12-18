import { badRequest, conflict, notFound } from '../lib/errors.js';
import { renderTemplate } from '../lib/template.js';
import { iso } from '../lib/time.js';
import { DELIVERY_AGG, withRates, CLICKED, SHOWN } from './metrics.js';
import { audienceCounts, audienceSubscriptions, rulesForCampaign } from './segments.js';

export function createCampaignService({ db, dispatcher, clock }) {
  const get = (id) => db.prepare('SELECT * FROM campaigns WHERE id = ?').get(id);

  function requireCampaign(id) {
    const c = get(id);
    if (!c) throw notFound('Campanha');
    return c;
  }

  function stats(id) {
    return withRates(db.prepare(`SELECT ${DELIVERY_AGG} FROM deliveries d WHERE d.campaign_id = ?`).get(id));
  }

  function list({ status } = {}) {
    const where = status ? 'WHERE c.status = ?' : '';
    const rows = db
      .prepare(`SELECT c.*, s.name AS segment_name, ${DELIVERY_AGG}
        FROM campaigns c LEFT JOIN segments s ON s.id = c.segment_id
        LEFT JOIN deliveries d ON d.campaign_id = c.id
        ${where} GROUP BY c.id
        ORDER BY COALESCE(c.sent_at, c.scheduled_at, c.created_at) DESC`)
      .all(...(status ? [status] : []));
    // LEFT JOIN conta 1 linha nula em campanhas sem entregas
    return rows.map((r) => withRates({ ...r, total: r.sent + r.failed + r.expired + r.queued }));
  }

  function detail(id) {
    const c = requireCampaign(id);
    const segment = c.segment_id ? db.prepare('SELECT id, name FROM segments WHERE id = ?').get(c.segment_id) : null;
    const audience = ['draft', 'scheduled'].includes(c.status) ? audienceCounts(db, rulesForCampaign(db, c)) : null;
    // Distribuição do tempo entre envio e clique (minutos), em faixas fixas.
    const BUCKETS = [[5, 'até 5 min'], [15, '5–15 min'], [30, '15–30 min'], [60, '30–60 min'], [120, '1–2 h'], [Infinity, '2 h+']];
    const clickLatency = BUCKETS.map(([, label]) => ({ label, clicks: 0 }));
    for (const { m } of db
      .prepare(`SELECT (julianday(clicked_at) - julianday(sent_at)) * 1440 AS m FROM deliveries
        WHERE campaign_id = ? AND clicked_at IS NOT NULL AND clicked_at <= now_iso() AND sent_at IS NOT NULL`)
      .all(id)) {
      clickLatency[BUCKETS.findIndex(([max]) => m < max)].clicks++;
    }
    return { ...c, segment, audience, stats: stats(id), clickLatency };
  }

  function deliveries(id, { limit = 50, offset = 0 } = {}) {
    requireCampaign(id);
    return db
      .prepare(`SELECT d.id, d.status, d.error, d.is_simulated, d.sent_at,
          CASE WHEN ${SHOWN} THEN d.shown_at END AS shown_at, CASE WHEN ${CLICKED} THEN d.clicked_at END AS clicked_at,
          c.name AS contact_name, c.external_id
        FROM deliveries d JOIN subscriptions s ON s.id = d.subscription_id JOIN contacts c ON c.id = s.contact_id
        WHERE d.campaign_id = ? ORDER BY d.is_simulated ASC, d.id DESC LIMIT ? OFFSET ?`)
      .all(id, limit, offset);
  }

  function create(data) {
    const now = iso(clock());
    const r = db
      .prepare(`INSERT INTO campaigns (name, title, body, url, segment_id, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'draft', ?, ?)`)
      .run(data.name, data.title, data.body, data.url ?? null, data.segmentId ?? null, now, now);
    return detail(Number(r.lastInsertRowid));
  }

  function update(id, data) {
    const c = requireCampaign(id);
    if (!['draft', 'scheduled'].includes(c.status)) throw conflict('Só é possível editar rascunhos ou agendadas');
    db.prepare(`UPDATE campaigns SET name = ?, title = ?, body = ?, url = ?, segment_id = ?, updated_at = ? WHERE id = ?`).run(
      data.name, data.title, data.body, data.url ?? null, data.segmentId ?? null, iso(clock()), id,
    );
    return detail(id);
  }

  function remove(id) {
    const c = requireCampaign(id);
    if (!['draft', 'canceled'].includes(c.status)) throw conflict('Só rascunhos ou canceladas podem ser excluídas');
    db.prepare('DELETE FROM campaigns WHERE id = ?').run(id);
  }

  function schedule(id, when) {
    const c = requireCampaign(id);
    if (!['draft', 'scheduled'].includes(c.status)) throw conflict('Campanha não pode ser agendada neste status');
    if (when.getTime() <= clock().getTime()) throw badRequest('A data de agendamento deve estar no futuro');
    db.prepare(`UPDATE campaigns SET status = 'scheduled', scheduled_at = ?, updated_at = ? WHERE id = ?`).run(iso(when), iso(clock()), id);
    return detail(id);
  }

  function cancel(id) {
    const c = requireCampaign(id);
    if (c.status !== 'scheduled') throw conflict('Só campanhas agendadas podem ser canceladas');
    db.prepare(`UPDATE campaigns SET status = 'canceled', updated_at = ? WHERE id = ?`).run(iso(clock()), id);
    return detail(id);
  }

  function duplicate(id) {
    const c = requireCampaign(id);
    return create({ name: `${c.name} (cópia)`, title: c.title, body: c.body, url: c.url, segmentId: c.segment_id });
  }

  async function send(id) {
    const c = requireCampaign(id);
    if (!['draft', 'scheduled'].includes(c.status)) throw conflict('Campanha já enviada ou em envio');
    const targets = audienceSubscriptions(db, rulesForCampaign(db, c));
    if (!targets.length) throw badRequest('O segmento selecionado não possui inscrições ativas');
    // Guarda contra envio duplo concorrente: só um processo muda draft/scheduled -> sending.
    const lock = db
      .prepare(`UPDATE campaigns SET status = 'sending', updated_at = ? WHERE id = ? AND status IN ('draft','scheduled')`)
      .run(iso(clock()), id);
    if (lock.changes === 0) throw conflict('Campanha já está sendo enviada');
    try {
      const summary = await dispatcher.deliver(targets, {
        campaignId: id,
        buildMessage: (sub) => ({
          title: renderTemplate(c.title, { contact: sub }),
          body: renderTemplate(c.body, { contact: sub }),
          url: c.url || '/',
        }),
      });
      const status = summary.sent > 0 ? 'sent' : 'failed';
      db.prepare(`UPDATE campaigns SET status = ?, sent_at = ?, updated_at = ? WHERE id = ?`).run(status, iso(clock()), iso(clock()), id);
      return { campaign: detail(id), summary };
    } catch (err) {
      db.prepare(`UPDATE campaigns SET status = 'failed', updated_at = ? WHERE id = ?`).run(iso(clock()), id);
      throw err;
    }
  }

  async function sendDueScheduled() {
    const due = db
      .prepare(`SELECT id FROM campaigns WHERE status = 'scheduled' AND scheduled_at <= ? ORDER BY scheduled_at`)
      .all(iso(clock()));
    const results = [];
    for (const { id } of due) {
      try {
        results.push(await send(id));
      } catch (err) {
        db.prepare(`UPDATE campaigns SET status = 'failed', updated_at = ? WHERE id = ? AND status = 'scheduled'`).run(iso(clock()), id);
        results.push({ id, error: err.message });
      }
    }
    return results;
  }

  return { list, detail, deliveries, create, update, remove, schedule, cancel, duplicate, send, sendDueScheduled };
}
