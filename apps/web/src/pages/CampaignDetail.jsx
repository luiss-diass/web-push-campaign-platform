import { Ban, ChevronLeft, Copy, Pencil, Send, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Funnel, ClickLatencyChart } from '../components/charts.jsx';
import { NotificationPreview } from '../components/NotificationPreview.jsx';
import { Button, Card, CardHeader, ErrorBox, Loading, Modal, PageHeader, SourceBadge, Stat, StatusBadge, Table, Td, Th, useToast } from '../components/ui.jsx';
import { api, useApi } from '../lib/api.js';
import { dateTime, num, pct } from '../lib/format.js';
import { Link, useRouter } from '../lib/router.jsx';

export function CampaignDetail({ params }) {
  const { navigate } = useRouter();
  const toast = useToast();
  const { data: c, error, loading, reload } = useApi(`/campaigns/${params.id}`);
  const [limit, setLimit] = useState(15);
  const deliveries = useApi(`/campaigns/${params.id}/deliveries?limit=${limit}`);
  const [busy, setBusy] = useState(null);
  const [confirm, setConfirm] = useState(false);

  async function act(kind, fn, msg) {
    setBusy(kind);
    try {
      const r = await fn();
      if (msg) toast(typeof msg === 'function' ? msg(r) : msg);
      return r;
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(null);
    }
  }

  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading && !c) return <Loading />;
  const s = c.stats;
  const editable = ['draft', 'scheduled'].includes(c.status);

  return (
    <>
      <Link to="/campaigns" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ChevronLeft className="size-4" /> Campanhas
      </Link>
      <PageHeader
        title={<span className="flex flex-wrap items-center gap-3">{c.name} <StatusBadge status={c.status} /></span>}
        description={`Segmento: ${c.segment?.name ?? 'Toda a base'} · ${c.status === 'scheduled' ? `agendada para ${dateTime(c.scheduled_at)}` : c.sent_at ? `enviada em ${dateTime(c.sent_at)}` : `criada em ${dateTime(c.created_at)}`}`}
        actions={
          <>
            <Button variant="secondary" icon={Copy} loading={busy === 'dup'} onClick={() => act('dup', async () => navigate(`/campaigns/${(await api(`/campaigns/${c.id}/duplicate`, { method: 'POST' })).id}/edit`), 'Cópia criada')}>Duplicar</Button>
            {editable && <Button variant="secondary" icon={Pencil} onClick={() => navigate(`/campaigns/${c.id}/edit`)}>Editar</Button>}
            {c.status === 'scheduled' && <Button variant="danger" icon={Ban} loading={busy === 'cancel'} onClick={() => act('cancel', () => api(`/campaigns/${c.id}/cancel`, { method: 'POST' }), 'Agendamento cancelado').then(reload)}>Cancelar agendamento</Button>}
            {['draft', 'canceled'].includes(c.status) && <Button variant="danger" icon={Trash2} loading={busy === 'del'} onClick={() => confirm_('Excluir esta campanha?') && act('del', () => api(`/campaigns/${c.id}`, { method: 'DELETE' }), 'Campanha excluída').then(() => navigate('/campaigns'))}>Excluir</Button>}
            {editable && <Button icon={Send} disabled={!c.audience?.subscriptions} onClick={() => setConfirm(true)}>Enviar agora</Button>}
          </>
        }
      />

      {editable ? (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <Card className="p-5">
            <p className="text-sm font-medium text-slate-500">Audiência atual</p>
            <p className="mt-2 text-3xl font-semibold tabular-nums">{num(c.audience.subscriptions)}</p>
            <p className="mt-1 text-sm text-slate-500">{num(c.audience.contacts)} contatos · {num(c.audience.real)} inscrições reais · {num(c.audience.simulated)} simuladas</p>
          </Card>
          <NotificationPreview title={c.title} body={c.body} url={c.url} />
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <Stat label="Aceitas pelo push" value={num(s.sent)} hint={`${num(s.total)} tentativas · ${num(s.real)} reais · ${num(s.simulated)} simuladas`} />
            <Stat label="Taxa de entrega" value={pct(s.deliveryRate)} tone="emerald" hint={`${num(s.failed)} falhas · ${num(s.expired)} expiradas`} />
            <Stat label="Exibidas" value={pct(s.showRate)} tone="sky" hint={`${num(s.shown)} exibições confirmadas`} />
            <Stat label="CTR" value={pct(s.clickRate)} tone="orange" hint={`${num(s.clicked)} cliques`} />
          </div>
          <div className="grid gap-6 lg:grid-cols-3">
            <Card><CardHeader title="Funil" /><div className="p-5"><Funnel stats={s} /></div></Card>
            <Card className="lg:col-span-2"><CardHeader title="Tempo até o clique" subtitle="Quanto tempo após o envio os usuários clicaram" /><div className="p-4"><ClickLatencyChart data={c.clickLatency} /></div></Card>
          </div>
          <div className="grid items-start gap-6 lg:grid-cols-3">
            <NotificationPreview title={c.title} body={c.body} url={c.url} />
            <Card className="lg:col-span-2">
              <CardHeader title="Entregas" subtitle={`Exibindo ${num(deliveries.data?.length ?? 0)} de ${num(s.total)} (reais primeiro)`} />
              {deliveries.data && (
                <Table>
                  <thead className="bg-slate-50/60"><tr><Th>Contato</Th><Th>Origem</Th><Th>Status</Th><Th>Exibida</Th><Th>Clique</Th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {deliveries.data.map((d) => (
                      <tr key={d.id}>
                        <Td><p className="font-medium text-slate-900">{d.contact_name ?? 'Visitante anônimo'}</p><p className="text-xs text-slate-400">{d.external_id}</p></Td>
                        <Td><SourceBadge simulated={d.is_simulated} /></Td>
                        <Td><StatusBadge status={d.status} />{d.error && <p className="mt-0.5 text-xs text-slate-400">{d.error}</p>}</Td>
                        <Td className="text-slate-500">{d.shown_at ? dateTime(d.shown_at) : '—'}</Td>
                        <Td className="text-slate-500">{d.clicked_at ? dateTime(d.clicked_at) : '—'}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
              {deliveries.data && deliveries.data.length < s.total && limit < 200 && (
                <div className="border-t border-slate-100 p-3 text-center">
                  <Button variant="ghost" size="sm" onClick={() => setLimit((l) => Math.min(l + 50, 200))}>Carregar mais</Button>
                </div>
              )}
            </Card>
          </div>
        </div>
      )}

      <Modal open={confirm} onClose={() => setConfirm(false)} title="Confirmar envio"
        footer={<><Button variant="secondary" onClick={() => setConfirm(false)}>Cancelar</Button>
          <Button icon={Send} loading={busy === 'send'} onClick={() => act('send', () => api(`/campaigns/${c.id}/send`, { method: 'POST' }), (r) => `Enviada: ${num(r.summary.sent)} entregues (${num(r.summary.real)} reais)`).then(() => { setConfirm(false); reload(); deliveries.reload(); })}>Enviar</Button></>}>
        <p className="text-sm text-slate-600">Enviar para <strong>{num(c.audience?.subscriptions)}</strong> inscrições ({num(c.audience?.real)} reais, {num(c.audience?.simulated)} simuladas)?</p>
      </Modal>
    </>
  );
}

const confirm_ = (msg) => window.confirm(msg);
