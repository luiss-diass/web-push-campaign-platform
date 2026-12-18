// Cria o .env local a partir do .env.example, gerando chaves VAPID e segredos aleatórios.
// Nunca imprime valores secretos. Se o .env já existir, apenas completa variáveis vazias.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'apps/api/package.json'));
const webpush = require('web-push');

const envPath = path.join(root, '.env');
const source = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : fs.readFileSync(path.join(root, '.env.example'), 'utf8');
const vapid = webpush.generateVAPIDKeys();
const generated = {
  ADMIN_PASSWORD: 'demo-' + crypto.randomBytes(4).toString('hex'),
  SESSION_SECRET: crypto.randomBytes(48).toString('base64url'),
  EVENTS_API_KEY: 'evk_' + crypto.randomBytes(24).toString('base64url'),
  VAPID_PUBLIC_KEY: vapid.publicKey,
  VAPID_PRIVATE_KEY: vapid.privateKey,
};
const filled = [];
const out = source.replace(/^([A-Z_]+)=(.*)$/gm, (line, key, value) => {
  if (value.trim() === '' && generated[key]) {
    filled.push(key);
    return `${key}=${generated[key]}`;
  }
  return line;
});
fs.writeFileSync(envPath, out, { mode: 0o600 });
console.log(filled.length ? `.env atualizado. Variáveis geradas: ${filled.join(', ')}` : '.env já estava completo.');
console.log('A senha do painel está em ADMIN_PASSWORD no arquivo .env (uso local).');
