import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { seedDemo } from '../src/db/seed.js';
import { ADMIN, KEYS, REAL_ENDPOINT, setup, subscribeReal } from './helpers.js';

describe('autenticação', () => {
  test('rotas administrativas exigem sessão', async () => {
    const t = setup();
    await t.request.get('/v1/campaigns').expect(401);
    await t.request.post('/v1/auth/login').send({ ...ADMIN, password: 'errada' }).expect(401);
  });

  test('login cria cookie HttpOnly/SameSite=Strict e logout encerra', async () => {
    const t = setup();
    const res = await t.request.post('/v1/auth/login').send(ADMIN).expect(200);
    const cookie = res.headers['set-cookie'][0];
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Strict/);
    await t.request.get('/v1/auth/me').set('Cookie', cookie).expect(200);
    await t.request.get('/v1/auth/me').set('Cookie', cookie.replace(/=([^.]+)\./, '=adulterado.')).expect(401);
  });

  test('health e cabeçalhos de segurança', async () => {
    const t = setup();
    const res = await t.request.get('/health').expect(200);
    assert.ok(res.headers['content-security-policy']);
    assert.equal(res.headers['x-powered-by'], undefined);
  });
});

describe('inscrição pública', () => {
  test('cria contato real, aplica interesses e é idempotente por endpoint', async () => {
    const t = setup();
    seedDemo(t.db, { contacts: 20, now: new Date('2026-12-18T12:00:00Z') });
    const first = await subscribeReal(t, 1, { name: 'Visitante', interests: ['moda', 'vip'] }).expect(201);
    assert.match(first.body.externalId, /^web-/);
    const again = await subscribeReal(t, 1).expect(200);
    assert.equal(again.body.subscriptionId, first.body.subscriptionId);
    const contact = t.db.prepare('SELECT * FROM contacts WHERE external_id = ?').get(first.body.externalId);
    assert.equal(contact.is_simulated, 0);
    const tags = t.db.prepare('SELECT t.name FROM contact_tags ct JOIN tags t ON t.id = ct.tag_id WHERE contact_id = ?').all(contact.id).map((r) => r.name);
    assert.deepEqual(tags, ['moda'], 'tags internas (vip) não podem ser autoatribuídas');
  });

  test('novo inscrito recebe a automação de boas-vindas (push real via transporte)', async () => {
    const t = setup();
    seedDemo(t.db, { contacts: 10, now: new Date('2026-12-18T12:00:00Z') });
    const res = await subscribeReal(t, 7, { name: 'Bia Teste' }).expect(201);
    assert.equal(res.body.welcome, true);
    assert.equal(t.sent.length, 1);
    assert.equal(t.sent[0].endpoint, REAL_ENDPOINT(7));
    assert.match(t.sent[0].payload.body, /Oi Bia/);
    assert.ok(t.sent[0].payload.token, 'payload leva token de rastreamento');
  });

  test('rejeita endpoints fora dos serviços de push (proteção SSRF) e payload inválido', async () => {
    const t = setup();
    await t.request.post('/v1/public/subscriptions').send({ subscription: { endpoint: 'https://127.0.0.1/x', keys: KEYS } }).expect(400);
    await t.request.post('/v1/public/subscriptions').send({ subscription: { endpoint: 'nada' } }).expect(400);
    await t.request.post('/v1/public/subscriptions').set('Content-Type', 'application/json').send('{quebrado').expect(400);
  });

  test('rastreamento de exibição/clique e cancelamento de inscrição', async () => {
    const t = setup();
    await subscribeReal(t, 3).expect(201);
    const agent = await t.login();
    const sub = t.db.prepare('SELECT id FROM subscriptions WHERE endpoint = ?').get(REAL_ENDPOINT(3));
    await agent.post(`/v1/subscriptions/${sub.id}/test`).expect(200);
    const token = t.sent.at(-1).payload.token;
    await t.request.post('/v1/public/track').send({ token, action: 'click' }).expect(204);
    const d = t.db.prepare('SELECT shown_at, clicked_at FROM deliveries WHERE token = ?').get(token);
    assert.ok(d.clicked_at && d.shown_at, 'clique implica exibição');
    await t.request.post('/v1/public/track').send({ token: 'token-inexistente-123', action: 'click' }).expect(404);
    await t.request.post('/v1/public/unsubscribe').send({ endpoint: REAL_ENDPOINT(3) }).expect(204);
    assert.equal(t.db.prepare('SELECT status FROM subscriptions WHERE id = ?').get(sub.id).status, 'unsubscribed');
  });
});

