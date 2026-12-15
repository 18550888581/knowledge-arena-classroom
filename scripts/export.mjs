// 用法: node scripts/export.mjs [输出目录]   —— 导出名单、题库、对局、逐题作答为 CSV，并附行数核对表
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, dbPath } from '../server/paths.mjs';
import { openDb } from '../server/db.mjs';
import { ensureDir, stamp } from './_common.mjs';

const out = ensureDir(path.resolve(process.argv[2] ?? path.join(ROOT, 'exports', stamp())));
const db = openDb(dbPath());
const esc = (v) => {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const tables = {
  students: 'SELECT student_id, class_id, student_no, name, active, created_at, updated_at FROM students ORDER BY student_no',
  questions: `SELECT q.question_id, qv.revision, q.subject_id, qv.type, qv.stem, qv.options_json, qv.correct_option_id, qv.explanation, qv.review_status, qv.enabled, qv.voided FROM question_versions qv JOIN questions q USING (question_id) ORDER BY q.question_id, qv.revision`,
  matches: 'SELECT match_id, mode, classification, status, arena_session_id, started_at, ended_at, duration_ms, rule_version, end_reason, winner_side FROM matches ORDER BY started_at',
  participants: 'SELECT match_id, side, student_id, selected_subject, hero_id, initial_hp, final_hp, result, max_streak FROM match_participants ORDER BY match_id, side',
  answers: 'SELECT answer_id, match_id, round_no, side, student_id, subject_id, question_id, revision, selected_option_id, correct_option_id, status, unanswered_reason, elapsed_ms, got_attack, answered_at FROM answer_records ORDER BY answered_at, answer_id'
};
const summary = {};
for (const [name, sql] of Object.entries(tables)) {
  const stmt = db.prepare(sql);
  const rows = stmt.all();
  const cols = stmt.columns().map((c) => c.name);
  fs.writeFileSync(path.join(out, `${name}.csv`), '\uFEFF' + [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\r\n') + '\r\n');
  summary[name] = rows.length;
}
fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify({ exportedAt: new Date().toISOString(), database: dbPath(), rows: summary }, null, 2));
db.close();
console.log(`已导出到 ${out}`);
console.table(summary);
