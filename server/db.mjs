import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { MIGRATIONS_DIR } from './paths.mjs';
import { ACTIVE_SUBJECTS, LEGACY_SUBJECTS } from './subjects.mjs';

import { DEFAULT_CLASS_ID, tx } from './store.mjs';
export { DEFAULT_CLASS_ID, tx };

export function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
  return db;
}

export function migrationFiles() {
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => /^\d+.*\.sql$/.test(f))
    .sort();
}

export function currentVersion(db) {
  const has = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get();
  if (!has) return 0;
  return db.prepare('SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations').get().v;
}

export function latestVersion() {
  const files = migrationFiles();
  return files.length ? parseInt(files[files.length - 1], 10) : 0;
}

/** 可重复执行：只应用尚未记录的迁移，每个迁移在事务内完成。 */
export function migrate(db) {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at INTEGER NOT NULL)');
  const applied = new Set(db.prepare('SELECT version FROM schema_migrations').all().map((r) => r.version));
  const done = [];
  for (const f of migrationFiles()) {
    const version = parseInt(f, 10);
    if (applied.has(version)) continue;
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8');
    tx(db, () => {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(version, f, Date.now());
    });
    done.push(f);
  }
  return done;
}

export function bootstrap(db) {
  const now = Date.now();
  db.prepare('INSERT OR IGNORE INTO classes (class_id, name, cohort, active, created_at) VALUES (?, ?, ?, 1, ?)').run(DEFAULT_CLASS_ID, '我的班级', '', now);
  const sub = db.prepare('INSERT OR IGNORE INTO subjects (subject_id, name, enabled) VALUES (?, ?, ?)');
  for (const { id, name } of ACTIVE_SUBJECTS) sub.run(id, name, 1);
  for (const { id, name } of LEGACY_SUBJECTS) sub.run(id, name, 0);
}

export function openAndPrepare(file) {
  const db = openDb(file);
  migrate(db);
  bootstrap(db);
  return db;
}

/** 启动时：上次未正常结束的对局标记为中断，不伪造输赢。 */
export function markInterrupted(db) {
  return db.prepare("UPDATE matches SET status = 'interrupted', settled = 1, ended_at = COALESCE(ended_at, ?), end_reason = 'interrupted' WHERE status = 'in_progress'").run(Date.now()).changes;
}
