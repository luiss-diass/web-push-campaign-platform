import { Bell, BellOff, BellRing, CircleCheck, LoaderCircle, ShieldCheck, TriangleAlert } from 'lucide-react';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';

const EXTERNAL_ID_KEY = 'lumen.externalId';

function urlBase64ToUint8Array(base64) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

async function post(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = res.status === 204 ? null : await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Erro ${res.status}`);
  return data;
}

function SubscribePage() {
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const [config, setConfig] = useState(null);
  const [state, setState] = useState(supported ? 'loading' : 'unsupported'); // loading | idle | subscribed | denied | unsupported
  const [name, setName] = useState('');
  const [interests, setInterests] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const from = new URLSearchParams(window.location.search).get('from');

  useEffect(() => {
    const cfg = fetch('/v1/public/config').then((r) => r.json());
    cfg.then(setConfig).catch(() => setError('API indisponível'));
    if (!supported) return;
    navigator.serviceWorker.register('/sw.js').then(async (reg) => {
      let sub = await reg.pushManager.getSubscription();
      const c = await cfg.catch(() => null);
      if (sub && c?.publicDemo) {
        // Demonstração pública: o ambiente do visitante é temporário. Reaproveita a inscrição do navegador
        // no ambiente atual ou descarta-a se foi criada com outra chave do servidor.
        const key = sub.options?.applicationServerKey;
        const same = key && btoa(String.fromCharCode(...new Uint8Array(key))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') === c.vapidPublicKey;
        if (same) await post('/v1/public/subscriptions', { subscription: sub.toJSON() }).catch(() => {});
        else {
          await sub.unsubscribe().catch(() => {});
          sub = null;
        }
      }
      setState(Notification.permission === 'denied' ? 'denied' : sub ? 'subscribed' : 'idle');
    });
  }, [supported]);

  async function subscribe() {
    setBusy(true);
    setError(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setState(permission === 'denied' ? 'denied' : 'idle');
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(config.vapidPublicKey) });
      const r = await post('/v1/public/subscriptions', {
        subscription: sub.toJSON(),
        name: name.trim() || undefined,
        interests,
        externalId: localStorage.getItem(EXTERNAL_ID_KEY) || undefined,
      });
      localStorage.setItem(EXTERNAL_ID_KEY, r.externalId);
      setState('subscribed');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function unsubscribe() {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await post('/v1/public/unsubscribe', { endpoint: sub.endpoint }).catch(() => {});
        await sub.unsubscribe();
      }
      setState('idle');
    } finally {
      setBusy(false);
    }
  }

  const toggle = (n) => setInterests((xs) => (xs.includes(n) ? xs.filter((x) => x !== n) : [...xs, n]));

  return (
    <div className="min-h-screen bg-gradient-to-b from-indigo-50 via-white to-white">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-6 py-5">
        <span className="flex items-center gap-2 text-lg font-semibold"><img src="/icon.svg" alt="" className="size-8" /> Lumen Store</span>
        <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-800">Loja fictícia · demonstração</span>
      </header>
      <main className="mx-auto grid max-w-5xl items-center gap-10 px-6 py-10 md:grid-cols-2 md:py-16">
        <div>
          {from && <p className="mb-4 rounded-lg bg-white px-3 py-2 text-sm text-slate-600 ring-1 ring-slate-200">Você clicou numa notificação que levaria a <code>{from}</code>. Nesta demo, a loja não existe — o clique já foi registrado nas métricas. ✅</p>}
          <h1 className="text-4xl font-semibold leading-tight tracking-tight text-slate-900 md:text-5xl">Ofertas que chegam até você.</h1>
          <p className="mt-4 text-lg text-slate-600">Ative as notificações para receber lançamentos, quedas de preço e lembretes do seu carrinho — direto no navegador, sem app e sem e-mail.</p>
          <ul className="mt-6 space-y-2 text-sm text-slate-600">
            <li className="flex items-center gap-2"><CircleCheck className="size-4 text-emerald-500" /> Só o que combina com seus interesses</li>
            <li className="flex items-center gap-2"><CircleCheck className="size-4 text-emerald-500" /> Desative quando quiser, em um clique</li>
            <li className="flex items-center gap-2"><ShieldCheck className="size-4 text-emerald-500" /> Não pedimos e-mail nem telefone</li>
          </ul>
        </div>

        <div className="rounded-2xl bg-white p-6 shadow-xl ring-1 ring-slate-200">
          {state === 'loading' && <p className="flex items-center gap-2 text-slate-500"><LoaderCircle className="size-4 animate-spin" /> Verificando suporte…</p>}
          {state === 'unsupported' && (
            <Notice icon={TriangleAlert} tone="amber" title="Navegador sem suporte a Web Push">Use Chrome, Edge, Firefox ou Safari recente. No iPhone, adicione a página à Tela de Início primeiro.</Notice>
          )}
          {state === 'denied' && (
            <Notice icon={BellOff} tone="rose" title="Notificações bloqueadas">Você bloqueou as notificações deste site. Libere nas configurações do navegador (ícone de cadeado na barra de endereço) e recarregue.</Notice>
          )}
          {state === 'subscribed' && (
            <div className="text-center">
              <span className="mx-auto grid size-14 place-items-center rounded-full bg-emerald-100 text-emerald-600"><BellRing className="size-7" /></span>
              <h2 className="mt-4 text-xl font-semibold">Notificações ativadas!</h2>
              <p className="mt-2 text-sm text-slate-600">Este navegador agora aparece como <strong>dispositivo real</strong> no painel. Envie um teste ou uma campanha para vê-la chegar.</p>
              <button onClick={unsubscribe} disabled={busy} className="mt-5 text-sm font-medium text-slate-500 underline hover:text-slate-800">Desativar notificações</button>
            </div>
          )}
          {state === 'idle' && (
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <span className="grid size-11 place-items-center rounded-xl bg-indigo-100 text-indigo-600"><Bell className="size-5" /></span>
                <div><h2 className="font-semibold">Ativar notificações</h2><p className="text-sm text-slate-500">Leva 5 segundos.</p></div>
              </div>
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-slate-700">Como podemos te chamar? <span className="font-normal text-slate-400">(opcional)</span></span>
                <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Seu primeiro nome"
                  className="block w-full rounded-lg border-0 px-3 py-2 text-sm ring-1 ring-slate-300 ring-inset focus:ring-2 focus:ring-indigo-500 focus:outline-none" />
              </label>
              <div>
                <span className="mb-1.5 block text-sm font-medium text-slate-700">Seus interesses</span>
                <div className="flex flex-wrap gap-1.5">
                  {config?.interests.map((t) => (
                    <button key={t.name} type="button" aria-pressed={interests.includes(t.name)} onClick={() => toggle(t.name)}
                      className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset ${interests.includes(t.name) ? 'bg-indigo-600 text-white ring-indigo-600' : 'bg-white text-slate-600 ring-slate-300 hover:bg-slate-50'}`}>
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
              <button onClick={subscribe} disabled={busy || !config}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500 disabled:bg-indigo-300">
                {busy ? <LoaderCircle className="size-4 animate-spin" /> : <BellRing className="size-4" />} Quero receber notificações
              </button>
              <p className="text-center text-xs text-slate-400">O navegador vai pedir sua permissão.</p>
            </div>
          )}
          {error && <p className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
        </div>
      </main>
    </div>
  );
}

function Notice({ icon: Icon, tone, title, children }) {
  const tones = { amber: 'bg-amber-50 text-amber-900', rose: 'bg-rose-50 text-rose-900' };
  return (
    <div className={`rounded-xl p-4 text-sm ${tones[tone]}`}>
      <p className="flex items-center gap-2 font-semibold"><Icon className="size-4" /> {title}</p>
      <p className="mt-1 opacity-80">{children}</p>
    </div>
  );
}

createRoot(document.getElementById('root')).render(<StrictMode><SubscribePage /></StrictMode>);
