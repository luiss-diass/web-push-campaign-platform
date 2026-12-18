import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const schema = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'schema.sql'), 'utf8');

export function openDatabase(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 3000;');
  db.exec(schema);
  migrate(db);
  return db;
}

/** Migrações aditivas para bancos criados por versões anteriores. */
function migrate(db) {
  const cols = db.prepare('PRAGMA table_info(tags)').all().map((c) => c.name);
  if (!cols.includes('is_public')) {
    db.exec("ALTER TABLE tags ADD COLUMN is_public INTEGER NOT NULL DEFAULT 0");
    db.exec("UPDATE tags SET is_public = 1 WHERE name IN ('eletronicos','moda','casa','esportes','beleza','ofertas')");
  }
}

/** Executa fn dentro de uma transação (rollback em caso de erro). */
export function transaction(db, fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
