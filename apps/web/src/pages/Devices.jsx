import { BellOff, ExternalLink, Info, Send, Smartphone } from 'lucide-react';
import { useState } from 'react';
import { Button, Card, CardHeader, EmptyState, ErrorBox, Loading, PageHeader, StatusBadge, Table, Td, Th, useToast } from '../components/ui.jsx';
import { api, useApi } from '../lib/api.js';
import { relative } from '../lib/format.js';
import { useMeta } from '../lib/meta.js';

export function Devices() {
  const meta = useMeta();
  const toast = useToast();
  const { data, error, loading, reload } = useApi('/subscriptions');
  const [busy, setBusy] = useState(null);

  async function test(id) {
    setBusy(id);
    try {
      const r = await api(`/subscriptions/${id}/test`, { method: 'POST' });
      toast(r.sent ? 'Notificação de teste enviada' : `Falha no envio (${r.expired ? 'inscrição expirada' : 'erro do serviço de push'})`, r.sent ? 'success' : 'error');
      reload();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(null);
    }
  }

  async function revoke(s) {
    if (!window.confirm(`Revogar a inscrição de “${s.contact_name ?? s.external_id}”? Este navegador deixará de receber notificações do Pulse.`)) return;
    setBusy(`r${s.id}`);
    try {
      await api(`/subscriptions/${s.id}/revoke`, { method: 'POST' });
      toast('Inscrição revogada');
      reload();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <PageHeader
        title="Dispositivos reais"
        description="Navegadores inscritos de verdade pela página pública. Somente eles recebem notificações reais."
        actions={<Button icon={ExternalLink} onClick={() => window.open('/subscribe', '_blank', 'noopener')}>Abrir página de inscrição</Button>}
      />
      <Card className="mb-6 flex gap-3 border-indigo-100 bg-indigo-50/60 p-4 text-sm text-indigo-900">
        <Info className="mt-0.5 size-4 shrink-0 text-indigo-500" />
        <div className="space-y-1">
          <p><strong>Teste ponta a ponta:</strong> abra a página de inscrição, permita notificações, volte aqui e clique em “Enviar teste” — ou envie a campanha rascunho “Teste no meu navegador”.</p>
          <p className="text-indigo-700/80">Funciona em <code>localhost</code> (contexto seguro). Cliques na notificação são registrados pelo service worker e aparecem como métricas <strong>reais</strong>. {meta.pushDryRun && <strong>PUSH_DRY_RUN está ativo: nada será entregue de fato.</strong>}</p>
        </div>
      </Card>
      <Card>
        <CardHeader title="Inscrições reais" subtitle="Endpoints completos e chaves nunca são exibidos" action={<Button variant="secondary" size="sm" onClick={reload}>Atualizar</Button>} />
        {error ? <div className="p-5"><ErrorBox error={error} onRetry={reload} /></div> : loading && !data ? <Loading /> : !data?.length ? (
          <EmptyState icon={Smartphone} title="Nenhum dispositivo real inscrito" description="Abra a página de inscrição neste navegador para criar a primeira." />
        ) : (
          <Table>
            <thead className="bg-slate-50/60"><tr><Th>Contato</Th><Th>Navegador</Th><Th>Serviço de push</Th><Th>Status</Th><Th>Inscrito</Th><Th /></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {data.map((s) => (
                <tr key={s.id}>
                  <Td><p className="font-medium text-slate-900">{s.contact_name ?? 'Visitante anônimo'}</p><p className="text-xs text-slate-400">{s.external_id}</p></Td>
                  <Td className="max-w-[240px] truncate text-slate-500" title={s.user_agent}>{s.user_agent || '—'}</Td>
                  <Td className="text-slate-500">{s.push_service?.replace('https://', '').replace(/\/$/, '')}</Td>
                  <Td><StatusBadge status={s.status} /></Td>
                  <Td className="whitespace-nowrap text-slate-500">{relative(s.created_at)}</Td>
                  <Td className="text-right">
                    <div className="flex justify-end gap-2">
                      <Button size="sm" icon={Send} loading={busy === s.id} disabled={s.status !== 'active'} onClick={() => test(s.id)}>Enviar teste</Button>
                      <Button size="sm" variant="secondary" icon={BellOff} loading={busy === `r${s.id}`} disabled={s.status !== 'active'} onClick={() => revoke(s)}>Revogar</Button>
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
