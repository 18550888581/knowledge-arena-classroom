import { DatabaseSync } from 'node:sqlite';
import { latestVersion } from '../server/db.mjs';

export function inspectDb(file) {
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    const integrity = db.prepare('PRAGMA integrity_check').get().integrity_check;
    if (integrity !== 'ok') return { ok: false, problem: `完整性检查失败: ${integrity}` };
    const has = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get();
    if (!has) return { ok: false, problem: '不是知识峡谷数据库（缺少 schema_migrations）' };
    const version = db.prepare('SELECT COALESCE(MAX(version),0) AS v FROM schema_migrations').get().v;
    if (version > latestVersion()) return { ok: false, problem: `备份版本 ${version} 高于当前程序支持的 ${latestVersion()}，请先升级程序` };
    const n = (t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
    return { ok: true, version, counts: { students: n('students'), matches: n('matches'), answers: n('answer_records'), questions: n('question_versions') } };
  } catch (e) {
    return { ok: false, problem: e.message };
  } finally {
    db?.close();
  }
}