describe('segmentação', () => {
  test('preview combina tags (qualquer/todas), plano, cidade e origem', async () => {
    const t = setup();
    seedDemo(t.db, { contacts: 120, now: new Date('2026-12-18T12:00:00Z') });
    const agent = await t.login();
    const meta = (await agent.get('/v1/meta').expect(200)).body;
    const tag = (n) => meta.tags.find((x) => x.name === n).id;
    const all = (await agent.post('/v1/segments/preview').send({}).expect(200)).body;
    const moda = (await agent.post('/v1/segments/preview').send({ tagsAny: [tag('moda')] })).body;
    const modaBeleza = (await agent.post('/v1/segments/preview').send({ tagsAll: [tag('moda'), tag('beleza')] })).body;
    const premiumSp = (await agent.post('/v1/segments/preview').send({ plans: ['premium'], cities: ['São Paulo'] })).body;
    const real = (await agent.post('/v1/segments/preview').send({ source: 'real' })).body;
    assert.ok(all.subscriptions > moda.subscriptions && moda.subscriptions > modaBeleza.subscriptions);
    assert.ok(premiumSp.subscriptions < all.subscriptions);
    assert.equal(real.subscriptions, 0);
    assert.equal(all.real + all.simulated, all.subscriptions);
    await agent.post('/v1/segments/preview').send({ plans: ['gold'] }).expect(400);
    await agent.post('/v1/segments/preview').send({ hack: "1; DROP TABLE contacts" }).expect(400);
  });

  test('CRUD de segmento com nome único', async () => {
    const t = setup();
    const agent = await t.login();
    const s = (await agent.post('/v1/segments').send({ name: 'Teste', rules: { plans: ['plus'] } }).expect(201)).body;
    await agent.post('/v1/segments').send({ name: 'Teste', rules: {} }).expect(409);
    await agent.put(`/v1/segments/${s.id}`).send({ name: 'Teste 2', rules: { plans: ['free'] } }).expect(200);
    await agent.delete(`/v1/segments/${s.id}`).expect(204);
  });
});

