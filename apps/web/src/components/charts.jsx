import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { num, pct, shortDate } from '../lib/format.js';

// Paleta categórica validada (skill dataviz): slot 1 azul, slot 2 laranja. Um gráfico por medida (sem eixo duplo).
const SERIES_1 = '#257de0';
const SERIES_2 = '#f47230';
const AXIS = { fontSize: 11, fill: '#64748b' };

function TooltipBox({ active, payload, label, rows }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="rounded-lg bg-slate-900 px-3 py-2 text-xs text-white shadow-lg">
      <p className="mb-1 font-medium">{shortDate(label + 'T12:00:00')}</p>
      {rows(d).map(([k, v]) => (
        <p key={k} className="flex justify-between gap-4 text-slate-300">
          <span>{k}</span>
          <span className="font-medium text-white tabular-nums">{v}</span>
        </p>
      ))}
    </div>
  );
}

const tick = (d) => shortDate(d + 'T12:00:00');

export function SentChart({ data }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }} barCategoryGap={2}>
        <CartesianGrid vertical={false} stroke="#e2e8f0" />
        <XAxis dataKey="day" tickFormatter={tick} tick={AXIS} axisLine={false} tickLine={false} minTickGap={24} />
        <YAxis tick={AXIS} axisLine={false} tickLine={false} allowDecimals={false} width={48} />
        <Tooltip cursor={{ fill: '#f1f5f9' }} content={<TooltipBox rows={(d) => [['Enviadas', num(d.sent)], ['Falhas/expiradas', num(d.failed)], ['Cliques', num(d.clicked)]]} />} />
        <Bar dataKey="sent" name="Enviadas" fill={SERIES_1} radius={[4, 4, 0, 0]} maxBarSize={28} animationDuration={500} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function CtrChart({ data }) {
  const rows = data.map((d) => ({ ...d, ctr: d.sent ? d.clicked / d.sent : null }));
  return (
    <ResponsiveContainer width="100%" height={240}>
      <LineChart data={rows} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="#e2e8f0" />
        <XAxis dataKey="day" tickFormatter={tick} tick={AXIS} axisLine={false} tickLine={false} minTickGap={24} />
        <YAxis tick={AXIS} axisLine={false} tickLine={false} tickFormatter={(v) => `${Math.round(v * 100)}%`} width={48} />
        <Tooltip cursor={{ stroke: '#94a3b8', strokeDasharray: '3 3' }} content={<TooltipBox rows={(d) => [['CTR', pct(d.ctr)], ['Cliques', num(d.clicked)], ['Enviadas', num(d.sent)]]} />} />
        <Line type="monotone" dataKey="ctr" stroke={SERIES_2} strokeWidth={2} dot={false} activeDot={{ r: 5, strokeWidth: 2, stroke: '#fff' }} connectNulls animationDuration={500} />
      </LineChart>
    </ResponsiveContainer>
  );
}

export function ClickLatencyChart({ data }) {
  return (
    <ResponsiveContainer width="100%" height={200}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="#e2e8f0" />
        <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} />
        <YAxis tick={AXIS} axisLine={false} tickLine={false} allowDecimals={false} width={48} />
        <Tooltip cursor={{ fill: '#f1f5f9' }} formatter={(v) => [num(v), 'Cliques']} contentStyle={{ borderRadius: 8, fontSize: 12 }} />
        <Bar dataKey="clicks" fill={SERIES_1} radius={[4, 4, 0, 0]} maxBarSize={48} animationDuration={500} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Funil enviadas → exibidas → clicadas em barras HTML (rótulo direto + valor; sem depender de cor). */
export function Funnel({ stats }) {
  const steps = [
    ['Tentativas', stats.sent + stats.failed + stats.expired],
    ['Aceitas pelo serviço de push', stats.sent],
    ['Exibidas', stats.shown],
    ['Clicadas (interação)', stats.clicked],
  ];
  const max = Math.max(steps[0][1], 1);
  return (
    <div className="space-y-3">
      {steps.map(([label, value], i) => (
        <div key={label}>
          <div className="mb-1 flex justify-between text-xs">
            <span className="font-medium text-slate-600">{label}</span>
            <span className="tabular-nums text-slate-900">
              {num(value)} {i > 0 && <span className="text-slate-400">· {pct(steps[0][1] ? value / steps[0][1] : null)}</span>}
            </span>
          </div>
          <div className="h-2.5 rounded-full bg-slate-100">
            <div className="h-2.5 rounded-full bg-[#257de0]" style={{ width: `${(value / max) * 100}%`, opacity: 1 - i * 0.18 }} />
          </div>
        </div>
      ))}
      <p className="pt-1 text-[11px] leading-relaxed text-slate-400">Aceita: o serviço de push do navegador confirmou o recebimento. Exibida: o service worker mostrou a notificação. Clicada: a pessoa abriu a notificação. Dados simulados seguem as mesmas definições.</p>
    </div>
  );
}
