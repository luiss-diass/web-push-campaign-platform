import { transaction } from './index.js';
import { createRng, randomToken } from '../lib/random.js';
import { addDays, addMinutes, iso } from '../lib/time.js';
import { SIMULATED_ENDPOINT_PREFIX } from '../services/push.js';
import { audienceSubscriptions, rulesSchema } from '../services/segments.js';

// Dados 100% sintéticos: nomes combinados aleatoriamente, e-mails em example.com (domínio reservado).
const FIRST = ['Ana', 'Bruno', 'Carla', 'Diego', 'Elisa', 'Felipe', 'Gabriela', 'Heitor', 'Isabela', 'João', 'Karina', 'Lucas', 'Marina', 'Nicolas', 'Olívia', 'Paulo', 'Rafaela', 'Samuel', 'Tatiane', 'Vinícius', 'Yasmin', 'Caio', 'Letícia', 'Murilo', 'Bianca', 'Otávio', 'Lívia', 'Renato', 'Sofia', 'Thiago'];
const LAST = ['Almeida', 'Barbosa', 'Cardoso', 'Duarte', 'Esteves', 'Farias', 'Gomes', 'Henriques', 'Lacerda', 'Moraes', 'Nogueira', 'Oliveira', 'Pereira', 'Queiroz', 'Ribeiro', 'Siqueira', 'Teixeira', 'Vasconcelos', 'Xavier', 'Zanetti'];
const CITIES = ['São Paulo', 'Rio de Janeiro', 'Belo Horizonte', 'Curitiba', 'Porto Alegre', 'Recife', 'Salvador', 'Fortaleza', 'Brasília', 'Florianópolis'];
const CITY_WEIGHTS = [26, 16, 10, 9, 8, 7, 7, 6, 6, 5];
const TAGS = [
  ['eletronicos', 'Eletrônicos', 'sky'], ['moda', 'Moda', 'pink'], ['casa', 'Casa & decoração', 'amber'],
  ['esportes', 'Esportes', 'emerald'], ['beleza', 'Beleza', 'fuchsia'], ['ofertas', 'Caçador de ofertas', 'orange'],
  ['vip', 'VIP', 'violet'], ['novos-clientes', 'Novos clientes', 'teal'],
];
const UAS = ['Chrome 143 · macOS', 'Chrome 143 · Android', 'Firefox 146 · Windows', 'Edge 143 · Windows', 'Safari 26 · iOS', 'Safari 26 · macOS'];

function weighted(rng, items, weights) {
  const total = weights.reduce((a, b) => a + b, 0);
  let x = rng.next() * total;
  for (let i = 0; i < items.length; i++) if ((x -= weights[i]) < 0) return items[i];
  return items.at(-1);
}

const fakeKey = (rng, len) => Array.from({ length: len }, () => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[rng.int(0, 63)]).join('');

