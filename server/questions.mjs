import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { tx } from './db.mjs';
import { QUESTIONS_DIR } from './paths.mjs';
import { ACTIVE_SUBJECT_IDS, SUBJECT_IDS } from './subjects.mjs';

export const TYPES = ['single_choice', 'true_false'];
export const REVIEW_STATUSES = ['draft', 'agent_verified', 'teacher_approved'];

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_\-.]*$/;
const CALC_HINT = /(计算|求出|求得|求.{0,6}(大小|多少|值)|多少(米|秒|牛|焦|瓦|伏|安|欧|千克|kg|m|s)|代入|列式|列方程)/;

/** 校验题目列表，返回 { errors, warnings }。errors 非空则不得导入。 */
export function validateQuestions(list, { expect } = {}) {
  const errors = [];
  const warnings = [];
  const err = (q, msg) => errors.push(`${q?.id ?? '(无ID)'}: ${msg}`);
  const warn = (q, msg) => warnings.push(`${q?.id ?? '(无ID)'}: ${msg}`);
  const ids = new Set();
  const stems = new Map();
  if (!Array.isArray(list) || !list.length) return { errors: ['题库应为非空题目数组'], warnings };
  for (const q of list) {
    if (!q || typeof q !== 'object') {
      errors.push('存在非对象题目');
      continue;
    }
    if (typeof q.id !== 'string' || !ID_RE.test(q.id)) err(q, 'id 缺失或格式非法');
    else if (ids.has(`${q.id}@${q.revision ?? 1}`)) err(q, 'id+revision 重复');
    else ids.add(`${q.id}@${q.revision ?? 1}`);
    if (!Number.isInteger(q.revision ?? 1) || (q.revision ?? 1) < 1) err(q, 'revision 必须为正整数');
    if (!SUBJECT_IDS.includes(q.subject_id)) err(q, `subject_id 非法: ${q.subject_id}`);
    if (!TYPES.includes(q.type)) err(q, `type 非法: ${q.type}`);
    if (!q.stem || typeof q.stem !== 'string' || !q.stem.trim()) err(q, '题干为空');
    if (!q.explanation || typeof q.explanation !== 'string' || !q.explanation.trim()) err(q, '解析为空');
    if (!REVIEW_STATUSES.includes(q.review_status)) err(q, `review_status 非法: ${q.review_status}`);
    if (typeof q.enabled !== 'boolean') err(q, 'enabled 必须为布尔值');
    if (!q.source || !q.source.description || !String(q.source.description).trim()) err(q, '缺少 source.description（知识来源）');
    if (!Array.isArray(q.knowledge_point_ids) || !q.knowledge_point_ids.length || q.knowledge_point_ids.some(k => typeof k !== 'string' || !k.trim())) err(q, '缺少有效的 knowledge_point_ids');

    const opts = Array.isArray(q.options) ? q.options : [];
    const want = q.type === 'true_false' ? 2 : 4;
    if (opts.length !== want) err(q, `选项数量应为 ${want}，实际 ${opts.length}`);
    const optIds = new Set(opts.map((o) => o?.id));
    const optTexts = new Set(opts.map((o) => String(o?.text ?? '').trim()));
    if (optIds.size !== opts.length) err(q, '选项 id 重复');
    if (optTexts.size !== opts.length) err(q, '选项文本重复');
    if (opts.some(o => typeof o?.id !== 'string' || !o.id.trim())) err(q, '缺少选项 id');
    if (opts.some(o => typeof o?.text !== 'string' || !o.text.trim())) err(q, '存在空选项');
    if (!optIds.has(q.correct_option_id)) err(q, 'correct_option_id 不在选项中');

    if (q.type === 'true_false' && opts.map(o => o?.text).join('|') !== '正确|错误') err(q, '判断题选项应为「正确」「错误」');
    if (q.subject_id === 'physics' && CALC_HINT.test(q.stem)) warn(q, '物理题干含疑似计算措辞，请人工确认');
    if (String(q.stem).length > 90) warn(q, `题干偏长（${String(q.stem).length} 字），12 秒内可能读不完`);

    const key = `${q.subject_id}|${String(q.stem).trim()}|${opts.find((o) => o?.id === q.correct_option_id)?.text}`;
    if (stems.has(key)) warn(q, `与 ${stems.get(key)} 题干与答案完全相同`);
    else stems.set(key, q.id);
  }
  if (expect) {
    for (const [sid, n] of Object.entries(expect)) {
      const c = list.filter((q) => q.subject_id === sid && q.enabled).length;
      if (c !== n) warnings.push(`学科 ${sid} 启用题目 ${c} 道，目标 ${n} 道`);
    }
  }
  return { errors, warnings };
}

