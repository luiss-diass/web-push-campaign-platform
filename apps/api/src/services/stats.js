import { addDays, iso } from '../lib/time.js';
import { CLICKED, DELIVERY_AGG, SHOWN, sourceFilter, withRates } from './metrics.js';

export function createStatsService({ db, clock }) {
  function overview({ source = 'all', days = 30 } = {}) {
    const since = iso(addDays(clock(), -days));
    const f = sourceFilter(source);
    const totals = withRates(db.prepare(`SELECT ${DELIVERY_AGG} FROM deliveries d WHERE d.created_at >= ?${f}`).get(since));

    const subs = db
      .prepare(`SELECT COALESCE(SUM(status = 'active' AND is_simulated = 0), 0) AS activeReal,
          COALESCE(SUM(status = 'active' AND is_simulated = 1), 0) AS activeSimulated,
          COALESCE(SUM(status = 'expired'), 0) AS expired,
          COALESCE(SUM(status = 'unsubscribed'), 0) AS unsubscribed,
          COALESCE(SUM(created_at >= ?), 0) AS newInPeriod
        FROM subscriptions s WHERE 1 = 1${sourceFilter(source, 's')}`)
      .get(since);

    const daily = db
      .prepare(`SELECT substr(d.created_at, 1, 10) AS day,
          COALESCE(SUM(d.status = 'sent'), 0) AS sent,
          COALESCE(SUM(d.status IN ('failed','expired')), 0) AS failed,
          COALESCE(SUM(${SHOWN}), 0) AS shown,
          COALESCE(SUM(${CLICKED}), 0) AS clicked
        FROM deliveries d WHERE d.created_at >= ?${f} GROUP BY day ORDER BY day`)
      .all(since);
    const byDay = new Map(daily.map((r) => [r.day, r]));
    const series = [];
    for (let i = days - 1; i >= 0; i--) {
      const day = iso(addDays(clock(), -i)).slice(0, 10);
      series.push(byDay.get(day) ?? { day, sent: 0, failed: 0, shown: 0, clicked: 0 });
    }

    const bySource = db
      .prepare(`SELECT CASE WHEN d.campaign_id IS NOT NULL THEN 'campaign' WHEN d.automation_run_id IS NOT NULL THEN 'automation' ELSE 'test' END AS origin, ${DELIVERY_AGG}
        FROM deliveries d WHERE d.created_at >= ?${f} GROUP BY origin`)
      .all(since)
      .map(withRates);

    const topCampaigns = db
      .prepare(`SELECT c.id, c.name, c.sent_at, ${DELIVERY_AGG}
        FROM campaigns c JOIN deliveries d ON d.campaign_id = c.id
        WHERE c.status = 'sent' AND d.created_at >= ?${f}
        GROUP BY c.id ORDER BY c.sent_at DESC LIMIT 6`)
      .all(since)
      .map(withRates);

    const campaigns = db
      .prepare(`SELECT COALESCE(SUM(status = 'sent'), 0) AS sent, COALESCE(SUM(status = 'scheduled'), 0) AS scheduled,
          COALESCE(SUM(status = 'draft'), 0) AS draft FROM campaigns`)
      .get();
    const automations = db
      .prepare(`SELECT COUNT(*) AS total, COALESCE(SUM(enabled), 0) AS enabled,
          (SELECT COUNT(*) FROM automation_runs WHERE status = 'pending') AS pendingRuns FROM automations`)
      .get();

    return { source, days, totals, subscriptions: { ...subs }, series, bySource, topCampaigns, campaigns: { ...campaigns }, automations: { ...automations } };
  }

  return { overview };
}
