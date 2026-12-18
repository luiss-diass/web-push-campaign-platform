import assert from 'node:assert/strict';
import { test } from 'node:test';
import request from 'supertest';
import { completePublicDemoSecrets, loadConfig } from '../src/config.js';
import { createPublicDemo } from '../src/public-demo.js';
import { KEYS, REAL_ENDPOINT } from './helpers.js';

function setupPublic(overrides = {}) {
  let t = 1_000_000;
  const sent = [];
  const config = completePublicDemoSecrets(
    loadConfig({
      skipEnvFile: true,
      publicDemo: true,
      sessionSecret: 'p'.repeat(48),
      vapid: { publicKey: '', privateKey: '', subject: 'mailto:t@test.local' },
      webDistDir: '/nonexistent',
      corsOrigins: [],
      secureCookies: false, // supertest usa http
      publicDemoMaxSandboxes: 3,
      publicDemoIdleMinutes: 30,
      publicDemoRealPushLimit: 2,
      publicRateLimit: 10_000,
      publicDemoCreateLimit: 1000,
      ...overrides,
    }),
  );
  const demo = createPublicDemo({
    config,
    clock: () => new Date('2026-12-18T12:00:00.000Z'),
    logger: { error() {} },
    now: () => t,
    transport: async (sub) => {
      sent.push(sub.endpoint);
      return { status: 'sent' };
    },
  });
  return { ...demo, config, sent, request: request(demo.app), advance: (min) => { t += min * 60_000; } };
}

async function visitor(p) {
  const agent = request.agent(p.app);
  await agent.post('/v1/auth/demo').expect(201);
  return agent;
}

test('público: info, login por senha bloqueado e rotas exigem sandbox', async () => {
  const p = setupPublic();
  const info = await p.request.get('/v1/demo/info').expect(200);
  assert.equal(info.body.publicDemo, true);
  await p.request.post('/v1/auth/login').send({ email: 'admin@demo.local', password: 'x' }).expect(403);
  await p.request.get('/v1/contacts').expect(401);
  await p.request.get('/v1/meta').expect(401);
});

test('público: "Explorar demonstração" cria ambiente com dados fictícios e todos os módulos respondem', async () => {
  const p = setupPublic();
  const a = await visitor(p);
  const me = await a.get('/v1/auth/me').expect(200);
  assert.equal(me.body.email, 'visitante@demo.local');
  const meta = await a.get('/v1/meta').expect(200);
  assert.equal(meta.body.publicDemo, true);
  for (const path of ['/v1/stats/overview', '/v1/campaigns', '/v1/segments', '/v1/contacts', '/v1/automations', '/v1/automations/runs', '/v1/events', '/v1/subscriptions']) {
    await a.get(path).expect(200);
  }
  const contacts = await a.get('/v1/contacts?pageSize=100').expect(200);
  assert.ok(contacts.body.total > 100);
  assert.ok(contacts.body.items.every((c) => c.is_simulated === 1));
});

test('público: alterações de um visitante não aparecem para outro', async () => {
  const p = setupPublic();
  const a = await visitor(p);
  const b = await visitor(p);
  const before = (await b.get('/v1/contacts').expect(200)).body.total;
  const created = await a.post('/v1/contacts').send({ name: 'Visitante A', plan: 'plus' }).expect(201);
  await a.get(`/v1/contacts/${created.body.id}`).expect(200);
  assert.equal((await b.get('/v1/contacts').expect(200)).body.total, before);
  assert.equal((await b.get('/v1/contacts?search=Visitante%20A').expect(200)).body.total, 0);
  // Reset afeta apenas o próprio sandbox.
  await b.post('/v1/demo/reset').expect(200);
  assert.equal((await a.get('/v1/contacts?search=Visitante%20A').expect(200)).body.total, 1);
});

test('público: sessão adulterada ou de outro segredo não acessa sandbox', async () => {
  const p = setupPublic();
  const a = await visitor(p);
  const [sbxId] = p.sandboxes.keys();
  const forged = Buffer.from(JSON.stringify({ sub: 'x', sbx: sbxId, exp: Date.now() + 60_000 })).toString('base64url');
  await p.request.get('/v1/contacts').set('Cookie', `wpc_session=${forged}.assinatura`).expect(401);
  await a.get('/v1/contacts').expect(200);
});

