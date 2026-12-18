// Auditoria de segredos com Gitleaks sobre exatamente o conjunto de arquivos que seria publicado
// (respeita .gitignore: sem node_modules, dist, data, .env). Saída sempre com valores redigidos.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'wpc-scan-'));
try {
  // Usa um repositório git temporário apenas para aplicar as regras do .gitignore (nada é commitado no projeto).
  execFileSync('git', ['init', '-q', staging]);
  execFileSync('rsync', ['-a', '--exclude', '.git', '--exclude', 'node_modules', `${root}/`, `${staging}/`]);
  const files = execFileSync('git', ['-C', staging, 'ls-files', '--others', '--exclude-standard'], { encoding: 'utf8' }).trim().split('\n');
  const publishable = path.join(staging, '_publishable');
  for (const f of files) {
    fs.mkdirSync(path.dirname(path.join(publishable, f)), { recursive: true });
    fs.copyFileSync(path.join(staging, f), path.join(publishable, f));
  }
  console.log(`Arquivos publicáveis analisados: ${files.length}`);
  const r = spawnSync('gitleaks', ['dir', publishable, '--redact', '--no-banner', '--exit-code', '1'], { stdio: 'inherit' });
  if (r.error) throw new Error('gitleaks não encontrado (brew install gitleaks)');
  process.exitCode = r.status;
} finally {
  fs.rmSync(staging, { recursive: true, force: true });
}
