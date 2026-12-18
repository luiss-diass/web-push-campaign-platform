import { transaction } from '../db/index.js';
import { randomToken } from '../lib/random.js';
import { iso } from '../lib/time.js';
import { simulateOutcome } from './push.js';

async function runPool(items, size, worker) {
  let i = 0;
  const runners = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) await worker(items[i++]);
  });
  await Promise.all(runners);
}

/**
 * Cria entregas (deliveries) e as envia. Inscrições simuladas recebem resultado sintético;
 * inscrições reais passam pelo transporte Web Push.
 */
export function createDispatcher({ db, transport, clock }) {
  const insert = db.prepare(`INSERT INTO deliveries
    (campaign_id, automation_run_id, subscription_id, token, status, is_simulated, created_at)
    VALUES (?, ?, ?, ?, 'queued', ?, ?)`);
  const update = db.prepare(`UPDATE deliveries
    SET status = ?, error = ?, sent_at = ?, shown_at = ?, clicked_at = ? WHERE id = ?`);
  const expire = db.prepare(`UPDATE subscriptions SET status = 'expired', updated_at = ? WHERE id = ?`);

  async function deliver(targets, { campaignId = null, runId = null, buildMessage }) {
    const now = clock();
    const rows = transaction(db, () =>
      targets.map((sub) => {
        const token = randomToken();
        const r = insert.run(campaignId, runId, sub.id, token, sub.is_simulated, iso(now));
        return { id: Number(r.lastInsertRowid), token, sub };
      }),
    );

    const summary = { total: rows.length, sent: 0, failed: 0, expired: 0, real: 0, simulated: 0 };
    await runPool(rows, 8, async ({ id, token, sub }) => {
      const message = buildMessage(sub);
      let outcome;
      if (sub.is_simulated) {
        outcome = simulateOutcome(token);
        summary.simulated++;
      } else {
        outcome = await transport(sub, { ...message, token, icon: '/icon-192.png', badge: '/badge-72.png' });
        summary.real++;
      }
      const sentAt = clock();
      const after = (sec) => (sec == null ? null : iso(sentAt.getTime() + sec * 1000));
      update.run(
        outcome.status,
        outcome.error ?? null,
        outcome.status === 'sent' ? iso(sentAt) : null,
        after(outcome.shownAfterSec),
        after(outcome.clickedAfterSec),
        id,
      );
      if (outcome.status === 'expired') expire.run(iso(sentAt), sub.id);
      summary[outcome.status]++;
    });
    return summary;
  }

  return { deliver };
}
