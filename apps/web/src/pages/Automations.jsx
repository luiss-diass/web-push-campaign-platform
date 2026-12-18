import { Clock, Pencil, Plus, ShoppingCart, Trash2, Zap } from 'lucide-react';
import { useState } from 'react';
import { NotificationPreview } from '../components/NotificationPreview.jsx';
import { Badge, Button, Card, CardHeader, EmptyState, ErrorBox, Field, Input, Loading, Modal, PageHeader, Select, SourceBadge, StatusBadge, Table, Td, Textarea, Th, Toggle, useToast } from '../components/ui.jsx';
import { api, useApi } from '../lib/api.js';
import { delay, num, pct, relative } from '../lib/format.js';
import { useMeta } from '../lib/meta.js';

const EMPTY = { name: '', eventType: 'cart_abandoned', title: '', body: '', url: '/', delayMinutes: 30, cancelOnEvent: '', cooldownHours: 24, enabled: true };

export function Automations() {
  const meta = useMeta();
  const toast = useToast();
  const { data, error, loading, reload } = useApi('/automations');
  const [runFilter, setRunFilter] = useState('');
  const runs = useApi(`/automations/runs?limit=25${runFilter ? `&automationId=${runFilter}` : ''}`);
  const [editing, setEditing] = useState(null);
  const label = (t) => meta.eventTypes.find((e) => e.type === t)?.label ?? t;

  async function toggle(a, enabled) {
    try {
      await api(`/automations/${a.id}`, { method: 'PATCH', body: { enabled } });
      toast(enabled ? 'Automação ativada' : 'Automação pausada (execuções pendentes canceladas)');
      reload();
      runs.reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  }
  async function remove(a) {
    if (!window.confirm(`Excluir a automação “${a.name}” e seu histórico?`)) return;
    await api(`/automations/${a.id}`, { method: 'DELETE' }).catch((e) => toast(e.message, 'error'));
    reload();
    runs.reload();
  }

  return (
    <>
      <PageHeader
        title="Automações"
        description="Jornadas disparadas por eventos do seu sistema (via API) com atraso, cancelamento por evento e cooldown por contato."
        actions={<Button icon={Plus} onClick={() => setEditing(EMPTY)}>Nova automação</Button>}
      />
      {error && <ErrorBox error={error} onRetry={reload} />}
      {loading && !data ? <Loading /> : !data?.length ? (
        <Card><EmptyState icon={Zap} title="Nenhuma automação" /></Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {data.map((a) => (
            <Card key={a.id} className="p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-indigo-50 text-indigo-600">{a.event_type === 'cart_abandoned' ? <ShoppingCart className="size-4" /> : <Zap className="size-4" />}</span>
                    <h3 className="truncate font-semibold text-slate-900">{a.name}</h3>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Badge color="indigo">Quando: {label(a.event_type)}</Badge>
                    <Badge icon={Clock}>{delay(a.delay_minutes)}</Badge>
                    {a.cancel_on_event && <Badge color="amber">Cancela se: {label(a.cancel_on_event)}</Badge>}
                    {a.cooldown_hours > 0 && <Badge>Cooldown {a.cooldown_hours}h</Badge>}
                  </div>
                </div>
                <Toggle checked={a.enabled} onChange={(v) => toggle(a, v)} label={`Ativar ${a.name}`} />
              </div>
              <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600"><strong className="text-slate-800">{a.title}</strong> — {a.body}</p>
              <div className="mt-4 grid grid-cols-4 gap-2 text-center">
                {[['Execuções', num(a.runs)], ['Pendentes', num(a.pending)], ['Enviadas', num(a.stats.sent)], ['CTR', pct(a.stats.clickRate)]].map(([k, v]) => (
                  <div key={k} className="rounded-lg bg-slate-50 py-2"><p className="font-semibold tabular-nums">{v}</p><p className="text-[11px] text-slate-500">{k}</p></div>
                ))}
              </div>
              <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
                <span>{num(a.canceled)} canceladas · {num(a.skipped)} ignoradas</span>
                <span className="flex">
                  <Button variant="ghost" size="sm" icon={Pencil} onClick={() => setEditing(a)}>Editar</Button>
                  <Button variant="ghost" size="sm" icon={Trash2} aria-label="Excluir" onClick={() => remove(a)} />
                </span>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Card className="mt-6">
        <CardHeader title="Execuções recentes" subtitle="Pendentes são processadas pelo agendador assim que o atraso vence" action={<div className="flex items-center gap-2">
            <div className="w-52"><Select value={runFilter} onChange={(e) => setRunFilter(e.target.value)} aria-label="Filtrar execuções por automação">
              <option value="">Todas as automações</option>
              {data?.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </Select></div>
            <Button variant="secondary" size="sm" onClick={runs.reload}>Atualizar</Button>
          </div>} />
        {runs.error && <div className="p-5"><ErrorBox error={runs.error} onRetry={runs.reload} /></div>}
        {runs.loading && !runs.data ? <Loading /> : runs.data && !runs.data.length ? (
          <EmptyState icon={Zap} title="Nenhuma execução" description="Dispare um evento na página Eventos para acionar as automações." />
        ) : runs.data && (
          <Table>
            <thead className="bg-slate-50/60"><tr><Th>Automação</Th><Th>Contato</Th><Th>Status</Th><Th>Execução</Th><Th className="text-right">Cliques</Th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {runs.data.map((r) => (
                <tr key={r.id}>
                  <Td className="font-medium text-slate-900">{r.automation_name}</Td>
                  <Td><span className="mr-2">{r.contact_name ?? r.external_id}</span><SourceBadge simulated={r.is_simulated} /></Td>
                  <Td><StatusBadge status={r.status} />{r.reason && <p className="mt-0.5 text-xs text-slate-400">{r.reason}</p>}</Td>
                  <Td className="whitespace-nowrap text-slate-500">{r.status === 'pending' ? `previsto ${relative(r.run_at)}` : relative(r.executed_at ?? r.run_at)}</Td>
                  <Td className="text-right tabular-nums">{r.clicks}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      {editing && <AutomationModal initial={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
    </>
  );
}

function AutomationModal({ initial, onClose, onSaved }) {
  const meta = useMeta();
  const toast = useToast();
  const [form, setForm] = useState(
    initial.id
      ? { name: initial.name, eventType: initial.event_type, title: initial.title, body: initial.body, url: initial.url ?? '', delayMinutes: initial.delay_minutes, cancelOnEvent: initial.cancel_on_event ?? '', cooldownHours: initial.cooldown_hours, enabled: initial.enabled }
      : initial,
  );
  const [saving, setSaving] = useState(false);
  const set = (k, num) => (e) => setForm({ ...form, [k]: num ? Number(e.target.value) : e.target.value });

  async function save() {
    setSaving(true);
    try {
      const body = { ...form, url: form.url || null, cancelOnEvent: form.cancelOnEvent || null };
      await api(initial.id ? `/automations/${initial.id}` : '/automations', { method: initial.id ? 'PUT' : 'POST', body });
      toast('Automação salva');
      onSaved();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open wide onClose={onClose} title={initial.id ? 'Editar automação' : 'Nova automação'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={saving} onClick={save} disabled={form.name.trim().length < 2 || !form.title || !form.body}>Salvar</Button></>}>
      <div className="grid gap-6 md:grid-cols-5">
        <div className="space-y-4 md:col-span-3">
          <Field label="Nome"><Input value={form.name} onChange={set('name')} placeholder="Ex.: Recuperação de carrinho" /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Quando ocorrer o evento">
              <Select value={form.eventType} onChange={set('eventType')}>
                {meta.eventTypes.map((e) => <option key={e.type} value={e.type}>{e.label}</option>)}
              </Select>
            </Field>
            <Field label="Cancelar se ocorrer">
              <Select value={form.cancelOnEvent} onChange={set('cancelOnEvent')}>
                <option value="">— nunca —</option>
                {meta.eventTypes.map((e) => <option key={e.type} value={e.type}>{e.label}</option>)}
              </Select>
            </Field>
            <Field label="Atraso (minutos)" hint="0 = imediato"><Input type="number" min={0} value={form.delayMinutes} onChange={set('delayMinutes', true)} /></Field>
            <Field label="Cooldown por contato (horas)" hint="Evita repetir para o mesmo contato"><Input type="number" min={0} value={form.cooldownHours} onChange={set('cooldownHours', true)} /></Field>
          </div>
          <Field label="Título"><Input value={form.title} onChange={set('title')} maxLength={80} /></Field>
          <Field label="Mensagem" hint="Variáveis: {{first_name}}, {{city}}, {{payload.chave}} (dados do evento)"><Textarea value={form.body} onChange={set('body')} maxLength={240} /></Field>
          <Field label="Link ao clicar"><Input value={form.url} onChange={set('url')} /></Field>
        </div>
        <div className="md:col-span-2"><NotificationPreview title={form.title} body={form.body} url={form.url} /></div>
      </div>
    </Modal>
  );
}
