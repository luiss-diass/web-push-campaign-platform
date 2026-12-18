import { createContext, useContext } from 'react';

export const MetaContext = createContext(null);
export const useMeta = () => useContext(MetaContext);

export const PLAN_LABEL = { free: 'Free', plus: 'Plus', premium: 'Premium' };
export const SOURCE_OPTIONS = [
  { value: 'all', label: 'Todos' },
  { value: 'real', label: 'Reais' },
  { value: 'simulated', label: 'Simulados' },
];