/** Apaga dados sintéticos/configuração de demo e recria um cenário coerente dos últimos 30 dias. Inscrições reais são mantidas. */
export function seedDemo(db, { now = new Date(), seed = 20261218, contacts: contactCount = 420 } = {}) {
  const rng = createRng(seed);
  const counts = { contacts: 0, subscriptions: 0, campaigns: 0, automations: 0, events: 0, deliveries: 0 };

  transaction(db, () => {
    db.exec(`DELETE FROM deliveries; DELETE FROM automation_runs; DELETE FROM events; DELETE FROM campaigns;
      DELETE FROM automations; DELETE FROM segments; DELETE FROM contacts WHERE is_simulated = 1;`);

    const tagIns = db.prepare(`INSERT INTO tags (name, label, color, is_public) VALUES (?, ?, ?, ?)
      ON CONFLICT(name) DO UPDATE SET label = excluded.label, color = excluded.color, is_public = excluded.is_public`);
    // vip e novos-clientes são tags internas (atribuídas pelo negócio, não escolhidas pelo visitante).
    for (const t of TAGS) tagIns.run(...t, ['vip', 'novos-clientes'].includes(t[0]) ? 0 : 1);
    // Tags criadas no painel e não usadas por contatos reais somem no reset.
    db.prepare(`DELETE FROM tags WHERE name NOT IN (${TAGS.map(() => '?').join(',')})
      AND id NOT IN (SELECT tag_id FROM contact_tags)`).run(...TAGS.map((t) => t[0]));
    const tagId = Object.fromEntries(db.prepare('SELECT id, name FROM tags').all().map((t) => [t.name, t.id]));

    // ---- Contatos e inscrições ----
    const cIns = db.prepare(`INSERT INTO contacts (external_id, name, email, city, plan, is_simulated, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)`);
    const ctIns = db.prepare('INSERT OR IGNORE INTO contact_tags (contact_id, tag_id) VALUES (?, ?)');
    const sIns = db.prepare(`INSERT INTO subscriptions (contact_id, endpoint, p256dh, auth, user_agent, status, is_simulated, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'active', 1, ?, ?)`);
    const contacts = [];
    for (let i = 1; i <= contactCount; i++) {
      const first = rng.pick(FIRST);
      const last = rng.pick(LAST);
      const createdAt = addMinutes(now, -rng.int(60, 120 * 1440));
      const plan = weighted(rng, ['free', 'plus', 'premium'], [62, 26, 12]);
      const email = `${first}.${last}${i}`.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase() + '@example.com';
      const r = cIns.run(`sim-${String(i).padStart(5, '0')}`, `${first} ${last}`, email, weighted(rng, CITIES, CITY_WEIGHTS), plan, iso(createdAt));
      const id = Number(r.lastInsertRowid);
      contacts.push({ id, createdAt, name: `${first} ${last}`, plan });
      const interests = rng.sample(['eletronicos', 'moda', 'casa', 'esportes', 'beleza', 'ofertas'], rng.int(1, 3));
      for (const t of interests) ctIns.run(id, tagId[t]);
      if (plan === 'premium' || rng.chance(0.04)) ctIns.run(id, tagId.vip);
      if (createdAt > addDays(now, -21)) ctIns.run(id, tagId['novos-clientes']);
      const devices = rng.chance(0.08) ? 0 : rng.chance(0.18) ? 2 : 1;
      for (let d = 0; d < devices; d++) {
        const at = iso(addMinutes(createdAt, rng.int(0, 600)));
        sIns.run(id, `${SIMULATED_ENDPOINT_PREFIX}${randomToken(12)}`, fakeKey(rng, 87), fakeKey(rng, 22), rng.pick(UAS), at, at);
        counts.subscriptions++;
      }
    }
    counts.contacts = contacts.length;

    // ---- Segmentos ----
    const segIns = db.prepare('INSERT INTO segments (name, description, rules, created_at) VALUES (?, ?, ?, ?)');
    const segDefs = [
      ['Clientes VIP', 'Plano premium ou marcados como VIP', { tagsAny: [tagId.vip] }],
      ['Interesse em eletrônicos', 'Contatos que escolheram Eletrônicos', { tagsAny: [tagId.eletronicos] }],
      ['Moda & beleza', 'Interesse em moda ou beleza', { tagsAny: [tagId.moda, tagId.beleza] }],
      ['Premium no Sudeste', 'Plano premium em SP, RJ ou BH', { plans: ['premium'], cities: ['São Paulo', 'Rio de Janeiro', 'Belo Horizonte'] }],
      ['Novos clientes', 'Cadastrados nos últimos 21 dias', { tagsAny: [tagId['novos-clientes']] }],
      ['Caçadores de ofertas', 'Marcados com interesse em ofertas', { tagsAny: [tagId.ofertas] }],
      ['Dispositivos reais', 'Somente navegadores inscritos de verdade (teste ponta a ponta)', { source: 'real' }],
    ];
    const seg = {};
    for (const [name, desc, rules] of segDefs) {
      const parsed = rulesSchema.parse(rules);
      seg[name] = { id: Number(segIns.run(name, desc, JSON.stringify(parsed), iso(addDays(now, -35))).lastInsertRowid), rules: parsed };
    }

    // ---- Entregas sintéticas ----
    const dIns = db.prepare(`INSERT INTO deliveries (campaign_id, automation_run_id, subscription_id, token, status, error, is_simulated, created_at, sent_at, shown_at, clicked_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`);
    const expired = new Set();
    const expireSub = db.prepare(`UPDATE subscriptions SET status = 'expired', updated_at = ? WHERE id = ?`);
    function synthDelivery({ campaignId = null, runId = null, subId, at, ctr }) {
      const r = rng.next();
      let status = 'sent';
      let error = null;
      if (r < 0.025) [status, error] = ['expired', 'HTTP 410 (simulado)'];
      else if (r < 0.05) [status, error] = ['failed', 'HTTP 503 (simulado)'];
      const shown = status === 'sent' && rng.chance(0.9) ? addMinutes(at, rng.int(0, 3)) : null;
      const clicked = shown && rng.chance(ctr) ? addMinutes(at, rng.int(1, 180)) : null;
      dIns.run(campaignId, runId, subId, randomToken(), status, error, iso(at), status === 'sent' ? iso(at) : null, shown && iso(shown), clicked && iso(clicked));
      if (status === 'expired') {
        expired.add(subId);
        expireSub.run(iso(at), subId);
      }
      counts.deliveries++;
    }

    // ---- Campanhas históricas, agendada e rascunhos ----
    const campIns = db.prepare(`INSERT INTO campaigns (name, title, body, url, segment_id, status, scheduled_at, sent_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const history = [
      [28, 'Black Week — abertura', '🔥 Black Week começou', '{{first_name}}, até 60% off em toda a loja por 7 dias.', '/ofertas/black-week', null, 0.17],
      [25, 'Lançamento fones sem fio', 'Novos fones chegaram', 'Cancelamento de ruído e 40h de bateria. Confira!', '/eletronicos/fones', 'Interesse em eletrônicos', 0.21],
      [21, 'Coleção verão', 'Coleção Verão 2027', 'Peças leves e cores novas, {{first_name}}. Frete grátis hoje.', '/moda/verao', 'Moda & beleza', 0.14],
      [18, 'Acesso antecipado VIP', 'Acesso antecipado liberado ✨', 'Você tem 24h de prioridade na nova coleção.', '/vip', 'Clientes VIP', 0.27],
      [14, 'Boas-vindas semanal', 'Seu cupom de primeira compra', 'Use BEMVINDO10 e ganhe 10% na primeira compra.', '/cupom', 'Novos clientes', 0.19],
      [11, 'Relâmpago casa', 'Oferta relâmpago: casa', 'Itens de decoração com 35% off até meia-noite.', '/casa/relampago', 'Caçadores de ofertas', 0.12],
      [7, 'Frete grátis Sudeste', 'Frete grátis para você', '{{first_name}}, frete grátis em pedidos acima de R$ 99.', '/frete', 'Premium no Sudeste', 0.23],
      [4, 'Esportes — corrida', 'Prepare-se para a corrida', 'Tênis e acessórios com até 30% off.', '/esportes/corrida', null, 0.09],
      [1, 'Reposição de estoque', 'Voltou ao estoque', 'Os mais pedidos da semana estão de volta.', '/novidades', null, 0.13],
    ];
    for (const [daysAgo, name, title, body, url, segName, ctr] of history) {
      const sentAt = addMinutes(addDays(now, -daysAgo), -rng.int(0, 600));
      const s = segName ? seg[segName] : null;
      const id = Number(campIns.run(name, title, body, url, s?.id ?? null, 'sent', null, iso(sentAt), iso(addDays(sentAt, -1)), iso(sentAt)).lastInsertRowid);
      const targets = audienceSubscriptions(db, s?.rules ?? rulesSchema.parse({ source: 'simulated' }))
        .filter((t) => t.is_simulated && !expired.has(t.id));
      const created = db.prepare('SELECT id, created_at FROM subscriptions WHERE is_simulated = 1').all();
      const createdAt = new Map(created.map((c) => [c.id, c.created_at]));
      for (const t of targets) {
        if (createdAt.get(t.id) > iso(sentAt)) continue;
        synthDelivery({ campaignId: id, subId: t.id, at: addMinutes(sentAt, rng.int(0, 2)), ctr });
      }
      counts.campaigns++;
    }
    campIns.run('Natal — contagem regressiva', '🎄 Faltam 5 dias para o Natal', '{{first_name}}, garanta os presentes com entrega expressa.', '/natal', null, 'scheduled', iso(addDays(now, 2)), null, iso(addDays(now, -1)), iso(addDays(now, -1)));
    campIns.run('Pesquisa de satisfação', 'Como foi sua experiência?', 'Responda em 1 minuto e ganhe 5% no próximo pedido.', '/pesquisa', seg['Clientes VIP'].id, 'draft', null, null, iso(now), iso(now));
    campIns.run('Teste no meu navegador', 'Olá do painel 👋', 'Esta campanha vai apenas para dispositivos reais inscritos.', '/subscribe', seg['Dispositivos reais'].id, 'draft', null, null, iso(now), iso(now));
    counts.campaigns += 3;

    // ---- Automações ----
    const aIns = db.prepare(`INSERT INTO automations (name, event_type, title, body, url, delay_minutes, cancel_on_event, cooldown_hours, enabled, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const autoDefs = [
      ['Boas-vindas', 'signup', 'Bem-vindo(a) à Lumen Store!', 'Oi {{first_name}}, ative seu cupom de 10% na primeira compra.', '/cupom', 0, null, 0, 0.24],
      ['Carrinho abandonado', 'cart_abandoned', 'Esqueceu algo no carrinho?', '{{first_name}}, seus {{payload.items}} itens (R$ {{payload.total}}) ainda estão reservados.', '/carrinho', 30, 'purchase', 24, 0.31],
      ['Pós-compra: avaliação', 'purchase', 'Seu pedido chegou bem?', 'Avalie sua compra de R$ {{payload.total}} e ajude outros clientes.', '/pedidos', 2880, null, 0, 0.11],
      ['Queda de preço', 'price_drop', 'Baixou de preço! 📉', '{{payload.product}} agora por R$ {{payload.price}}.', '/favoritos', 0, null, 12, 0.36],
      ['Reengajamento 7 dias', 'inactive_7d', 'Sentimos sua falta', 'Separamos novidades para você, {{first_name}}.', '/novidades', 0, null, 168, 0.07],
    ];
    const autos = autoDefs.map(([name, type, title, body, url, delay, cancelOn, cooldown, ctr]) => ({
      id: Number(aIns.run(name, type, title, body, url, delay, cancelOn, cooldown, 1, iso(addDays(now, -40))).lastInsertRowid),
      type, title, body, delay, ctr,
    }));
    counts.automations = autos.length;
    const auto = Object.fromEntries(autos.map((a) => [a.type, a]));

    // ---- Eventos e execuções históricas (com causalidade: compra cancela carrinho abandonado) ----
    const eIns = db.prepare(`INSERT INTO events (type, contact_id, payload, source, is_simulated, created_at) VALUES (?, ?, ?, 'seed', 1, ?)`);
    const rIns = db.prepare(`INSERT INTO automation_runs (automation_id, event_id, contact_id, status, reason, run_at, executed_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
    const subsOf = db.prepare(`SELECT id FROM subscriptions WHERE contact_id = ? AND is_simulated = 1`);
    const PRODUCTS = ['Fone Pulse X', 'Tênis Aero Run', 'Luminária Halo', 'Mochila Urban 25L', 'Smartwatch Fit 3', 'Kit Skincare Dia'];

    function event(type, contact, at, payload = {}) {
      counts.events++;
      return Number(eIns.run(type, contact.id, JSON.stringify(payload), iso(at)).lastInsertRowid);
    }
    function run(a, eventId, contact, at, status = 'sent', reason = null) {
      const runAt = addMinutes(at, a.delay);
      const done = status === 'pending' ? null : iso(status === 'canceled' ? addMinutes(at, rng.int(3, Math.max(4, a.delay - 1))) : runAt);
      const runId = Number(rIns.run(a.id, eventId, contact.id, status, reason, iso(runAt), done, iso(at)).lastInsertRowid);
      if (status === 'sent') {
        const subs = subsOf.all(contact.id).filter((s) => !expired.has(s.id));
        if (!subs.length) db.prepare(`UPDATE automation_runs SET status = 'skipped', reason = 'contato sem inscrição ativa' WHERE id = ?`).run(runId);
        for (const s of subs) synthDelivery({ runId, subId: s.id, at: runAt, ctr: a.ctr });
      }
      return runId;
    }

    for (const c of contacts) {
      if (c.createdAt > addDays(now, -30)) run(auto.signup, event('signup', c, c.createdAt), c, c.createdAt);
      const carts = rng.chance(0.35) ? rng.int(1, 2) : 0;
      for (let k = 0; k < carts; k++) {
        const at = addMinutes(now, -rng.int(120, 29 * 1440));
        const total = (rng.int(80, 1200) + 0.9).toFixed(2).replace('.', ',');
        const evId = event('cart_abandoned', c, at, { items: rng.int(1, 5), total });
        if (rng.chance(0.38)) {
          const buyAt = addMinutes(at, rng.int(3, 28));
          const buyEv = event('purchase', c, buyAt, { total });
          run(auto.cart_abandoned, evId, c, at, 'canceled', 'cancelado pelo evento purchase');
          if (buyAt < addDays(now, -2)) run(auto.purchase, buyEv, c, buyAt);
          else run(auto.purchase, buyEv, c, buyAt, 'pending');
        } else run(auto.cart_abandoned, evId, c, at);
      }
      if (rng.chance(0.18)) {
        const at = addMinutes(now, -rng.int(60, 29 * 1440));
        run(auto.price_drop, event('price_drop', c, at, { product: rng.pick(PRODUCTS), price: `${rng.int(49, 899)},90` }), c, at);
      }
      if (rng.chance(0.12)) {
        const at = addMinutes(now, -rng.int(60, 29 * 1440));
        run(auto.inactive_7d, event('inactive_7d', c, at), c, at);
      }
    }
    // Alguns carrinhos abandonados recentes ficam pendentes: o agendador os executa ao vivo durante a demo.
    for (const c of rng.sample(contacts, 6)) {
      const at = addMinutes(now, -rng.int(20, 28));
      run(auto.cart_abandoned, event('cart_abandoned', c, at, { items: rng.int(1, 4), total: `${rng.int(90, 700)},00` }), c, at, 'pending');
    }
  });

  return counts;
}
