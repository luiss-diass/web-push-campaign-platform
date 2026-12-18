/* Service worker: exibe notificações recebidas e reporta exibição/clique (métricas reais). */
const track = (token, action) =>
  token
    ? fetch('/v1/public/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, action }) }).catch(() => {})
    : Promise.resolve();

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'Nova notificação', body: event.data?.text() };
  }
  const title = data.title || 'Lumen Store';
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(title, {
        body: data.body || '',
        icon: data.icon || '/icon-192.png',
        badge: data.badge || '/badge-72.png',
        data: { url: data.url || '/', token: data.token },
      }),
      track(data.token, 'shown'),
    ]),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const { url = '/', token } = event.notification.data || {};
  const target = new URL(url, self.location.origin);
  // Rotas fictícias da loja não existem nesta demo: cliques internos abrem a página de inscrição.
  const href = target.origin === self.location.origin && !['/', '/subscribe'].includes(target.pathname)
    ? `/subscribe?from=${encodeURIComponent(target.pathname)}`
    : target.href;
  event.waitUntil(Promise.all([track(token, 'click'), self.clients.openWindow(href)]));
});