describe('campanhas', () => {
  test('envio separa dados simulados (sem rede) de inscrições reais (transporte web-push)', async () => {
    const t = setup();
    seedDemo(t.db, { contacts: 60, now: new Date('2026-12-18T12:00:00Z') });
    await subscribeReal(t, 1, { name: 'Luis Real' });
    t.sent.length = 0;
    const agent = await t.login();
    const c = (await agent.post('/v1/campaigns').send({ name: 'Teste', title: 'Olá {{first_name}}', body: 'Oferta', url: '/x' }).expect(201)).body;
    assert.equal(c.status, 'draft');
    assert.ok(c.audience.subscriptions > 1);
    const { summary, campaign } = (await agent.post(`/v1/campaigns/${c.id}/send`).expect(200)).body;
    assert.equal(summary.real, 1);
    assert.equal(summary.simulated, summary.total - 1);
    assert.equal(t.sent.length, 1, 'somente a inscrição real passa pelo transporte');
    assert.equal(t.sent[0].payload.title, 'Olá Luis');
    assert.equal(campaign.status, 'sent');
    assert.equal(campaign.stats.total, summary.total);
    await agent.post(`/v1/campaigns/${c.id}/send`).expect(409);
    await agent.put(`/v1/campaigns/${c.id}`).send({ name: 'xx', title: 'x', body: 'x' }).expect(409);
  });

  test('inscrição real expirada (410) é marcada como expirada', async () => {
    const t = setup({ transportResult: { status: 'expired', error: 'HTTP 410' } });
    await subscribeReal(t, 9);
    const agent = await t.login();
    const seg = (await agent.post('/v1/segments').send({ name: 'Reais', rules: { source: 'real' } })).body;
    const c = (await agent.post('/v1/campaigns').send({ name: 'Reais', title: 'T', body: 'B', segmentId: seg.id })).body;
    const { summary, campaign } = (await agent.post(`/v1/campaigns/${c.id}/send`).expect(200)).body;
    assert.equal(summary.expired, 1);
    assert.equal(campaign.status, 'failed');
    assert.equal(t.db.prepare('SELECT status FROM subscriptions WHERE endpoint = ?').get(REAL_ENDPOINT(9)).status, 'expired');
  });

  test('agendamento: o agendador envia quando a data chega; cancelamento impede envio', async () => {
    const t = setup();
    seedDemo(t.db, { contacts: 30, now: new Date('2026-12-18T12:00:00Z') });
    const agent = await t.login();
    const mk = async (name) => (await agent.post('/v1/campaigns').send({ name, title: 'T', body: 'B' })).body;
    const a = await mk('Agendada');
    const b = await mk('Cancelada');
    await agent.post(`/v1/campaigns/${a.id}/schedule`).send({ scheduledAt: '2026-12-18T10:00:00Z' }).expect(400);
    await agent.post(`/v1/campaigns/${a.id}/schedule`).send({ scheduledAt: '2026-12-18T13:00:00Z' }).expect(200);
    await agent.post(`/v1/campaigns/${b.id}/schedule`).send({ scheduledAt: '2026-12-18T13:00:00Z' }).expect(200);
    await agent.post(`/v1/campaigns/${b.id}/cancel`).expect(200);
    await t.scheduler.tick();
    assert.equal((await agent.get(`/v1/campaigns/${a.id}`)).body.status, 'scheduled');
    t.advance(61);
    await t.scheduler.tick();
    assert.equal((await agent.get(`/v1/campaigns/${a.id}`)).body.status, 'sent');
    assert.equal((await agent.get(`/v1/campaigns/${b.id}`)).body.status, 'canceled');
  });

  test('validação de campanha: URL externa precisa ser https, sem protocol-relative', async () => {
    const t = setup();
    const agent = await t.login();
    await agent.post('/v1/campaigns').send({ name: 'XX', title: 'T', body: 'B', url: 'javascript:alert(1)' }).expect(400);
    await agent.post('/v1/campaigns').send({ name: 'XX', title: 'T', body: 'B', url: '//evil.com' }).expect(400);
    await agent.post('/v1/campaigns').send({ name: 'XX', title: 'T', body: 'B', url: 'https://exemplo.com' }).expect(201);
  });

  test('duplicar e excluir rascunho; histórico lista campanhas com métricas', async () => {
    const t = setup();
    seedDemo(t.db, { contacts: 40, now: new Date('2026-12-18T12:00:00Z') });
    const agent = await t.login();
    const list = (await agent.get('/v1/campaigns').expect(200)).body;
    const sent = list.filter((c) => c.status === 'sent');
    assert.ok(sent.length >= 5);
    const withDeliveries = sent.filter((c) => c.total > 0);
    assert.ok(withDeliveries.length >= 5);
    const agg = withDeliveries.reduce((a, c) => ({ sent: a.sent + c.sent, total: a.total + c.total }), { sent: 0, total: 0 });
    assert.ok(agg.sent / agg.total > 0.85, 'taxa de entrega agregada plausível');
    const copy = (await agent.post(`/v1/campaigns/${sent[0].id}/duplicate`).expect(201)).body;
    assert.equal(copy.status, 'draft');
    await agent.delete(`/v1/campaigns/${copy.id}`).expect(204);
    await agent.delete(`/v1/campaigns/${sent[0].id}`).expect(409);
  });
});

