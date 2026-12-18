import { useCallback, useEffect, useState } from 'react';
import { Layout } from './components/Layout.jsx';
import { Loading, ToastProvider } from './components/ui.jsx';
import { api } from './lib/api.js';
import { MetaContext } from './lib/meta.js';
import { matchPath, RouterProvider, useRouter } from './lib/router.jsx';
import { Automations } from './pages/Automations.jsx';
import { CampaignDetail } from './pages/CampaignDetail.jsx';
import { CampaignEditor } from './pages/CampaignEditor.jsx';
import { Campaigns } from './pages/Campaigns.jsx';
import { Contacts } from './pages/Contacts.jsx';
import { Devices } from './pages/Devices.jsx';
import { Events } from './pages/Events.jsx';
import { Login } from './pages/Login.jsx';
import { Overview } from './pages/Overview.jsx';
import { Segments } from './pages/Segments.jsx';

const ROUTES = [
  ['/', Overview],
  ['/campaigns', Campaigns],
  ['/campaigns/new', CampaignEditor],
  ['/campaigns/:id/edit', CampaignEditor],
  ['/campaigns/:id', CampaignDetail],
  ['/segments', Segments],
  ['/contacts', Contacts],
  ['/automations', Automations],
  ['/events', Events],
  ['/devices', Devices],
];

function Routes() {
  const { path } = useRouter();
  for (const [pattern, Page] of ROUTES) {
    const params = matchPath(pattern, path);
    if (params) return <Page key={path} params={params} />;
  }
  return <p className="py-20 text-center text-slate-500">Página não encontrada.</p>;
}

function Shell() {
  const [user, setUser] = useState(undefined);
  const [meta, setMeta] = useState(null);
  const loadMeta = useCallback(() => api('/meta').then(setMeta), []);

  useEffect(() => {
    api('/auth/me').then(setUser).catch(() => setUser(null));
    const expired = () => setUser(null);
    window.addEventListener('auth:expired', expired);
    return () => window.removeEventListener('auth:expired', expired);
  }, []);
  useEffect(() => {
    if (user) loadMeta().catch(() => {});
  }, [user, loadMeta]);

  if (user === undefined) return <Loading />;
  if (!user) return <Login onLogin={setUser} />;
  if (!meta) return <Loading label="Carregando workspace…" />;

  const logout = async () => {
    await api('/auth/logout', { method: 'POST' });
    setUser(null);
  };
  return (
    <MetaContext.Provider value={{ ...meta, reloadMeta: loadMeta }}>
      <Layout meta={meta} user={user} onLogout={logout}>
        <Routes />
      </Layout>
    </MetaContext.Provider>
  );
}

export function App() {
  return (
    <RouterProvider>
      <ToastProvider>
        <Shell />
      </ToastProvider>
    </RouterProvider>
  );
}
