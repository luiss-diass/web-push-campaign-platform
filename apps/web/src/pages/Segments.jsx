import { Filter, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge, Button, Card, ChipSelect, EmptyState, ErrorBox, Field, Input, Loading, Modal, PageHeader, Segmented, useToast } from '../components/ui.jsx';
import { api, useApi } from '../lib/api.js';
import { num } from '../lib/format.js';
import { PLAN_LABEL, SOURCE_OPTIONS, useMeta } from '../lib/meta.js';

const EMPTY = { name: '', description: '', rules: { tagsAny: [], tagsAll: [], plans: [], cities: [], source: 'all' } };

export function Segments() {
  const { data, error, loading, reload } = useApi('/segments');
  const [editing, setEditing] = useState(null);
  const toast = useToast();
  const meta = useMeta();
  const tagName = (id) => meta.tags.find((t) => t.id === id)?.label ?? `#${id}`;

  async function remove(s) {
    if (!window.confirm(`Excluir o segmento “${s.name}”?`)) return;
    try {
      await api(`/segments/${s.id}`, { method: 'DELETE' });
      toast('Segmento excluído');
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  return (
    <>
      <PageHeader
        title="Segmentos"
        description="Regras dinâmicas de audiência por interesses (tags), plano, cidade e origem. A contagem é recalculada a cada uso."
        actions={<Button icon={Plus} onClick={() => setEditing(EMPTY)}>Novo segmento</Button>}
      />
      {error && <ErrorBox error={error} onRetry={reload} />}
      {loading && !data ? <Loading /> : !data?.length ? (
        <Card><EmptyState icon={Filter} title="Nenhum segmento" description="Crie regras para direcionar campanhas." /></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.map((s) => (
            <Card key={s.id} className="flex flex-col p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold text-slate-900">{s.name}</h3>
                  {s.description && <p className="mt-0.5 text-sm text-slate-500">{s.description}</p>}
                </div>
                <div className="flex shrink-0">
                  <Button variant="ghost" size="sm" icon={Pencil} aria-label="Editar" onClick={() => setEditing(s)} />
                  <Button variant="ghost" size="sm" icon={Trash2} aria-label="Excluir" onClick={() => remove(s)} />
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {s.rules.tagsAny.length > 0 && <Badge color="indigo">Qualquer: {s.rules.tagsAny.map(tagName).join(', ')}</Badge>}
                {s.rules.tagsAll.length > 0 && <Badge color="violet">Todas: {s.rules.tagsAll.map(tagName).join(', ')}</Badge>}
                {s.rules.plans.length > 0 && <Badge color="amber">Plano: {s.rules.plans.map((p) => PLAN_LABEL[p]).join(', ')}</Badge>}
                {s.rules.cities.length > 0 && <Badge color="sky">Cidade: {s.rules.cities.join(', ')}</Badge>}
                {s.rules.source !== 'all' && <Badge color="emerald">{s.rules.source === 'real' ? 'Só reais' : 'Só simulados'}</Badge>}
                {!s.rules.tagsAny.length && !s.rules.tagsAll.length && !s.rules.plans.length && !s.rules.cities.length && s.rules.source === 'all' && <Badge>Toda a base</Badge>}
              </div>
              <div className="mt-auto flex items-end justify-between pt-5">
                <div>
                  <p className="text-2xl font-semibold tabular-nums">{num(s.audience.subscriptions)}</p>
                  <p className="text-xs text-slate-500">inscrições ativas · {num(s.audience.contacts)} contatos</p>
                </div>
                <p className="text-xs text-slate-500">{num(s.audience.real)} reais</p>
              </div>
            </Card>
          ))}
        </div>
      )}
      {editing && <SegmentModal initial={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
    </>
  );
}

function SegmentModal({ initial, onClose, onSaved }) {
  const meta = useMeta();
  const toast = useToast();
  const [form, setForm] = useState({ ...EMPTY, ...initial, rules: { ...EMPTY.rules, ...initial.rules } });
  const [preview, setPreview] = useState(null);
  const [saving, setSaving] = useState(false);
  const setRule = (k) => (v) => setForm((f) => ({ ...f, rules: { ...f.rules, [k]: v } }));

  useEffect(() => {
    const t = setTimeout(() => api('/segments/preview', { method: 'POST', body: form.rules }).then(setPreview).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [form.rules]);

  async function save() {
    setSaving(true);
    try {
      const body = { name: form.name, description: form.description || null, rules: form.rules };
      await api(initial.id ? `/segments/${initial.id}` : '/segments', { method: initial.id ? 'PUT' : 'POST', body });
      toast('Segmento salvo');
      onSaved();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  const tagOptions = meta.tags.map((t) => ({ value: t.id, label: t.label }));
  return (
    <Modal open wide onClose={onClose} title={initial.id ? 'Editar segmento' : 'Novo segmento'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={saving} disabled={form.name.trim().length < 2} onClick={save}>Salvar segmento</Button></>}>
      <div className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nome"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ex.: Fãs de esportes no Sul" /></Field>
          <Field label="Descrição"><Input value={form.description ?? ''} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Opcional" /></Field>
        </div>
        <Field label="Tem QUALQUER uma destas tags"><ChipSelect options={tagOptions} value={form.rules.tagsAny} onChange={setRule('tagsAny')} /></Field>
        <Field label="Tem TODAS estas tags"><ChipSelect options={tagOptions} value={form.rules.tagsAll} onChange={setRule('tagsAll')} /></Field>
        <Field label="Plano"><ChipSelect options={meta.plans.map((p) => ({ value: p, label: PLAN_LABEL[p] }))} value={form.rules.plans} onChange={setRule('plans')} /></Field>
        <Field label="Cidade"><ChipSelect options={meta.cities.map((c) => ({ value: c, label: c }))} value={form.rules.cities} onChange={setRule('cities')} /></Field>
        <Field label="Origem das inscrições"><Segmented label="Origem" value={form.rules.source} onChange={setRule('source')} options={SOURCE_OPTIONS} /></Field>
        <div className="flex items-center gap-3 rounded-xl bg-indigo-50 px-4 py-3 text-sm text-indigo-900">
          <Users className="size-5 text-indigo-500" />
          {preview ? (
            <span><strong className="text-lg tabular-nums">{num(preview.subscriptions)}</strong> inscrições ativas · {num(preview.contacts)} contatos ({num(preview.real)} reais, {num(preview.simulated)} simuladas)</span>
          ) : 'Calculando audiência…'}
        </div>
      </div>
    </Modal>
  );
}
