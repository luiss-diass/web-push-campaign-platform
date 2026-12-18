import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db/index.js';

export const ADMIN = { email: 'admin@test.local', password: 'test-password-123' };
export const REAL_ENDPOINT = (n = 1) => `https://fcm.googleapis.com/fcm/send/test-endpoint-${n}`;
export const KEYS = { p256dh: 'BPk1qJ4yQzTeStKeY_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUV', auth: 'authsecret123456' };

/** App isolado: SQLite em memória, relógio controlável e transporte de push falso (nenhuma rede). */
export function setup({ transportResult = { status: 'sent' } } = {}) {
  let now = new Date('2026-12-18T12:00:00.000Z');
  const clock = () => new Date(now);
  const sent = [];
  const transport = async (sub, payload) => {
    sent.push({ endpoint: sub.endpoint, payload });
    return typeof transportResult === 'function' ? transportResult(sub) : transportResult;
  };
  const config = loadConfig({
    skipEnvFile: true,
    adminEmail: ADMIN.email,
    adminPassword: ADMIN.password,
    sessionSecret: 'x'.repeat(48),
    eventsApiKey: 'evk_test_key',
    vapid: { publicKey: 'BTestPublicKey', privateKey: 'unused', subject: 'mailto:t@test.local' },
    corsOrigins: [],
    webDistDir: '/nonexistent',
    demoMode: true,
    publicRateLimit: 10_000,
    loginRateLimit: 10_000,
  });
  const db = openDatabase(':memory:');
  const ctx = createApp({ db, config, transport, clock, logger: { error() {} } });
  const agent = request.agent(ctx.app);
  return {
    ...ctx,
    agent,
    sent,
    request: request(ctx.app),
    advance: (minutes) => { now = new Date(now.getTime() + minutes * 60_000); },
    async login() {
      await agent.post('/v1/auth/login').send(ADMIN).expect(200);
      return agent;
    },
  };
}

export function subscribeReal(t, n = 1, extra = {}) {
  return t.request.post('/v1/public/subscriptions').send({ subscription: { endpoint: REAL_ENDPOINT(n), keys: KEYS }, ...extra });
}