test('público: X-Api-Key desativada e configurações sensíveis não expostas', async () => {
  const p = setupPublic();
  const a = await visitor(p);
  await p.request.post('/v1/events').set('X-Api-Key', '').send({ type: 'signup', contactId: 1 }).expect(401);
  const body = JSON.stringify((await a.get('/v1/meta').expect(200)).body) + JSON.stringify((await a.get('/v1/public/config')).body);
  assert.ok(!body.includes(p.config.sessionSecret));
  assert.ok(!body.includes(p.config.vapid.privateKey));
});

test('público: push real só para inscrições do próprio sandbox e com limite', async () => {
  const p = setupPublic();
  const a = await visitor(p);
  const b = await visitor(p);
  const sub = await a.post('/v1/public/subscriptions').send({ subscription: { endpoint: REAL_ENDPOINT(7), keys: KEYS } }).expect(201);
  // Visitante B não enxerga nem consegue disparar para a inscrição de A.
  assert.equal((await b.get('/v1/subscriptions').expect(200)).body.length, 0);
  await b.post(`/v1/subscriptions/${sub.body.subscriptionId}/test`).expect(404);
  const sentBefore = p.sent.length; // boas-vindas automática pode ter usado envios
  for (let i = sentBefore; i < 2; i++) await a.post(`/v1/subscriptions/${sub.body.subscriptionId}/test`).expect(200);
  const over = await a.post(`/v1/subscriptions/${sub.body.subscriptionId}/test`).expect(200);
  assert.equal(over.body.failed, 1);
  assert.equal(p.sent.length, 2);
});

test('público: página de inscrição sem sessão recebe sandbox próprio', async () => {
  const p = setupPublic();
  const agent = request.agent(p.app);
  const cfg = await agent.get('/v1/public/config').expect(200);
  assert.equal(cfg.body.publicDemo, true);
  assert.ok(cfg.body.vapidPublicKey.length > 80);
  assert.equal(p.sandboxes.size, 1);
  await agent.get('/v1/auth/me').expect(200);
  await agent.get('/v1/public/config').expect(200);
  assert.equal(p.sandboxes.size, 1);
});

test('público: ociosidade expira sandbox e capacidade descarta o menos usado', async () => {
  const p = setupPublic();
  const a = await visitor(p);
  p.advance(31);
  await a.get('/v1/contacts').expect(401);
  assert.equal(p.sandboxes.size, 0);
  const agents = [];
  for (let i = 0; i < 4; i++) agents.push(await visitor(p));
  assert.equal(p.sandboxes.size, 3);
  await agents[0].get('/v1/contacts').expect(401);
  await agents[3].get('/v1/contacts').expect(200);
  await agents[3].post('/v1/auth/logout').expect(204);
  assert.equal(p.sandboxes.size, 2);
});

test('público: limites de criação e de escrita por sandbox', async () => {
  const p = setupPublic({ publicDemoCreateLimit: 2, publicDemoWriteLimit: 3 });
  const a = await visitor(p);
  await visitor(p);
  await request(p.app).post('/v1/auth/demo').expect(429);
  for (let i = 0; i < 3; i++) await a.post('/v1/segments/preview').send({ match: 'all', conditions: [] });
  await a.post('/v1/segments/preview').send({ match: 'all', conditions: [] }).expect(429);
  await a.get('/v1/contacts').expect(200);
});

test('público: agendador percorre os sandboxes; chaves VAPID derivadas são estáveis', async () => {
  const p = setupPublic();
  await visitor(p);
  await visitor(p);
  await p.tick();
  const again = completePublicDemoSecrets(loadConfig({ skipEnvFile: true, publicDemo: true, sessionSecret: 'p'.repeat(48), vapid: { publicKey: '', privateKey: '' } }));
  assert.equal(again.vapid.publicKey, p.config.vapid.publicKey);
  assert.equal(Buffer.from(again.vapid.publicKey, 'base64url').length, 65);
});
