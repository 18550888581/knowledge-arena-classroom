import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const RUNTIME_DIR = process.env.ARENA_RUNTIME_DIR ? path.resolve(process.env.ARENA_RUNTIME_DIR) : path.join(ROOT, 'runtime-data');
export const BACKUP_DIR = path.join(RUNTIME_DIR, 'backups');
export const MIGRATIONS_DIR = path.join(ROOT, 'migrations');
export const QUESTIONS_DIR = path.join(ROOT, 'content', 'questions');

export function dbPath() {
  if (process.env.ARENA_DB) return path.resolve(process.env.ARENA_DB);
  const env = process.env.ARENA_ENV;
  return path.join(RUNTIME_DIR, env === 'dev' ? 'dev.sqlite' : env === 'test' ? 'test.sqlite' : 'arena.sqlite');
}
