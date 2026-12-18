import { Activity, Play } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge, Button, Card, CardHeader, ErrorBox, Field, Input, Loading, PageHeader, Select, Table, Td, Th, useToast } from '../components/ui.jsx';
import { api, useApi } from '../lib/api.js';
import { dateTime, relative } from '../lib/format.js';
import { useMeta } from '../lib/meta.js';

const PAYLOAD_EXAMPLES = {
  cart_abandoned: { items: 3, total: '249,90' },
  purchase: { total: '249,90' },
  price_drop: { product: 'Fone Pulse X', price: '199,90' },
  signup: {},
  inactive_7d: {},
};

export function Events() {
  const meta = useMeta();
  const toast = useToast();
  const events = useApi('/events?limit=40');
  const [contacts, setContacts] = useState([]);
  const [form, setForm] = useState({ type: 'cart_abandoned', contactId: '', payload: JSON.stringify(PAYLOAD_EXAMPLES.cart_abandoned, null, 2) });
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Contatos reais primeiro: permite ver a automação chegar no próprio navegador.
    api('/contacts?pageSize=100').then((r) => {
      setContacts(r.items);
      if (r.items[0]) setForm((f) => ({ ...f, contactId: String(r.items[0].id) }));
    });
  }, []);

  async function fire(e) {
    e.preventDefault();
    let payload;
    try {
      payload = JSON.parse(form.payload || '{}');
    } catch {
      return toast('Payload precisa ser JSON válido', 'error');
    }
    setBusy(true);
    try {
      const r = await api('/events', { method: 'POST', body: { type: form.type, contactId: Number(form.contactId), payload } });
      setResult(r);
      toast('Evento registrado');
      events.reload();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Eventos" description="Simule eventos do seu e-commerce ou integre via API (POST /v1/events com header X-Api-Key). Cada evento aciona as automações correspondentes." />
      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-2">
          <CardHeader title="Simulador de eventos" subtitle="Dispara a mesma lógica usada pela API" />
          <form onSubmit={fire} className="space-y-4 p-5">
            <Field label="Tipo de evento">
              <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value, payload: JSON.stringify(PAYLOAD_EXAMPLES[e.target.value] ?? {}, null, 2) })}>
                {meta.eventTypes.map((t) => <option key={t.type} value={t.type}>{t.label} ({t.type})</option>)}
              </Select>
            </Field>
            <Field label="Contato" hint="Contatos reais aparecem primeiro.">
              <Select value={form.contactId} onChange={(e) => setForm({ ...form, contactId: e.target.value })}>
                {contacts.map((c) => <option key={c.id} value={c.id}>{c.is_simulated ? '' : '● '}{c.name ?? c.external_id} {c.is_simulated ? '(simulado)' : '(real)'}</option>)}
              </Select>
            </Field>
            <Field label="Payload (JSON)">
              <textarea value={form.payload} onChange={(e) => setForm({ ...form, payload: e.target.value })} rows={4} spellCheck={false}
                className="block w-full rounded-lg border-0 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 focus:ring-2 focus:ring-indigo-500 focus:outline-none" />
            </Field>
            <Button type="submit" icon={Play} loading={busy} className="w-full" disabled={!form.contactId}>Disparar evento</Button>
            {result && (
              <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                <p className="mb-1 font-medium text-slate-800">Efeito nas automações</p>
                <p>Executadas agora: {result.executed.length} · Agendadas: {result.scheduled.length} · Ignoradas (cooldown): {result.skipped.length} · Pendentes canceladas: {result.canceled}</p>
                {result.scheduled.map((s) => <p key={s.runId}>→ execução #{s.runId} prevista para {dateTime(s.runAt)}</p>)}
              </div>
            )}
          </form>
          <ApiReference />
        </Card>
        <Card className="lg:col-span-3">
          <CardHeader title="Eventos recentes" action={<Button variant="secondary" size="sm" onClick={events.reload}>Atualizar</Button>} />
          {events.error && <div className="p-5"><ErrorBox error={events.error} onRetry={events.reload} /></div>}
          {events.loading && !events.data ? <Loading /> : (
          <Table>
            <thead className="bg-slate-50/60"><tr><Th>Evento</Th><Th>Contato</Th><Th>Origem</Th><Th className="text-right">Automações</Th><Th>Quando</Th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {events.data?.map((e) => (
                <tr key={e.id}>
                  <Td><code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{e.type}</code>{Object.keys(e.payload).length > 0 && <p className="mt-1 max-w-[180px] truncate text-xs text-slate-400" title={JSON.stringify(e.payload)}>{JSON.stringify(e.payload)}</p>}</Td>
                  <Td>{e.contact_name ?? e.external_id}</Td>
                  <Td><Badge color={e.source === 'api' ? 'indigo' : e.source === 'web' ? 'emerald' : 'slate'}>{e.source}</Badge></Td>
                  <Td className="text-right tabular-nums">{e.runs}</Td>
                  <Td className="whitespace-nowrap text-slate-500" title={dateTime(e.created_at)}>{relative(e.created_at)}</Td>
                </tr>
              ))}
              {events.data && !events.data.length && <tr><Td colSpan={5} className="py-10 text-center text-slate-500"><Activity className="mx-auto mb-2 size-5 text-slate-300" />Nenhum evento.</Td></tr>}
            </tbody>
          </Table>
          )}
        </Card>
      </div>
    </>
  );
}

