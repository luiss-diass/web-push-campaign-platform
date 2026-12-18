import { Megaphone, Plus } from 'lucide-react';
import { useState } from 'react';
import { Button, Card, EmptyState, ErrorBox, Loading, PageHeader, Segmented, StatusBadge, Table, Td, Th } from '../components/ui.jsx';
import { useApi } from '../lib/api.js';
import { dateTime, num, pct } from '../lib/format.js';
import { Link, useRouter } from '../lib/router.jsx';

const FILTERS = [
  { value: '', label: 'Todas' },
  { value: 'sent', label: 'Enviadas' },
  { value: 'scheduled', label: 'Agendadas' },
  { value: 'draft', label: 'Rascunhos' },
];

export function Campaigns() {
  const [status, setStatus] = useState('');
  const { navigate } = useRouter();
  const { data, error, loading, reload } = useApi(`/campaigns${status ? `?status=${status}` : ''}`);

  return (
    <>
      <PageHeader
        title="Campanhas"
        description="Histórico completo de campanhas com status, audiência e métricas de entrega e clique."
        actions={<Button icon={Plus} onClick={() => navigate('/campaigns/new')}>Nova campanha</Button>}
      />
      <div className="mb-4">
        <Segmented label="Filtrar por status" value={status} onChange={setStatus} options={FILTERS} />
      </div>
      {error && <ErrorBox error={error} onRetry={reload} />}
      <Card>
        {loading && !data ? (
          <Loading />
        ) : !data?.length ? (
          <EmptyState icon={Megaphone} title="Nenhuma campanha aqui" description="Crie uma campanha para alcançar um segmento da sua base." action={<Button icon={Plus} onClick={() => navigate('/campaigns/new')}>Nova campanha</Button>} />
        ) : (
          <Table>
            <thead className="bg-slate-50/60">
              <tr>
                <Th>Campanha</Th><Th>Status</Th><Th>Segmento</Th><Th>Data</Th>
                <Th className="text-right">Enviadas</Th><Th className="text-right">Entrega</Th><Th className="text-right">CTR</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.map((c) => (
                <tr key={c.id} className="cursor-pointer hover:bg-slate-50" onClick={() => navigate(`/campaigns/${c.id}`)}>
                  <Td>
                    <Link to={`/campaigns/${c.id}`} className="font-medium text-slate-900 hover:text-indigo-600" onClick={(e) => e.stopPropagation()}>{c.name}</Link>
                    <p className="max-w-xs truncate text-xs text-slate-500">{c.title}</p>
                  </Td>
                  <Td><StatusBadge status={c.status} /></Td>
                  <Td className="text-slate-500">{c.segment_name ?? 'Toda a base'}</Td>
                  <Td className="whitespace-nowrap text-slate-500">
                    {c.status === 'scheduled' ? `Agendada · ${dateTime(c.scheduled_at)}` : dateTime(c.sent_at ?? c.created_at)}
                  </Td>
                  <Td className="text-right tabular-nums">{c.total ? num(c.sent) : '—'}</Td>
                  <Td className="text-right tabular-nums">{pct(c.deliveryRate)}</Td>
                  <Td className="text-right tabular-nums font-medium">{pct(c.clickRate)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
