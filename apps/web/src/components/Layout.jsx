import { Activity, BellRing, FlaskConical, LayoutDashboard, LogOut, Megaphone, Menu, RefreshCw, Smartphone, Filter, Users, X, Zap } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api.js';
import { Link, useRouter } from '../lib/router.jsx';
import { Button, cx, useToast } from './ui.jsx';

const NAV = [
  { to: '/', label: 'Visão geral', icon: LayoutDashboard, exact: true },
  { to: '/campaigns', label: 'Campanhas', icon: Megaphone },
  { to: '/segments', label: 'Segmentos', icon: Filter },
  { to: '/contacts', label: 'Contatos', icon: Users },
  { to: '/automations', label: 'Automações', icon: Zap },
  { to: '/events', label: 'Eventos', icon: Activity },
  { to: '/devices', label: 'Dispositivos reais', icon: Smartphone },
];

export function Layout({ meta, user, onLogout, children }) {
  const { path } = useRouter();
  const [open, setOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const toast = useToast();
  const isActive = (n) => (n.exact ? path === n.to : path.startsWith(n.to));

  async function resetDemo() {
    if (!confirm(meta?.publicDemo ? 'Recriar os dados fictícios do seu ambiente?' : 'Recriar todos os dados sintéticos? Inscrições reais são mantidas.')) return;
    setResetting(true);
    try {
      await api('/demo/reset', { method: 'POST' });
      toast('Dados de demonstração recriados');
      setTimeout(() => window.location.reload(), 600);
    } catch (e) {
      toast(e.message, 'error');
      setResetting(false);
    }
  }

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2.5 px-5 py-5">
        <span className="grid size-9 place-items-center rounded-xl bg-indigo-500 shadow-lg shadow-indigo-500/30">
          <BellRing className="size-5 text-white" />
        </span>
        <div>
          <p className="text-sm font-semibold text-white">Pulse</p>
          <p className="text-[11px] text-slate-400">Web Push Campaigns</p>
        </div>
      </div>
      <nav className="flex-1 space-y-0.5 px-3" aria-label="Navegação principal">
        {NAV.map((n) => (
          <Link
            key={n.to}
            to={n.to}
            onClick={() => setOpen(false)}
            aria-current={isActive(n) ? 'page' : undefined}
            className={cx(
              'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
              isActive(n) ? 'bg-white/10 text-white' : 'text-slate-400 hover:bg-white/5 hover:text-white',
            )}
          >
            <n.icon className="size-4" />
            {n.label}
          </Link>
        ))}
      </nav>
      {meta?.demoMode && (
        <div className="mx-3 mb-3 rounded-xl bg-white/5 p-3 text-xs text-slate-300 ring-1 ring-white/10">
          <p className="flex items-center gap-1.5 font-semibold text-amber-300">
            <FlaskConical className="size-3.5" /> {meta.publicDemo ? 'Demonstração pública' : 'Modo demonstrativo'}
          </p>
          <p className="mt-1 leading-relaxed text-slate-400">
            {meta.publicDemo
              ? `Ambiente só seu, com dados fictícios; expira após ${meta.publicDemoIdleMinutes} min sem uso. Envios simulados não usam a rede.`
              : 'Contatos e métricas sintéticos aparecem como “Simulado”. Envios simulados não usam a rede.'}
          </p>
          <button onClick={resetDemo} disabled={resetting} className="mt-2 flex items-center gap-1.5 font-medium text-slate-200 hover:text-white">
            <RefreshCw className={cx('size-3.5', resetting && 'animate-spin')} /> Recriar dados
          </button>
        </div>
      )}
      <div className="flex items-center justify-between border-t border-white/10 px-5 py-4">
        <p className="truncate text-xs text-slate-400">{user?.email}</p>
        <button onClick={onLogout} className="rounded-md p-1.5 text-slate-400 hover:bg-white/10 hover:text-white" aria-label="Sair" title="Sair">
          <LogOut className="size-4" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:pl-64">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 bg-slate-950 lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/60" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 bg-slate-950">
            <button className="absolute top-5 right-3 p-1 text-slate-400" onClick={() => setOpen(false)} aria-label="Fechar menu">
              <X className="size-5" />
            </button>
            {sidebar}
          </aside>
        </div>
      )}
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur lg:hidden">
        <Button variant="ghost" size="sm" icon={Menu} onClick={() => setOpen(true)} aria-label="Abrir menu" />
        <span className="flex items-center gap-2 font-semibold">
          <BellRing className="size-4 text-indigo-600" /> Pulse
        </span>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
    </div>
  );
}