const FIELDS = [
  ['type', 'string', 'Obrigatório. Minúsculas, números e _ (2–40). Ex.: cart_abandoned, purchase, signup.'],
  ['externalId', 'string', 'ID do contato no seu sistema (ex.: sim-00001). Informe externalId ou contactId.'],
  ['contactId', 'number', 'ID interno do contato no Pulse.'],
  ['payload', 'object', 'Opcional. Valores string (até 200), número ou booleano. Disponíveis no template como {{payload.chave}}.'],
];
const RESPONSES = [
  ['202', 'Evento registrado. Corpo: automações executadas, agendadas, ignoradas por cooldown e pendentes canceladas.'],
  ['400', 'Dados inválidos (lista de campos em details).'],
  ['401', 'X-Api-Key ausente ou incorreta.'],
  ['404', 'Contato não encontrado.'],
  ['429', 'Limite de requisições excedido.'],
];

/** Referência da API de eventos exibida no painel (mesma informação de docs/API.md). */
function ApiReference() {
  return (
    <div className="space-y-3 border-t border-slate-100 p-5 text-xs text-slate-500">
      <p className="font-medium text-slate-700">Integração via API · <code>POST /v1/events</code></p>
      <p>Autenticação servidor-a-servidor com o header <code>X-Api-Key</code> (variável <code>EVENTS_API_KEY</code> do <code>.env</code>; nunca exponha no navegador).</p>
      <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 text-[11px] text-slate-100">{`curl -X POST ${location.origin}/v1/events \\
  -H "Content-Type: application/json" \\
  -H "X-Api-Key: $EVENTS_API_KEY" \\
  -d '{"type":"purchase","externalId":"sim-00001",
       "payload":{"total":"99,90"}}'`}</pre>
      <table className="w-full text-left">
        <tbody className="divide-y divide-slate-100">
          {FIELDS.map(([f, t, d]) => <tr key={f}><td className="py-1.5 pr-2 align-top"><code className="text-slate-700">{f}</code></td><td className="py-1.5 pr-2 align-top">{t}</td><td className="py-1.5">{d}</td></tr>)}
        </tbody>
      </table>
      <ul className="space-y-1">{RESPONSES.map(([c, d]) => <li key={c}><code className="text-slate-700">{c}</code> — {d}</li>)}</ul>
    </div>
  );
}
