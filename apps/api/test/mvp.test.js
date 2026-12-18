import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { seedDemo } from '../src/db/seed.js';
import { setup, subscribeReal } from './helpers.js';

const NOW = new Date('2026-12-18T12:00:00Z');

describe('gestão de contatos', () => {
  test('rotas novas exigem sessão do painel', async () => {
    const t = setup();
    await t.request.post('/v1/contacts').send({ name: 'Sem sessão' }).expect(401);
    await t.request.put('/v1/contacts/1').send({ name: 'Sem sessão' }).expect(401);
    await t.request.delete('/v1/contacts/1').expect(401);
    await t.request.post('/v1/subscriptions/1/revoke').expect(401);
    await t.request.post('/v1/tags').send({ label: 'Sem sessão' }).expect(401);
  });

  test('cria contato fictício com tags e dispositivo simulado; entra na audiência do segmento', async () => {
    const t = setup();
    seedDemo(t.db, { contacts: 10, now: NOW });
    const agent = await t.login();
    const tag = (await agent.post('/v1/tags').send({ label: 'Teste MVP' }).expect(201)).body;
    const before = (await agent.post('/v1/segments/preview').send({ tagsAny: [tag.id] }).expect(200)).body;
    assert.equal(before.contacts, 0);

    const c = (await agent.post('/v1/contacts').send({ name: 'Ana Teste', email: 'ana@example.com', city: 'Recife', plan: 'plus', tagIds: [tag.id] }).expect(201)).body;
    assert.equal(c.is_simulated, 1);
    assert.match(c.external_id, /^sim-m/);
    const after = (await agent.post('/v1/segments/preview').send({ tagsAny: [tag.id] }).expect(200)).body;
    assert.equal(after.contacts, 1);
    assert.equal(after.subscriptions, 1);

    // dispositivo simulado nunca passa pelo transporte real
    const camp = (await agent.post('/v1/campaigns').send({ name: 'Só Ana', title: 'Oi', body: 'Teste', segmentId: (await agent.post('/v1/segments').send({ name: 'Tag MVP', rules: { tagsAny: [tag.id] } }).expect(201)).body.id }).expect(201)).body;
    const sent = (await agent.post(`/v1/campaigns/${camp.id}/send`).expect(200)).body.summary;
    assert.equal(sent.simulated, 1);
    assert.equal(t.sent.length, 0);
  });

  test('edita, filtra por plano e busca; exclusão remove inscrições e histórico', async () => {
    const t = setup();
    seedDemo(t.db, { contacts: 30, now: NOW });
    const agent = await t.login();
    const c = (await agent.post('/v1/contacts').send({ name: 'Bruno Plano', plan: 'free', simulatedDevice: true }).expect(201)).body;
    await agent.put(`/v1/contacts/${c.id}`).send({ name: 'Bruno Premium', email: '', city: 'Natal', plan: 'premium' }).expect(200);
    const found = (await agent.get('/v1/contacts?search=Bruno%20Premium&plan=premium').expect(200)).body;
    assert.equal(found.total, 1);
    assert.equal(found.items[0].city, 'Natal');
    assert.equal(found.items[0].email, null);
    const premium = (await agent.get('/v1/contacts?plan=premium&pageSize=100').expect(200)).body;
    assert.ok(premium.items.every((x) => x.plan === 'premium'));

    await agent.delete(`/v1/contacts/${c.id}`).expect(204);
    await agent.get(`/v1/contacts/${c.id}`).expect(404);
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM subscriptions WHERE contact_id = ?').get(c.id).n, 0);
    await agent.delete(`/v1/contacts/${c.id}`).expect(404);
  });

  test('validação de contato: nome obrigatório, e-mail válido e plano conhecido', async () => {
    const t = setup();
    const agent = await t.login();
    const bad = await agent.post('/v1/contacts').send({ name: 'A', email: 'nao-e-email', plan: 'gold' }).expect(400);
    const paths = bad.body.details.map((d) => d.path).sort();
    assert.deepEqual(paths, ['email', 'name', 'plan']);
  });
});

describe('tags internas × interesses públicos', () => {
  test('tag criada no painel é interna: não aparece nem pode ser escolhida na página pública', async () => {
    const t = setup();
    seedDemo(t.db, { contacts: 5, now: NOW });
    const agent = await t.login();
    await agent.post('/v1/tags').send({ label: 'Beta interno' }).expect(201);
    const cfg = (await t.request.get('/v1/public/config').expect(200)).body;
    const names = cfg.interests.map((i) => i.name);
    assert.ok(names.includes('moda'));
    assert.ok(!names.includes('beta-interno') && !names.includes('vip'));
    const { externalId } = (await subscribeReal(t, 9, { interests: ['beta-interno', 'vip', 'moda'] }).expect(201)).body;
    const tags = t.db.prepare(`SELECT t.name FROM contact_tags ct JOIN tags t ON t.id = ct.tag_id
      JOIN contacts c ON c.id = ct.contact_id WHERE c.external_id = ?`).all(externalId).map((r) => r.name);
    assert.deepEqual(tags, ['moda']);
  });
});

