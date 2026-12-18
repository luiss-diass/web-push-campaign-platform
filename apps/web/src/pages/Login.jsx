import { BellRing, Lock } from 'lucide-react';
import { useState } from 'react';
import { Button, Field, Input } from '../components/ui.jsx';
import { api } from '../lib/api.js';

export function Login({ onLogin }) {
  const [form, setForm] = useState({ email: 'admin@demo.local', password: '' });
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      onLogin(await api('/auth/login', { method: 'POST', body: form }));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-slate-950 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -top-24 -right-24 size-96 rounded-full bg-indigo-600/30 blur-3xl" />
        <div className="absolute bottom-0 left-0 size-72 rounded-full bg-orange-500/10 blur-3xl" />
        <div className="relative flex items-center gap-2.5">
          <span className="grid size-10 place-items-center rounded-xl bg-indigo-500"><BellRing className="size-5" /></span>
          <span className="text-lg font-semibold">Pulse</span>
        </div>
        <div className="relative max-w-md">
          <h1 className="text-4xl font-semibold leading-tight tracking-tight">Engajamento por Web Push, do opt-in à conversão.</h1>
          <p className="mt-4 text-slate-400">Segmente sua base, dispare campanhas, automatize jornadas por evento e acompanhe entrega e cliques — com dados reais e simulados separados.</p>
        </div>
        <p className="relative text-xs text-slate-500">Projeto demonstrativo · dados fictícios</p>
      </div>
      <div className="flex items-center justify-center p-6">
        <form onSubmit={submit} className="w-full max-w-sm space-y-5">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight">Entrar no painel</h2>
            <p className="mt-1 text-sm text-slate-500">A senha local está em <code className="rounded bg-slate-100 px-1">ADMIN_PASSWORD</code> no arquivo <code className="rounded bg-slate-100 px-1">.env</code>.</p>
          </div>
          <Field label="E-mail">
            <Input type="email" autoComplete="username" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
          </Field>
          <Field label="Senha">
            <Input type="password" autoComplete="current-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
          </Field>
          {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
          <Button type="submit" loading={loading} icon={Lock} className="w-full">Entrar</Button>
        </form>
      </div>
    </div>
  );
}
