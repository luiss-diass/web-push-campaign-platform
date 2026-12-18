import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderTemplate } from '../src/lib/template.js';
import { isAllowedPushEndpoint, simulateOutcome } from '../src/services/push.js';
import { safeEqual } from '../src/lib/auth.js';
import { withRates } from '../src/services/metrics.js';

test('renderTemplate substitui variáveis de contato e payload', () => {
  const out = renderTemplate('{{first_name}}, seus {{payload.items}} itens em {{city}}!', {
    contact: { name: 'Ana Ribeiro', city: 'Recife' },
    payload: { items: 3 },
  });
  assert.equal(out, 'Ana, seus 3 itens em Recife!');
});

test('renderTemplate remove placeholders ausentes sem deixar espaços sobrando', () => {
  assert.equal(renderTemplate('Olá {{first_name}}, tudo bem?', { contact: {} }), 'Olá, tudo bem?');
});

test('isAllowedPushEndpoint aceita serviços de push conhecidos e bloqueia SSRF', () => {
  assert.ok(isAllowedPushEndpoint('https://fcm.googleapis.com/fcm/send/abc'));
  assert.ok(isAllowedPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/abc'));
  assert.ok(isAllowedPushEndpoint('https://web.push.apple.com/abc'));
  assert.ok(!isAllowedPushEndpoint('http://fcm.googleapis.com/fcm/send/abc'), 'exige https');
  assert.ok(!isAllowedPushEndpoint('https://169.254.169.254/latest/meta-data'));
  assert.ok(!isAllowedPushEndpoint('https://evil.com/fcm.googleapis.com'));
  assert.ok(!isAllowedPushEndpoint('https://fcm.googleapis.com.evil.com/x'));
  assert.ok(!isAllowedPushEndpoint('not a url'));
});

test('simulateOutcome é determinístico e produz distribuição plausível', () => {
  assert.deepEqual(simulateOutcome('token-fixo'), simulateOutcome('token-fixo'));
  const outcomes = Array.from({ length: 2000 }, (_, i) => simulateOutcome(`t${i}`));
  const sent = outcomes.filter((o) => o.status === 'sent').length / outcomes.length;
  const clicked = outcomes.filter((o) => o.clickedAfterSec != null).length / outcomes.length;
  assert.ok(sent > 0.9 && sent < 0.98, `taxa de entrega simulada ${sent}`);
  assert.ok(clicked > 0.05 && clicked < 0.25, `CTR simulado ${clicked}`);
});

test('safeEqual compara em tempo constante inclusive com tamanhos diferentes', () => {
  assert.ok(safeEqual('abc', 'abc'));
  assert.ok(!safeEqual('abc', 'abcd'));
});

test('withRates calcula taxas e evita divisão por zero', () => {
  const r = withRates({ sent: 90, failed: 5, expired: 5, shown: 81, clicked: 9 });
  assert.equal(r.deliveryRate, 0.9);
  assert.equal(r.clickRate, 0.1);
  assert.equal(withRates({ sent: 0, failed: 0, expired: 0, shown: 0, clicked: 0 }).clickRate, null);
});
