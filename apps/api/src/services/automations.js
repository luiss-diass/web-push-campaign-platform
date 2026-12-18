import { conflict, notFound } from '../lib/errors.js';
import { renderTemplate } from '../lib/template.js';
import { addHours, addMinutes, iso } from '../lib/time.js';
import { DELIVERY_AGG, withRates, CLICKED } from './metrics.js';

export const EVENT_TYPES = [
  { type: 'signup', label: 'Cadastro concluído' },
  { type: 'cart_abandoned', label: 'Carrinho abandonado' },
  { type: 'purchase', label: 'Compra realizada' },
  { type: 'price_drop', label: 'Queda de preço em item favorito' },
  { type: 'inactive_7d', label: 'Inativo há 7 dias' },
];

export function createAutomationService({ db, dispatcher, clock }) {
  const getAutomation = (id) => db.prepare('SELECT * FROM automations WHERE id = ?').get(id);

  function list() {
    const rows = db
      .prepare(`SELECT a.*,
          (SELECT COUNT(*) FROM automation_runs r WHERE r.automation_id = a.id) AS runs,
          (SELECT COUNT(*) FROM automation_runs r WHERE r.automation_id = a.id AND r.status = 'pending') AS pending,
          (SELECT COUNT(*) FROM automation_runs r WHERE r.automation_id = a.id AND r.status = 'canceled') AS canceled,
          (SELECT COUNT(*) FROM automation_runs r WHERE r.automation_id = a.id AND r.status = 'skipped') AS skipped
        FROM automations a ORDER BY a.id`)
      .all();
    const agg = db.prepare(`SELECT ${DELIVERY_AGG} FROM deliveries d
      JOIN automation_runs r ON r.id = d.automation_run_id WHERE r.automation_id = ?`);
    return rows.map((a) => ({ ...a, enabled: !!a.enabled, stats: withRates(agg.get(a.id)) }));
  }

  function runs(automationId, { limit = 50 } = {}) {
    const where = automationId ? 'WHERE r.automation_id = ?' : '';
    return db
      .prepare(`SELECT r.*, a.name AS automation_name, c.name AS contact_name, c.external_id, c.is_simulated,
          (SELECT COUNT(*) FROM deliveries d WHERE d.automation_run_id = r.id AND ${CLICKED}) AS clicks
        FROM automation_runs r JOIN automations a ON a.id = r.automation_id JOIN contacts c ON c.id = r.contact_id
        ${where} ORDER BY r.created_at DESC, r.id DESC LIMIT ?`)
      .all(...(automationId ? [automationId, limit] : [limit]));
  }

  function create(data) {
    const r = db
      .prepare(`INSERT INTO automations (name, event_type, title, body, url, delay_minutes, cancel_on_event, cooldown_hours, enabled, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(data.name, data.eventType, data.title, data.body, data.url ?? null, data.delayMinutes, data.cancelOnEvent ?? null,
        data.cooldownHours, data.enabled ? 1 : 0, iso(clock()));
    return list().find((a) => a.id === Number(r.lastInsertRowid));
  }

  function update(id, data) {
    if (!getAutomation(id)) throw notFound('Automação');
    db.prepare(`UPDATE automations SET name = ?, event_type = ?, title = ?, body = ?, url = ?, delay_minutes = ?,
        cancel_on_event = ?, cooldown_hours = ?, enabled = ? WHERE id = ?`)
      .run(data.name, data.eventType, data.title, data.body, data.url ?? null, data.delayMinutes, data.cancelOnEvent ?? null,
        data.cooldownHours, data.enabled ? 1 : 0, id);
    return list().find((a) => a.id === id);
  }

  function setEnabled(id, enabled) {
    if (!getAutomation(id)) throw notFound('Automação');
    db.prepare('UPDATE automations SET enabled = ? WHERE id = ?').run(enabled ? 1 : 0, id);
    if (!enabled) {
      db.prepare(`UPDATE automation_runs SET status = 'canceled', reason = 'automação desativada', executed_at = ?
        WHERE automation_id = ? AND status = 'pending'`).run(iso(clock()), id);
    }
    return list().find((a) => a.id === id);
  }

  function remove(id) {
    if (!getAutomation(id)) throw notFound('Automação');
    db.prepare('DELETE FROM automations WHERE id = ?').run(id);
  }

  /**
   * Registra um evento de um contato e aplica as automações:
   * 1) cancela execuções pendentes cujo cancel_on_event == tipo do evento (ex.: compra cancela carrinho abandonado);
   * 2) agenda execuções para automações ativas do tipo, respeitando cooldown por contato.
   */
  async function ingestEvent({ type, contactId, payload = {}, source = 'api', isSimulated = false }) {
    const contact = db.prepare('SELECT * FROM contacts WHERE id = ?').get(contactId);
    if (!contact) throw notFound('Contato');
    const now = clock();
    const ev = db
      .prepare('INSERT INTO events (type, contact_id, payload, source, is_simulated, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(type, contactId, JSON.stringify(payload), source, isSimulated ? 1 : 0, iso(now));
    const eventId = Number(ev.lastInsertRowid);

    const canceled = db
      .prepare(`UPDATE automation_runs SET status = 'canceled', reason = ?, executed_at = ?
        WHERE contact_id = ? AND status = 'pending'
          AND automation_id IN (SELECT id FROM automations WHERE cancel_on_event = ?)`)
      .run(`cancelado pelo evento ${type}`, iso(now), contactId, type).changes;

    const effects = { eventId, canceled, scheduled: [], skipped: [], executed: [] };
    const automations = db.prepare('SELECT * FROM automations WHERE enabled = 1 AND event_type = ?').all(type);
    for (const a of automations) {
      const runAt = addMinutes(now, a.delay_minutes);
      let status = 'pending';
      let reason = null;
      if (a.cooldown_hours > 0) {
        const recent = db
          .prepare(`SELECT 1 FROM automation_runs WHERE automation_id = ? AND contact_id = ?
            AND status IN ('pending','sent') AND created_at > ? LIMIT 1`)
          .get(a.id, contactId, iso(addHours(now, -a.cooldown_hours)));
        if (recent) [status, reason] = ['skipped', `cooldown de ${a.cooldown_hours}h`];
      }
      const run = db
        .prepare(`INSERT INTO automation_runs (automation_id, event_id, contact_id, status, reason, run_at, executed_at, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(a.id, eventId, contactId, status, reason, iso(runAt), status === 'skipped' ? iso(now) : null, iso(now));
      const runId = Number(run.lastInsertRowid);
      if (status === 'skipped') effects.skipped.push({ automationId: a.id, runId, reason });
      else if (a.delay_minutes === 0) effects.executed.push({ automationId: a.id, runId, ...(await executeRun(runId)) });
      else effects.scheduled.push({ automationId: a.id, runId, runAt: iso(runAt) });
    }
    return effects;
  }

  async function executeRun(runId) {
    const run = db.prepare('SELECT * FROM automation_runs WHERE id = ?').get(runId);
    if (!run) throw notFound('Execução');
    if (run.status !== 'pending') throw conflict('Execução não está pendente');
    const a = getAutomation(run.automation_id);
    const contact = db.prepare('SELECT * FROM contacts WHERE id = ?').get(run.contact_id);
    const event = run.event_id ? db.prepare('SELECT payload FROM events WHERE id = ?').get(run.event_id) : null;
    const payload = event ? JSON.parse(event.payload) : {};
    const subs = db
      .prepare(`SELECT s.id, s.endpoint, s.p256dh, s.auth, s.is_simulated, c.name, c.city, c.plan
        FROM subscriptions s JOIN contacts c ON c.id = s.contact_id WHERE s.contact_id = ? AND s.status = 'active'`)
      .all(run.contact_id);
    const finish = db.prepare('UPDATE automation_runs SET status = ?, reason = ?, executed_at = ? WHERE id = ?');
    if (!subs.length) {
      finish.run('skipped', 'contato sem inscrição ativa', iso(clock()), runId);
      return { status: 'skipped' };
    }
    const summary = await dispatcher.deliver(subs, {
      runId,
      buildMessage: () => ({
        title: renderTemplate(a.title, { contact, payload }),
        body: renderTemplate(a.body, { contact, payload }),
        url: renderTemplate(a.url || '/', { contact, payload }),
      }),
    });
    const status = summary.sent > 0 ? 'sent' : 'failed';
    finish.run(status, status === 'failed' ? 'nenhuma entrega bem-sucedida' : null, iso(clock()), runId);
    return { status, summary };
  }

  async function processDueRuns() {
    const due = db
      .prepare(`SELECT r.id FROM automation_runs r JOIN automations a ON a.id = r.automation_id
        WHERE r.status = 'pending' AND r.run_at <= ? AND a.enabled = 1 ORDER BY r.run_at LIMIT 200`)
      .all(iso(clock()));
    const results = [];
    for (const { id } of due) results.push({ runId: id, ...(await executeRun(id)) });
    return results;
  }

  return { list, runs, create, update, setEnabled, remove, ingestEvent, executeRun, processDueRuns };
}
