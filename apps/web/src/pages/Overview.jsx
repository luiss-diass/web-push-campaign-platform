import { ArrowRight, BellRing, CircleCheck, Info, MousePointerClick, Send, Zap } from 'lucide-react';
import { useState } from 'react';
import { CtrChart, Funnel, SentChart } from '../components/charts.jsx';
import { Card, CardHeader, ErrorBox, Loading, PageHeader, Segmented, Stat, Table, Td, Th } from '../components/ui.jsx';
import { useApi } from '../lib/api.js';
import { num, pct, relative } from '../lib/format.js';
import { SOURCE_OPTIONS } from '../lib/meta.js';
import { Link } from '../lib/router.jsx';

const ORIGIN = { campaign: 'Campanhas', automation: 'Automações', test: 'Testes manuais' };

export function Overview() {
  const [source, setSource] = useState('all');
  const [days, setDays] = useState('30');
  const { data, error, loading, reload } = useApi(`/stats/overview?source=${source}&days=${days}`);

  return (
    <>
      <PageHeader
        title="Visão geral"
        description="Desempenho de inscrições, entregas e interação. Use o filtro de origem para separar dados reais de dados simulados."
        actions={
          <>
            <Segmented label="Origem dos dados" value={source} onChange={setSource} options={SOURCE_OPTIONS} />
            <Segmented label="Período" value={days} onChange={setDays} options={[{ value: '7', label: '7d' }, { value: '30', label: '30d' }, { value: '90', label: '90d' }]} />
          </>
        }
      />
      {error && <ErrorBox error={error} onRetry={reload} />}
      {loading && !data ? <Loading /> : data && <Content data={data} source={source} />}
    </>
  );
}

function Content({ data, source }) {
  const t = data.totals;
  const s = data.subscriptions;
  const activeLabel = source === 'real' ? s.activeReal : source === 'simulated' ? s.activeSimulated : s.activeReal + s.activeSimulated;
  return (
    <div className="space-y-6">
      {source === 'real' && t.total === 0 && (
        <Card className="flex items-start gap-3 border-sky-200 bg-sky-50 p-4 text-sm text-sky-800">
          <Info className="mt-0.5 size-4 shrink-0" />
          <p>Ainda não há envios reais. Inscreva este navegador em <Link className="font-medium underline" to="/devices">Dispositivos reais</Link> e envie uma campanha para ver métricas reais aqui.</p>
        </Card>
      )}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Stat label="Inscrições ativas" value={num(activeLabel)} icon={BellRing} hint={`${num(s.activeReal)} reais · ${num(s.activeSimulated)} simuladas · ${num(s.newInPeriod)} novas no período`} />
        <Stat label="Aceitas pelo push" value={num(t.sent)} icon={Send} tone="sky" hint={`${num(t.total)} tentativas · ${num(t.real)} reais · ${num(t.shown)} exibidas`} />
        <Stat label="Taxa de entrega" value={pct(t.deliveryRate)} icon={CircleCheck} tone="emerald" hint={`${num(t.failed)} falhas · ${num(t.expired)} expiradas`} />
        <Stat label="Taxa de cliques (CTR)" value={pct(t.clickRate)} icon={MousePointerClick} tone="orange" hint={`${num(t.clicked)} cliques · ${pct(t.showRate)} exibidas`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Notificações enviadas por dia" subtitle="Entregues ao serviço de push (campanhas + automações)" />
          <div className="p-4">
            <SentChart data={data.series} />
          </div>
        </Card>
        <Card>
          <CardHeader title="Taxa de cliques por dia" subtitle="Cliques ÷ notificações enviadas no dia" />
          <div className="p-4">
            <CtrChart data={data.series} />
          </div>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader title="Funil de interação" subtitle={`Últimos ${data.days} dias`} />
          <div className="p-5">
            <Funnel stats={t} />
          </div>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="Por origem" subtitle="Campanhas manuais vs. jornadas automatizadas" action={<Link to="/automations" className="flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-500">Automações <ArrowRight className="size-3" /></Link>} />
          <Table>
            <thead className="bg-slate-50/60">
              <tr><Th>Origem</Th><Th className="text-right">Enviadas</Th><Th className="text-right">Entrega</Th><Th className="text-right">Exibição</Th><Th className="text-right">CTR</Th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.bySource.map((r) => (
                <tr key={r.origin}>
                  <Td className="font-medium text-slate-900">{ORIGIN[r.origin] ?? r.origin}</Td>
                  <Td className="text-right tabular-nums">{num(r.sent)}</Td>
                  <Td className="text-right tabular-nums">{pct(r.deliveryRate)}</Td>
                  <Td className="text-right tabular-nums">{pct(r.showRate)}</Td>
                  <Td className="text-right tabular-nums font-medium">{pct(r.clickRate)}</Td>
                </tr>
              ))}
              {!data.bySource.length && <tr><Td colSpan={5} className="py-8 text-center text-slate-500">Sem entregas no período.</Td></tr>}
            </tbody>
          </Table>
          <div className="grid grid-cols-3 divide-x divide-slate-100 border-t border-slate-100 text-center">
            <div className="p-3"><p className="text-lg font-semibold tabular-nums">{num(data.campaigns.scheduled)}</p><p className="text-xs text-slate-500">Campanhas agendadas</p></div>
            <div className="p-3"><p className="text-lg font-semibold tabular-nums">{num(data.automations.enabled)}/{num(data.automations.total)}</p><p className="text-xs text-slate-500">Automações ativas</p></div>
            <div className="p-3"><p className="text-lg font-semibold tabular-nums">{num(data.automations.pendingRuns)}</p><p className="text-xs text-slate-500">Execuções pendentes</p></div>
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader title="Campanhas recentes" action={<Link to="/campaigns" className="flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-500">Ver histórico <ArrowRight className="size-3" /></Link>} />
        <Table>
          <thead className="bg-slate-50/60">
            <tr><Th>Campanha</Th><Th>Enviada</Th><Th className="text-right">Enviadas</Th><Th className="text-right">Entrega</Th><Th className="text-right">CTR</Th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.topCampaigns.map((c) => (
              <tr key={c.id} className="hover:bg-slate-50">
                <Td><Link to={`/campaigns/${c.id}`} className="font-medium text-slate-900 hover:text-indigo-600">{c.name}</Link></Td>
                <Td className="text-slate-500">{relative(c.sent_at)}</Td>
                <Td className="text-right tabular-nums">{num(c.sent)}</Td>
                <Td className="text-right tabular-nums">{pct(c.deliveryRate)}</Td>
                <Td className="text-right tabular-nums font-medium">{pct(c.clickRate)}</Td>
              </tr>
            ))}
            {!data.topCampaigns.length && <tr><Td colSpan={5} className="py-8 text-center text-slate-500"><Zap className="mx-auto mb-2 size-5 text-slate-300" />Nenhuma campanha enviada no período.</Td></tr>}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}
