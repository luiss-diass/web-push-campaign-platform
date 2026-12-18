import { ChevronLeft, ChevronRight, MapPin, Plus, Search, Trash2, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge, Button, Card, ChipSelect, EmptyState, ErrorBox, Field, Input, Loading, Modal, PageHeader, Segmented, Select, SourceBadge, StatusBadge, Table, Td, Th, Toggle, useToast } from '../components/ui.jsx';
import { api, fieldErrors, useApi } from '../lib/api.js';
import { dateTime, num, relative } from '../lib/format.js';
import { PLAN_LABEL, SOURCE_OPTIONS, useMeta } from '../lib/meta.js';

export function Contacts() {
  const meta = useMeta();
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [tagId, setTagId] = useState('');
  const [plan, setPlan] = useState('');
  const [creating, setCreating] = useState(false);
  const [source, setSource] = useState('all');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(null);
  useEffect(() => {
    const t = setTimeout(() => { setQ(search); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [search]);
  const qs = new URLSearchParams({ page, pageSize: 25, source, ...(q && { search: q }), ...(tagId && { tagId }), ...(plan && { plan }) });
  const { data, error, loading, reload } = useApi(`/contacts?${qs}`);
  const tag = (id) => meta.tags.find((t) => t.id === id);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <>
      <PageHeader title="Contatos" description="Base de contatos com interesses (tags), plano e inscrições de push. Contatos criados aqui são fictícios e só recebem envios simulados."
        actions={<Button icon={Plus} onClick={() => setCreating(true)}>Novo contato</Button>} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por nome, e-mail ou ID" aria-label="Buscar contatos"
            className="block w-full rounded-lg border-0 bg-white py-2 pr-3 pl-9 text-sm ring-1 ring-slate-300 ring-inset focus:ring-2 focus:ring-indigo-500 focus:outline-none" />
        </div>
        <div className="w-48">
          <Select value={tagId} onChange={(e) => { setTagId(e.target.value); setPage(1); }} aria-label="Filtrar por tag">
            <option value="">Todas as tags</option>
            {meta.tags.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </Select>
        </div>
        <div className="w-36">
          <Select value={plan} onChange={(e) => { setPlan(e.target.value); setPage(1); }} aria-label="Filtrar por plano">
            <option value="">Todos os planos</option>
            {Object.entries(PLAN_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
        </div>
        <Segmented label="Origem" value={source} onChange={(v) => { setSource(v); setPage(1); }} options={SOURCE_OPTIONS} />
      </div>
      {error && <ErrorBox error={error} onRetry={reload} />}
      <Card>
        {loading && !data ? <Loading /> : !data?.items.length ? (
          <EmptyState icon={Users} title="Nenhum contato encontrado" description="Ajuste os filtros de busca." />
        ) : (
          <>
            <Table>
              <thead className="bg-slate-50/60"><tr><Th>Contato</Th><Th>Origem</Th><Th>Plano</Th><Th>Cidade</Th><Th>Tags</Th><Th className="text-right">Inscrições</Th><Th>Desde</Th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((c) => (
                  <tr key={c.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setSelected(c.id)}>
                    <Td><p className="font-medium text-slate-900">{c.name ?? 'Visitante anônimo'}</p><p className="text-xs text-slate-400">{c.email ?? c.external_id}</p></Td>
                    <Td><SourceBadge simulated={c.is_simulated} /></Td>
                    <Td>{PLAN_LABEL[c.plan]}</Td>
                    <Td className="text-slate-500">{c.city ?? '—'}</Td>
                    <Td><div className="flex max-w-xs flex-wrap gap-1">{c.tag_ids.map((id) => tag(id) && <Badge key={id} color={tag(id).color}>{tag(id).label}</Badge>)}</div></Td>
                    <Td className="text-right tabular-nums">{c.active_subscriptions}</Td>
                    <Td className="whitespace-nowrap text-slate-500">{relative(c.created_at)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-sm text-slate-500">
              <span>{num(data.total)} contatos</span>
              <div className="flex items-center gap-2">
                <Button variant="secondary" size="sm" icon={ChevronLeft} disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Página anterior" />
                <span className="tabular-nums">{page} / {pages}</span>
                <Button variant="secondary" size="sm" icon={ChevronRight} disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label="Próxima página" />
              </div>
            </div>
          </>
        )}
      </Card>
      {selected && <ContactModal id={selected} onClose={() => setSelected(null)} onChanged={reload} />}
      {creating && <ContactModal onClose={() => setCreating(false)} onChanged={reload} />}
    </>
  );
}

const EMPTY_FORM = { name: '', email: '', city: '', plan: 'free' };

/** Sem id: cria contato fictício. Com id: edita dados e tags, e permite excluir. */
function ContactModal({ id, onClose, onChanged }) {
  const meta = useMeta();
  const toast = useToast();
  const { data: c, loading, error } = useApi(id ? `/contacts/${id}` : null);
  const [form, setForm] = useState(id ? null : EMPTY_FORM);
  const [tags, setTags] = useState(id ? null : []);
  const [device, setDevice] = useState(true);
  const [errors, setErrors] = useState({});
  const [newTag, setNewTag] = useState('');
  const [busy, setBusy] = useState(null);
  useEffect(() => {
    if (c) {
      setForm({ name: c.name ?? '', email: c.email ?? '', city: c.city ?? '', plan: c.plan });
      setTags(c.tag_ids);
    }
  }, [c]);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function run(kind, fn) {
    setBusy(kind);
    try {
      await fn();
    } catch (e) {
      setErrors(fieldErrors(e));
      toast(e.message, 'error');
    } finally {
      setBusy(null);
    }
  }

  const save = () => run('save', async () => {
    setErrors({});
    const body = { name: form.name, email: form.email, city: form.city, plan: form.plan };
    if (id) {
      await api(`/contacts/${id}`, { method: 'PUT', body });
      await api(`/contacts/${id}/tags`, { method: 'PUT', body: { tagIds: tags } });
      toast('Contato atualizado');
    } else {
      await api('/contacts', { method: 'POST', body: { ...body, tagIds: tags, simulatedDevice: device } });
      toast('Contato fictício criado');
    }
    meta.reloadMeta();
    onChanged();
    onClose();
  });

  const remove = () => {
    if (!window.confirm(`Excluir “${c.name ?? c.external_id}”? Inscrições, eventos e histórico de entregas deste contato também serão apagados.`)) return;
    run('delete', async () => {
      await api(`/contacts/${id}`, { method: 'DELETE' });
      toast('Contato excluído');
      meta.reloadMeta();
      onChanged();
      onClose();
    });
  };

  const addTag = () => run('tag', async () => {
    const label = newTag.trim();
    // Tag já existente (mesmo nome, ignorando maiúsculas): apenas seleciona.
    const existing = meta.tags.find((t) => t.label.localeCompare(label, 'pt', { sensitivity: 'base' }) === 0);
    const t = existing ?? (await api('/tags', { method: 'POST', body: { label } }));
    if (!existing) await meta.reloadMeta();
    setTags((v) => (v.includes(t.id) ? v : [...v, t.id]));
    setNewTag('');
  });

  const ready = form && tags;
  return (
    <Modal open wide onClose={onClose} title={id ? (c?.name ?? 'Contato') : 'Novo contato fictício'}
      footer={<>
        {id && c && <Button variant="danger" icon={Trash2} className="mr-auto" loading={busy === 'delete'} onClick={remove}>Excluir</Button>}
        <Button variant="secondary" onClick={onClose}>Cancelar</Button>
        <Button loading={busy === 'save'} onClick={save} disabled={!ready || form.name.trim().length < 2}>{id ? 'Salvar' : 'Criar contato'}</Button>
      </>}>
      {error ? <ErrorBox error={error} /> : !ready || (id && loading && !c) ? <Loading /> : (
        <div className="space-y-5 text-sm">
          {c && (
            <div className="flex flex-wrap items-center gap-2 text-slate-500">
              <SourceBadge simulated={c.is_simulated} />
              {c.city && <span className="flex items-center gap-1"><MapPin className="size-3.5" />{c.city}</span>}
              <span>· {c.external_id}</span>
              {!c.is_simulated && <span className="text-xs text-amber-700">Contato real: editar dados não envia nada; excluir apaga o histórico.</span>}
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nome" error={errors.name}><Input value={form.name} onChange={set('name')} maxLength={80} required /></Field>
            <Field label="E-mail" hint="Opcional. Use domínios fictícios (ex.: @example.com)." error={errors.email}><Input type="email" value={form.email} onChange={set('email')} maxLength={120} /></Field>
            <Field label="Cidade" error={errors.city}><Input value={form.city} onChange={set('city')} maxLength={60} list="cities" /></Field>
            <Field label="Plano" error={errors.plan}>
              <Select value={form.plan} onChange={set('plan')}>{Object.entries(PLAN_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
            </Field>
            <datalist id="cities">{meta.cities.map((x) => <option key={x} value={x} />)}</datalist>
          </div>
          <div>
            <p className="mb-2 font-medium text-slate-700">Tags</p>
            <ChipSelect options={meta.tags.map((t) => ({ value: t.id, label: t.label }))} value={tags} onChange={setTags} />
            <div className="mt-2 flex max-w-sm gap-2">
              <Input value={newTag} onChange={(e) => setNewTag(e.target.value)} placeholder="Nova tag" aria-label="Nova tag" maxLength={40}
                onKeyDown={(e) => { if (e.key === 'Enter' && newTag.trim().length >= 2) { e.preventDefault(); addTag(); } }} />
              <Button variant="secondary" size="sm" icon={Plus} loading={busy === 'tag'} disabled={newTag.trim().length < 2} onClick={addTag}>Criar</Button>
            </div>
          </div>
          {!id && (
            <div className="flex items-center gap-3">
              <Toggle checked={device} onChange={setDevice} label="Criar dispositivo simulado" />
              <span className="text-slate-600">Criar um dispositivo simulado (recebe campanhas e automações apenas em modo simulado)</span>
            </div>
          )}
          {c && (
            <>
              <div className="grid gap-5 md:grid-cols-2">
                <div>
                  <p className="mb-2 font-medium text-slate-700">Inscrições ({c.subscriptions.length})</p>
                  <ul className="space-y-1.5">
                    {c.subscriptions.map((s) => (
                      <li key={s.id} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2">
                        <span className="truncate text-slate-600">{s.user_agent ?? 'Navegador'}</span>
                        <StatusBadge status={s.status} />
                      </li>
                    ))}
                    {!c.subscriptions.length && <li className="text-slate-500">Sem inscrições.</li>}
                  </ul>
                </div>
                <div>
                  <p className="mb-2 font-medium text-slate-700">Eventos recentes</p>
                  <ul className="space-y-1.5">
                    {c.events.slice(0, 6).map((e) => (
                      <li key={e.id} className="flex justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2">
                        <code className="text-xs text-slate-700">{e.type}</code>
                        <span className="text-xs text-slate-500">{dateTime(e.created_at)}</span>
                      </li>
                    ))}
                    {!c.events.length && <li className="text-slate-500">Sem eventos.</li>}
                  </ul>
                </div>
              </div>
              <div>
                <p className="mb-2 font-medium text-slate-700">Notificações recebidas</p>
                <ul className="divide-y divide-slate-100 rounded-lg ring-1 ring-slate-200">
                  {c.deliveries.slice(0, 8).map((d) => (
                    <li key={d.id} className="flex items-center justify-between gap-2 px-3 py-2">
                      <span className="truncate">{d.origin}</span>
                      <span className="flex shrink-0 items-center gap-2 text-xs text-slate-500">{d.clicked_at && <Badge color="orange">Clicou</Badge>}<StatusBadge status={d.status} />{dateTime(d.created_at)}</span>
                    </li>
                  ))}
                  {!c.deliveries.length && <li className="px-3 py-2 text-slate-500">Nenhuma.</li>}
                </ul>
              </div>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
