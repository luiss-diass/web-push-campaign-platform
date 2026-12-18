import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

/** Carrega o .env da raiz (sem dependências) e monta a configuração tipada. */
export function loadConfig(overrides = {}) {
  const envFile = path.join(ROOT_DIR, '.env');
  if (!overrides.skipEnvFile && fs.existsSync(envFile)) process.loadEnvFile(envFile);
  const env = process.env;
  const bool = (v, d) => (v === undefined || v === '' ? d : ['1', 'true', 'yes'].includes(String(v).toLowerCase()));
  const config = {
    port: Number(env.PORT || 3000),
    databasePath: path.resolve(ROOT_DIR, env.DATABASE_PATH || './data/app.db'),
    demoMode: bool(env.DEMO_MODE, true),
    pushDryRun: bool(env.PUSH_DRY_RUN, false),
    adminEmail: env.ADMIN_EMAIL || 'admin@demo.local',
    adminPassword: env.ADMIN_PASSWORD || '',
    sessionSecret: env.SESSION_SECRET || '',
    eventsApiKey: env.EVENTS_API_KEY || '',
    vapid: {
      publicKey: env.VAPID_PUBLIC_KEY || '',
      privateKey: env.VAPID_PRIVATE_KEY || '',
      subject: env.VAPID_SUBJECT || 'mailto:admin@demo.local',
    },
    corsOrigins: (env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
    webDistDir: path.join(ROOT_DIR, 'apps/web/dist'),
    schedulerIntervalMs: 5000,
    ...overrides,
  };
  return config;
}

export function assertConfig(config) {
  const missing = [];
  if (!config.adminPassword) missing.push('ADMIN_PASSWORD');
  if (!config.sessionSecret || config.sessionSecret.length < 32) missing.push('SESSION_SECRET (>= 32 caracteres)');
  if (!config.vapid.publicKey || !config.vapid.privateKey) missing.push('VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY');
  if (missing.length) {
    throw new Error(`Configuração incompleta: ${missing.join(', ')}. Rode "npm run setup".`);
  }
}
