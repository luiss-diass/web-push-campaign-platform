import { Calendar, ChevronLeft, Save, Send, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { NotificationPreview } from '../components/NotificationPreview.jsx';
import { Button, Card, Field, Input, Loading, Modal, PageHeader, Select, SourceBadge, Textarea, useToast } from '../components/ui.jsx';
import { api, useApi } from '../lib/api.js';
import { num, toLocalInput } from '../lib/format.js';
import { Link, useRouter } from '../lib/router.jsx';

const EMPTY = { name: '', title: '', body: '', url: '/', segmentId: '' };

export function CampaignEditor({ params }) {
  const editing = !!params.id;
  const { navigate } = useRouter();
  const toast = useToast();
  const segments = useApi('/segments');
  const existing = useApi(editing ? `/campaigns/${params.id}` : null);
  const [form, setForm] = useState(EMPTY);
  const [audience, setAudience] = useState(null);
  const [busy, setBusy] = useState(null);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [when, setWhen] = useState(toLocalInput(new Date(Date.now() + 3600_000)));

  useEffect(() => {
    const c = existing.data;
    if (c) setForm({ name: c.name, title: c.title, body: c.body, url: c.url ?? '', segmentId: c.segment_id ?? '' });
  }, [existing.data]);

  useEffect(() => {
    const seg = segments.data?.find((s) => s.id === Number(form.segmentId));
    if (seg) return setAudience(seg.audience);
    if (!segments.data) return;
    api('/segments/preview', { method: 'POST', body: {} }).then(setAudience).catch(() => setAudience(null));
  }, [form.segmentId, segments.data]);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const payload = () => ({ name: form.name, title: form.title, body: form.body, url: form.url || null, segmentId: form.segmentId ? Number(form.segmentId) : null });

  async function save() {
    const c = editing
      ? await api(`/campaigns/${params.id}`, { method: 'PUT', body: payload() })
      : await api('/campaigns', { method: 'POST', body: payload() });
    return c;
  }

  async function run(kind, fn) {
    setBusy(kind);
    try {
      await fn();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(null);
    }
  }

  const onSave = (e) => {
    e?.preventDefault();
    run('save', async () => {
      const c = await save();
      toast('Rascunho salvo');
      navigate(`/campaigns/${c.id}`);
    });
  };
  const onSend = () =>
    run('send', async () => {
      const c = await save();
      const { summary } = await api(`/campaigns/${c.id}/send`, { method: 'POST' });
      toast(`Campanha enviada: ${num(summary.sent)} entregues (${num(summary.real)} reais, ${num(summary.simulated)} simuladas)`);
      navigate(`/campaigns/${c.id}`);
    });
  const onSchedule = () =>
    run('schedule', async () => {
      const c = await save();
      await api(`/campaigns/${c.id}/schedule`, { method: 'POST', body: { scheduledAt: new Date(when).toISOString() } });
      toast('Campanha agendada');
      navigate(`/campaigns/${c.id}`);
    });

  if (editing && existing.loading && !existing.data) return <Loading />;
  const valid = form.name.trim().length >= 2 && form.title.trim() && form.body.trim();

  return (
    <>
      <Link to={editing ? `/campaigns/${params.id}` : '/campaigns'} className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ChevronLeft className="size-4" /> Voltar
      </Link>
      <PageHeader title={editing ? 'Editar campanha' : 'Nova campanha'} description="Escreva a mensagem, escolha o segmento e envie agora ou agende. Use {{first_name}} para personalizar." />
      <form onSubmit={onSave} className="grid gap-6 lg:grid-cols-5">
        <Card className="space-y-5 p-5 lg:col-span-3">
          <Field label="Nome interno" hint="Visível apenas no painel.">
            <Input value={form.name} onChange={set('name')} placeholder="Ex.: Lançamento coleção de inverno" maxLength={120} required />
          </Field>
          <Field label="Título da notificação" hint={`${form.title.length}/80`}>
            <Input value={form.title} onChange={set('title')} placeholder="Ex.: Novidades chegaram ✨" maxLength={80} required />
          </Field>
          <Field label="Mensagem" hint={`${form.body.length}/240 · variáveis: {{first_name}}, {{name}}, {{city}}`}>
            <Textarea value={form.body} onChange={set('body')} placeholder="Ex.: {{first_name}}, separamos ofertas para você." maxLength={240} required />
          </Field>
          <Field label="Link ao clicar" hint="Caminho relativo (/ofertas) ou URL https://">
            <Input value={form.url} onChange={set('url')} placeholder="/ofertas" />
          </Field>
          <Field label="Segmento">
            <Select value={form.segmentId} onChange={set('segmentId')}>
              <option value="">Toda a base (todas as inscrições ativas)</option>
              {segments.data?.map((s) => (
                <option key={s.id} value={s.id}>{s.name} — {num(s.audience.subscriptions)} inscrições</option>
              ))}
            </Select>
          </Field>
          {audience && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-3 py-2.5 text-sm text-slate-600">
              <Users className="size-4 text-slate-400" />
              <span><strong className="text-slate-900">{num(audience.subscriptions)}</strong> inscrições de {num(audience.contacts)} contatos</span>
              <SourceBadge simulated={false} /> {num(audience.real)}
              <SourceBadge simulated /> {num(audience.simulated)}
            </div>
          )}
          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
            <Button type="submit" variant="secondary" icon={Save} loading={busy === 'save'} disabled={!valid}>Salvar rascunho</Button>
            <Button type="button" variant="secondary" icon={Calendar} disabled={!valid} onClick={() => setScheduleOpen(true)}>Agendar</Button>
            <Button type="button" icon={Send} disabled={!valid || !audience?.subscriptions} onClick={() => setConfirmOpen(true)}>Enviar agora</Button>
          </div>
        </Card>
        <div className="lg:col-span-2">
          <div className="sticky top-6 space-y-4">
            <NotificationPreview title={form.title} body={form.body} url={form.url} />
            <p className="text-xs leading-relaxed text-slate-500">
              Inscrições <strong>simuladas</strong> recebem um resultado sintético (sem chamada de rede). Inscrições <strong>reais</strong> recebem a notificação de verdade via Web Push (VAPID).
            </p>
          </div>
        </div>
      </form>

      <Modal open={scheduleOpen} onClose={() => setScheduleOpen(false)} title="Agendar envio"
        footer={<><Button variant="secondary" onClick={() => setScheduleOpen(false)}>Cancelar</Button><Button icon={Calendar} loading={busy === 'schedule'} onClick={onSchedule}>Agendar</Button></>}>
        <Field label="Data e hora (horário local)" hint="O agendador verifica campanhas vencidas a cada 5 segundos.">
          <Input type="datetime-local" value={when} min={toLocalInput(new Date())} onChange={(e) => setWhen(e.target.value)} />
        </Field>
      </Modal>
      <Modal open={confirmOpen} onClose={() => setConfirmOpen(false)} title="Confirmar envio"
        footer={<><Button variant="secondary" onClick={() => setConfirmOpen(false)}>Cancelar</Button><Button icon={Send} loading={busy === 'send'} onClick={onSend}>Enviar para {num(audience?.subscriptions)}</Button></>}>
        <p className="text-sm text-slate-600">
          A campanha será enviada para <strong>{num(audience?.subscriptions)}</strong> inscrições: <strong>{num(audience?.real)}</strong> reais (notificação de verdade no navegador) e <strong>{num(audience?.simulated)}</strong> simuladas. Esta ação não pode ser desfeita.
        </p>
      </Modal>
    </>
  );
}
