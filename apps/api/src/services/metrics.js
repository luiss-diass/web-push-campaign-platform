/**
 * Interações (exibição/clique) só contam depois que acontecem: o simulador grava horários futuros
 * para envios recentes. `now_iso()` é registrada por registerSqlFunctions com o relógio da aplicação.
 */
export const SHOWN = `d.shown_at IS NOT NULL AND d.shown_at <= now_iso()`;
export const CLICKED = `d.clicked_at IS NOT NULL AND d.clicked_at <= now_iso()`;

/** Agregações de entrega/interação reaproveitadas por campanhas, automações e dashboard. */
export const DELIVERY_AGG = `
  COUNT(*) AS total,
  COALESCE(SUM(d.status = 'sent'), 0) AS sent,
  COALESCE(SUM(d.status = 'failed'), 0) AS failed,
  COALESCE(SUM(d.status = 'expired'), 0) AS expired,
  COALESCE(SUM(d.status = 'queued'), 0) AS queued,
  COALESCE(SUM(${SHOWN}), 0) AS shown,
  COALESCE(SUM(${CLICKED}), 0) AS clicked,
  COALESCE(SUM(d.is_simulated = 0), 0) AS real,
  COALESCE(SUM(d.is_simulated = 1), 0) AS simulated`;

export function withRates(row) {
  const r = { ...row };
  const attempted = r.sent + r.failed + r.expired;
  r.deliveryRate = attempted ? r.sent / attempted : null;
  r.showRate = r.sent ? r.shown / r.sent : null;
  r.clickRate = r.sent ? r.clicked / r.sent : null;
  return r;
}

export function sourceFilter(source, alias = 'd') {
  if (source === 'real') return ` AND ${alias}.is_simulated = 0`;
  if (source === 'simulated') return ` AND ${alias}.is_simulated = 1`;
  return '';
}

export function registerSqlFunctions(db, clock) {
  db.function('now_iso', { deterministic: false }, () => clock().toISOString());
}