describe('automações por evento', () => {
  async function scenario() {
    const t = setup();
    seedDemo(t.db, { contacts: 15, now: new Date('2026-12-18T12:00:00Z') });
    await subscribeReal(t, 5, { name: 'Carla Real' });
    const contact = t.db.prepare('SELECT * FROM contacts WHERE is_simulated = 0').get();
    t.sent.length = 0;
    return { t, contact, agent: await t.login() };
  }

  test('carrinho abandonado agenda com atraso e envia quando vence, com template do payload', async () => {
    const { t, contact } = await scenario();
    const res = await t.request.post('/v1/events').set('X-Api-Key', 'evk_test_key')
      .send({ type: 'cart_abandoned', externalId: contact.external_id, payload: { items: 2, total: '199,90' } }).expect(202);
    assert.equal(res.body.scheduled.length, 1);
    await t.scheduler.tick();
    assert.equal(t.sent.length, 0, 'ainda dentro do atraso');
    t.advance(31);
    await t.scheduler.tick();
    assert.equal(t.sent.length, 1);
    assert.match(t.sent[0].payload.body, /Carla, seus 2 itens \(R\$ 199,90\)/);
  });

  test('compra cancela o carrinho abandonado pendente; cooldown evita spam', async () => {
    const { t, contact, agent } = await scenario();
    const ev = (type, payload = {}) => agent.post('/v1/events').send({ type, contactId: contact.id, payload }).expect(202);
    await ev('cart_abandoned', { items: 1, total: '50,00' });
    const purchase = (await ev('purchase', { total: '50,00' })).body;
    assert.equal(purchase.canceled, 1);
    const again = (await ev('cart_abandoned', { items: 1, total: '50,00' })).body;
    assert.equal(again.scheduled.length, 1, 'cancelada não conta para cooldown');
    const third = (await ev('cart_abandoned', { items: 1, total: '50,00' })).body;
    assert.equal(third.skipped.length, 1, 'segunda execução em 24h é bloqueada pelo cooldown');
    t.advance(31);
    await t.scheduler.tick();
    assert.equal(t.sent.length, 1);
  });

  test('eventos exigem sessão ou API key válida; automação desativada não dispara', async () => {
    const { t, contact, agent } = await scenario();
    await t.request.post('/v1/events').send({ type: 'signup', contactId: contact.id }).expect(401);
    await t.request.post('/v1/events').set('X-Api-Key', 'chave-errada').send({ type: 'signup', contactId: contact.id }).expect(401);
    const autos = (await agent.get('/v1/automations')).body;
    const priceDrop = autos.find((a) => a.event_type === 'price_drop');
    await agent.patch(`/v1/automations/${priceDrop.id}`).send({ enabled: false }).expect(200);
    const r = (await agent.post('/v1/events').send({ type: 'price_drop', contactId: contact.id, payload: { product: 'X', price: '9' } })).body;
    assert.equal(r.executed.length + r.scheduled.length, 0);
  });

  test('CRUD de automação valida tipo de evento', async () => {
    const { agent } = await scenario();
    const base = { name: 'Aniversário', eventType: 'birthday', title: 'Parabéns!', body: 'Presente para você', delayMinutes: 0, cooldownHours: 0 };
    const a = (await agent.post('/v1/automations').send(base).expect(201)).body;
    await agent.post('/v1/automations').send({ ...base, eventType: 'Tipo Inválido' }).expect(400);
    await agent.put(`/v1/automations/${a.id}`).send({ ...base, delayMinutes: 60 }).expect(200);
    await agent.delete(`/v1/automations/${a.id}`).expect(204);
  });
});

describe('métricas', () => {
  test('dashboard distingue dados reais e simulados', async () => {
    const t = setup();
    seedDemo(t.db, { contacts: 80, now: new Date('2026-12-18T12:00:00Z') });
    await subscribeReal(t, 1);
    const agent = await t.login();
    const all = (await agent.get('/v1/stats/overview').expect(200)).body;
    const real = (await agent.get('/v1/stats/overview?source=real')).body;
    const sim = (await agent.get('/v1/stats/overview?source=simulated')).body;
    assert.equal(all.totals.total, real.totals.total + sim.totals.total);
    assert.equal(real.totals.simulated, 0);
    assert.equal(sim.totals.real, 0);
    assert.equal(real.subscriptions.activeReal, 1);
    assert.equal(all.series.length, 30);
    assert.ok(all.totals.clickRate > 0 && all.totals.clickRate < 0.5);
  });

  test('reset da demo recria dados sintéticos e preserva inscrições reais', async () => {
    const t = setup();
    await subscribeReal(t, 2);
    const agent = await t.login();
    const counts = (await agent.post('/v1/demo/reset').expect(200)).body;
    assert.ok(counts.contacts > 100);
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM subscriptions WHERE is_simulated = 0').get().n, 1);
  });
});