describe('dispositivos reais', () => {
  test('painel revoga inscrição real; teste passa a ser recusado; simuladas não podem ser revogadas por esta rota', async () => {
    const t = setup();
    seedDemo(t.db, { contacts: 5, now: NOW });
    const agent = await t.login();
    const { subscriptionId } = (await subscribeReal(t, 7).expect(201)).body;
    await agent.post(`/v1/subscriptions/${subscriptionId}/test`).expect(200);
    await agent.post(`/v1/subscriptions/${subscriptionId}/revoke`).expect(200);
    const list = (await agent.get('/v1/subscriptions').expect(200)).body;
    assert.equal(list.find((s) => s.id === subscriptionId).status, 'unsubscribed');
    await agent.post(`/v1/subscriptions/${subscriptionId}/test`).expect(400);
    const simId = t.db.prepare('SELECT id FROM subscriptions WHERE is_simulated = 1 LIMIT 1').get().id;
    await agent.post(`/v1/subscriptions/${simId}/revoke`).expect(404);
  });
});

describe('API de eventos', () => {
  test('X-Api-Key + externalId aciona automação; erros de validação, chave e contato', async () => {
    const t = setup();
    seedDemo(t.db, { contacts: 10, now: NOW });
    const ok = await t.request.post('/v1/events').set('X-Api-Key', 'evk_test_key')
      .send({ type: 'cart_abandoned', externalId: 'sim-00001', payload: { items: 2 } }).expect(202);
    assert.ok(ok.body.eventId ?? ok.body.event?.id);
    assert.equal(ok.body.scheduled.length + ok.body.executed.length + ok.body.skipped.length >= 1, true);
    await t.request.post('/v1/events').set('X-Api-Key', 'errada').send({ type: 'purchase', externalId: 'sim-00001' }).expect(401);
    await t.request.post('/v1/events').set('X-Api-Key', 'evk_test_key').send({ type: 'Tipo Inválido', externalId: 'sim-00001' }).expect(400);
    await t.request.post('/v1/events').set('X-Api-Key', 'evk_test_key').send({ type: 'purchase' }).expect(400);
    await t.request.post('/v1/events').set('X-Api-Key', 'evk_test_key').send({ type: 'purchase', externalId: 'nao-existe' }).expect(404);
  });
});

describe('métricas: aceite × exibição × interação', () => {
  test('interações simuladas com horário futuro só contam depois que acontecem', async () => {
    const t = setup();
    seedDemo(t.db, { contacts: 120, now: NOW });
    const agent = await t.login();
    const camp = (await agent.post('/v1/campaigns').send({ name: 'Ao vivo', title: 'Oferta', body: 'Agora' }).expect(201)).body;
    await agent.post(`/v1/campaigns/${camp.id}/send`).expect(200);
    const atSend = (await agent.get(`/v1/campaigns/${camp.id}`).expect(200)).body.stats;
    assert.ok(atSend.sent > 0, 'aceitas pelo serviço');
    assert.equal(atSend.clicked, 0, 'nenhum clique no instante do envio');
    t.advance(3 * 60);
    const later = (await agent.get(`/v1/campaigns/${camp.id}`).expect(200)).body.stats;
    assert.ok(later.shown > 0 && later.shown <= later.sent);
    assert.ok(later.clicked > 0 && later.clicked <= later.shown);
    const rows = (await agent.get(`/v1/campaigns/${camp.id}/deliveries?limit=200`).expect(200)).body;
    assert.equal(rows.filter((d) => d.clicked_at).length, later.clicked);
  });

  test('visão geral é consistente: origens somam o total, funil é monotônico e o filtro de origem particiona', async () => {
    const t = setup();
    seedDemo(t.db, { contacts: 150, now: NOW });
    await subscribeReal(t, 3).expect(201);
    const agent = await t.login();
    const get = async (source) => (await agent.get(`/v1/stats/overview?days=30&source=${source}`).expect(200)).body;
    const [all, real, sim] = await Promise.all([get('all'), get('real'), get('simulated')]);
    const sum = (k) => all.bySource.reduce((a, r) => a + r[k], 0);
    for (const k of ['total', 'sent', 'shown', 'clicked']) {
      assert.equal(sum(k), all.totals[k], `bySource soma ${k}`);
      assert.equal(real.totals[k] + sim.totals[k], all.totals[k], `real+simulado = todos (${k})`);
    }
    assert.ok(all.totals.total >= all.totals.sent && all.totals.sent >= all.totals.shown && all.totals.shown >= all.totals.clicked);
    assert.equal(all.series.reduce((a, d) => a + d.sent, 0), all.totals.sent);
    assert.equal(all.series.reduce((a, d) => a + d.clicked, 0), all.totals.clicked);
    assert.equal(all.subscriptions.activeReal, 1);
  });
});
