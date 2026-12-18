import { useCallback, useEffect, useState } from 'react';

export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/v1${path}`, {
    method,
    credentials: 'same-origin',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth/')) window.dispatchEvent(new Event('auth:expired'));
    const detail = data.details?.map((d) => `${d.path ? d.path + ': ' : ''}${d.message}`).join(' · ');
    throw new ApiError(res.status, detail ? `${data.error}: ${detail}` : data.error || `Erro ${res.status}`, data.details);
  }
  return data;
}

/** Busca dados com estados de carregamento/erro e função reload. */
export function useApi(path) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const load = useCallback(async () => {
    if (!path) return;
    setState((s) => ({ ...s, loading: true }));
    try {
      setState({ data: await api(path), error: null, loading: false });
    } catch (error) {
      setState((s) => ({ ...s, error, loading: false }));
    }
  }, [path]);
  useEffect(() => {
    load();
  }, [load]);
  return { ...state, reload: load, setData: (data) => setState((s) => ({ ...s, data })) };
}

/** Converte os detalhes de validação da API em { campo: mensagem } para exibir junto aos inputs. */
export function fieldErrors(err) {
  return Object.fromEntries((err?.details ?? []).map((d) => [d.path.split('.')[0] || '_', d.message]));
}
