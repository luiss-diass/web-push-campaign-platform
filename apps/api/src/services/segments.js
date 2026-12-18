import { z } from 'zod';

export const rulesSchema = z
  .object({
    tagsAny: z.array(z.number().int().positive()).max(50).default([]),
    tagsAll: z.array(z.number().int().positive()).max(50).default([]),
    plans: z.array(z.enum(['free', 'plus', 'premium'])).default([]),
    cities: z.array(z.string().min(1).max(80)).max(50).default([]),
    source: z.enum(['all', 'real', 'simulated']).default('all'),
  })
  .strict();

export const DEFAULT_RULES = rulesSchema.parse({});

const placeholders = (n) => Array(n).fill('?').join(',');

/** Converte regras de segmento em cláusula SQL parametrizada (sem interpolação de valores). */
function buildWhere(rules) {
  const where = ["s.status = 'active'"];
  const params = [];
  if (rules.source === 'real') where.push('s.is_simulated = 0');
  if (rules.source === 'simulated') where.push('s.is_simulated = 1');
  if (rules.plans.length) {
    where.push(`c.plan IN (${placeholders(rules.plans.length)})`);
    params.push(...rules.plans);
  }
  if (rules.cities.length) {
    where.push(`c.city IN (${placeholders(rules.cities.length)})`);
    params.push(...rules.cities);
  }
  if (rules.tagsAny.length) {
    where.push(`EXISTS (SELECT 1 FROM contact_tags ct WHERE ct.contact_id = c.id AND ct.tag_id IN (${placeholders(rules.tagsAny.length)}))`);
    params.push(...rules.tagsAny);
  }
  if (rules.tagsAll.length) {
    const unique = [...new Set(rules.tagsAll)];
    where.push(`(SELECT COUNT(DISTINCT ct.tag_id) FROM contact_tags ct WHERE ct.contact_id = c.id AND ct.tag_id IN (${placeholders(unique.length)})) = ?`);
    params.push(...unique, unique.length);
  }
  return { sql: where.join(' AND '), params };
}

export function audienceSubscriptions(db, rules) {
  const { sql, params } = buildWhere(rules);
  return db
    .prepare(`SELECT s.id, s.endpoint, s.p256dh, s.auth, s.is_simulated, c.id AS contact_id, c.name, c.city, c.plan
      FROM subscriptions s JOIN contacts c ON c.id = s.contact_id WHERE ${sql} ORDER BY s.id`)
    .all(...params);
}

export function audienceCounts(db, rules) {
  const { sql, params } = buildWhere(rules);
  const row = db
    .prepare(`SELECT COUNT(DISTINCT c.id) AS contacts, COUNT(*) AS subscriptions,
        COALESCE(SUM(s.is_simulated = 0), 0) AS real, COALESCE(SUM(s.is_simulated = 1), 0) AS simulated
      FROM subscriptions s JOIN contacts c ON c.id = s.contact_id WHERE ${sql}`)
    .get(...params);
  return { ...row };
}

export function parseStoredRules(json) {
  return rulesSchema.parse(JSON.parse(json || '{}'));
}

export function rulesForCampaign(db, campaign) {
  if (!campaign.segment_id) return DEFAULT_RULES;
  const seg = db.prepare('SELECT rules FROM segments WHERE id = ?').get(campaign.segment_id);
  return seg ? parseStoredRules(seg.rules) : DEFAULT_RULES;
}
