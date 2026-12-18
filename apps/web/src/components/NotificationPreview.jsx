import { Bell } from 'lucide-react';

/** Pré-visualização de como a notificação aparece no sistema operacional. */
export function NotificationPreview({ title, body, url, sampleName = 'Ana Ribeiro' }) {
  const first = sampleName.split(' ')[0];
  const fill = (s) => (s || '').replace(/\{\{\s*first_name\s*\}\}/g, first).replace(/\{\{\s*name\s*\}\}/g, sampleName).replace(/\{\{\s*payload\.(\w+)\s*\}\}/g, '‹$1›').replace(/\{\{\s*\w+\s*\}\}/g, '');
  return (
    <div className="rounded-2xl bg-gradient-to-br from-slate-700 via-slate-800 to-slate-900 p-4">
      <p className="mb-3 text-center text-[11px] font-medium text-slate-400">Pré-visualização · desktop</p>
      <div className="rounded-xl bg-white/95 p-3 shadow-lg backdrop-blur">
        <div className="flex items-start gap-3">
          <img src="/icon.svg" alt="" className="size-10 rounded-lg" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-sm font-semibold text-slate-900">{fill(title) || 'Título da notificação'}</p>
              <span className="shrink-0 text-[10px] text-slate-400">agora</span>
            </div>
            <p className="mt-0.5 line-clamp-3 text-sm text-slate-600">{fill(body) || 'Mensagem que o usuário vai ler.'}</p>
            <p className="mt-1 flex items-center gap-1 truncate text-[11px] text-slate-400">
              <Bell className="size-3" /> localhost {url ? `· ${url}` : ''}
            </p>
          </div>
        </div>
      </div>
      <p className="mt-3 text-center text-[11px] text-slate-400">Personalização exibida com contato de exemplo “{sampleName}”.</p>
    </div>
  );
}