export const questionContentHash = (q) =>
  crypto
    .createHash('sha1')
    .update(JSON.stringify([q.type, q.stem, q.options, q.correct_option_id, q.explanation, q.subject_id]))
    .digest('hex');

const rowToQuestionContent = (r) => ({
  type: r.type,
  stem: r.stem,
  options: JSON.parse(r.options_json),
  correct_option_id: r.correct_option_id,
  explanation: r.explanation,
  subject_id: r.subject_id
});

/**
 * 导入题库。同一 id+revision 内容相同则仅更新审核/启用状态；内容不同必须提升 revision。
 * 全部在一个事务内完成，失败则整体回滚，原题库不受影响。
 */
export function importQuestions(db, list, { commit = true, startup = false, classroom = false } = {}) {
  const { errors, warnings } = validateQuestions(list);
  const report = { total: list?.length ?? 0, inserted: 0, updated: 0, unchanged: 0, newRevisions: 0, errors, warnings, conflicts: [] };
  if (classroom && !errors.length) {
    const ids = new Set();
    for (const q of list) {
      if (!q.id.startsWith('LOCAL-') || q.id.length < 7) errors.push(`${q.id} 需使用 LOCAL- 开头的独立题号`);
      if (ids.has(q.id)) errors.push(`${q.id} 在本次题库中重复`);
      ids.add(q.id);
      if (!ACTIVE_SUBJECT_IDS.includes(q.subject_id)) errors.push(`${q.id} 请使用当前科目`);
      if (q.review_status === 'draft' && q.enabled) errors.push(`${q.id} 草稿不能启用`);
    }
    if (!list.some(q => q.enabled)) errors.push('没有可用题，保留原出题范围');
  }
  if (errors.length) return report;
  const now = Date.now();
  const getVer = db.prepare(
    'SELECT qv.*, q.subject_id FROM question_versions qv JOIN questions q USING (question_id) WHERE qv.question_id = ? AND qv.revision = ?'
  );
  const hasQ = db.prepare('SELECT subject_id FROM questions WHERE question_id = ?');
  const latest = db.prepare('SELECT revision, enabled FROM question_versions WHERE question_id = ? ORDER BY revision DESC LIMIT 1');
  const insQ = db.prepare('INSERT INTO questions (question_id, subject_id, created_at) VALUES (?, ?, ?)');
  const insV = db.prepare(
    `INSERT INTO question_versions (question_id, revision, type, difficulty, stem, options_json, correct_option_id, explanation, curriculum_json, source_json, review_status, enabled, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const updV = db.prepare('UPDATE question_versions SET review_status = ?, enabled = ?, source_json = ?, curriculum_json = ? WHERE question_id = ? AND revision = ?');
  const insKp = db.prepare('INSERT OR IGNORE INTO knowledge_points (knowledge_point_id, subject_id, name, source) VALUES (?, ?, NULL, NULL)');
  const insQkp = db.prepare('INSERT OR IGNORE INTO question_knowledge_points (question_id, revision, knowledge_point_id) VALUES (?, ?, ?)');

  const run = () => {
    for (const q of list) {
      const rev = q.revision ?? 1;
      const current = latest.get(q.id);
      if (classroom && current && (current.revision > rev || hasQ.get(q.id).subject_id !== q.subject_id)) {
        report.conflicts.push(`${q.id} 不能回退版本或更改学科，请检查题号`);
        continue;
      }
      if (startup && current && current.revision > rev) {
        report.unchanged += 1;
        continue;
      }
      const existing = getVer.get(q.id, rev);
      if (existing) {
        if (questionContentHash(rowToQuestionContent(existing)) !== questionContentHash(q)) {
          report.conflicts.push(`${q.id}@${rev}: 内容与已存在版本不同，请提升 revision`);
          continue;
        }
        const same =
          existing.review_status === q.review_status &&
          !!existing.enabled === q.enabled &&
          existing.source_json === JSON.stringify(q.source ?? null) &&
          existing.curriculum_json === JSON.stringify(q.curriculum ?? null);
        if (same || startup) report.unchanged += 1;
        else {
          updV.run(q.review_status, q.enabled ? 1 : 0, JSON.stringify(q.source ?? null), JSON.stringify(q.curriculum ?? null), q.id, rev);
          report.updated += 1;
        }
        continue;
      }
      if (!hasQ.get(q.id)) insQ.run(q.id, q.subject_id, now);
      else if (current && current.revision >= rev) {
        report.conflicts.push(`${q.id}@${rev}: 已存在更高版本，不能回退`);
        continue;
      } else report.newRevisions += 1;
      const enabled = q.enabled && (!startup || current?.enabled !== 0);
      insV.run(q.id, rev, q.type, q.difficulty ?? 'basic', q.stem, JSON.stringify(q.options), q.correct_option_id, q.explanation, JSON.stringify(q.curriculum ?? null), JSON.stringify(q.source ?? null), q.review_status, enabled ? 1 : 0, now);
      for (const kp of q.knowledge_point_ids) {
        insKp.run(kp, q.subject_id);
        insQkp.run(q.id, rev, kp);
      }
      report.inserted += 1;
    }
    if (report.conflicts.length) throw Object.assign(new Error('conflict'), { report });
    if (classroom) {
      db.exec('DELETE FROM classroom_selection');
      const select = db.prepare('INSERT INTO classroom_selection VALUES (?)');
      for (const q of list) if (q.enabled) select.run(q.id);
      const count = db.prepare(`SELECT COUNT(*) AS n FROM classroom_selection c JOIN question_versions v USING (question_id)
        WHERE v.revision = (SELECT MAX(revision) FROM question_versions WHERE question_id = c.question_id)
          AND v.enabled = 1 AND v.voided = 0 AND v.review_status <> 'draft'`).get().n;
      if (count !== list.filter(q => q.enabled).length) {
        report.conflicts.push('出题范围包含已作废或不可用的题，未切换');
        throw Object.assign(new Error('conflict'), { report });
      }
      report.selected = count;
    }
    if (!commit) throw Object.assign(new Error('preview'), { preview: true });
  };
  try {
    tx(db, run);
  } catch (e) {
    if (!e.report && !e.preview) throw e;
  }
  if (report.conflicts.length) {
    report.inserted = report.updated = report.newRevisions = 0;
  }
  report.committed = commit && !report.conflicts.length;
  return report;
}

export function loadQuestionFiles(dir = QUESTIONS_DIR) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json') && x !== 'differences.json').sort()) {
    const data = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    out.push(...(Array.isArray(data) ? data : data.questions));
  }
  return out;
}

export { listPlayableQuestions } from './store.mjs';

export function questionCounts(db) {
  return db
    .prepare(
      `SELECT q.subject_id AS subject, qv.review_status AS status, qv.enabled AS enabled, COUNT(*) AS n
       FROM question_versions qv JOIN questions q USING (question_id)
       JOIN classroom_questions USING (question_id)
       WHERE qv.revision = (SELECT MAX(revision) FROM question_versions x WHERE x.question_id = qv.question_id)
       GROUP BY 1, 2, 3 ORDER BY 1, 2`
    )
    .all();
}

export function syncBundledQuestions(db, dir = QUESTIONS_DIR) {
  const list = loadQuestionFiles(dir);
  if (!list.length) return null;
  return importQuestions(db, list, { startup: true });
}
