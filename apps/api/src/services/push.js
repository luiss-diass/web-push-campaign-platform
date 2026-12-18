import webpush from 'web-push';
import { createRng, hashSeed } from '../lib/random.js';

/** Serviços de push reconhecidos. Evita SSRF: só enviamos para endpoints desses hosts. */
const ALLOWED_PUSH_HOSTS = [
  /(^|\.)fcm\.googleapis\.com$/, // Chrome, Edge, Opera, Android
  /(^|\.)push\.services\.mozilla\.com$/, // Firefox
  /(^|\.)notify\.windows\.com$/, // Edge legado / Windows
  /(^|\.)push\.apple\.com$/, // Safari (macOS / iOS)
];

export const SIMULATED_ENDPOINT_PREFIX = 'https://push.simulated.invalid/';

export function isAllowedPushEndpoint(endpoint) {
  try {
    const url = new URL(endpoint);
    return url.protocol === 'https:' && ALLOWED_PUSH_HOSTS.some((re) => re.test(url.hostname));
  } catch {
    return false;
  }
}

/**
 * Resultado determinístico para inscrições sintéticas (mesmo token => mesmo resultado).
 * Nunca há chamada de rede: dados simulados ficam marcados com is_simulated = 1.
 */
export function simulateOutcome(token) {
  const rng = createRng(hashSeed(token));
  const r = rng.next();
  if (r < 0.03) return { status: 'expired', error: 'HTTP 410 (simulado)' };
  if (r < 0.055) return { status: 'failed', error: 'HTTP 503 (simulado)' };
  const shown = rng.chance(0.9);
  const ctr = 0.08 + rng.next() * 0.12;
  const clicked = shown && rng.chance(ctr);
  return {
    status: 'sent',
    shownAfterSec: shown ? rng.int(1, 120) : null,
    clickedAfterSec: clicked ? rng.int(30, 5400) : null,
  };
}

/** Transporte real (Web Push Protocol + VAPID). Usado apenas para inscrições reais. */
export function createWebPushTransport(config) {
  return async function send(subscription, payload) {
    if (config.pushDryRun) return { status: 'sent', dryRun: true };
    if (!isAllowedPushEndpoint(subscription.endpoint)) {
      return { status: 'failed', error: 'Endpoint fora dos serviços de push permitidos' };
    }
    try {
      await webpush.sendNotification(
        { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
        JSON.stringify(payload),
        {
          vapidDetails: { subject: config.vapid.subject, publicKey: config.vapid.publicKey, privateKey: config.vapid.privateKey },
          TTL: 3600,
          urgency: 'normal',
          timeout: 10_000,
        },
      );
      return { status: 'sent' };
    } catch (err) {
      if (err.statusCode === 404 || err.statusCode === 410) return { status: 'expired', error: `HTTP ${err.statusCode}` };
      return { status: 'failed', error: err.statusCode ? `HTTP ${err.statusCode}` : err.code || 'Erro de rede' };
    }
  };
}
