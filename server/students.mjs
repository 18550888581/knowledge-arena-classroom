import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_CLASS_ID, tx } from './db.mjs';

const HEADERS = {
  no: ['学号', 'student_no', 'no', 'id_no'],
  name: ['姓名', 'name'],
  id: ['学生id', 'student_id', 'studentid'],
  status: ['状态', 'status', 'active']
};
const INACTIVE = new Set(['停用', '离班', 'inactive', '0', 'false', 'no']);

const norm = (v) => (v === null || v === undefined ? '' : String(v).trim());

/** 解析表格行（二维数组，首行为表头）。学号一律作为文本，保留前导零。 */
export function parseRoster(rows) {
  const issues = [];
  if (!rows.length) return { records: [], errors: ['文件为空'], warnings: [] };
  const head = rows[0].map((h) => norm(h).toLowerCase());
  const col = (key) => head.findIndex((h) => HEADERS[key].includes(h));
  const iNo = col('no');
  const iName = col('name');
  if (iNo < 0 || iName < 0) return { records: [], errors: ['缺少「学号」或「姓名」列'], warnings: [] };
  const iId = col('id');
  const iStatus = col('status');
  const records = [];
  const warnings = [];
  const seenNo = new Map();
  const seenSig = new Set();
  rows.slice(1).forEach((r, k) => {
    const line = k + 2;
    if (r.every((c) => norm(c) === '')) return;
    if (typeof r[iNo] === 'number') warnings.push(`第 ${line} 行：学号是数字格式，前导零可能已丢失，建议把学号列设为文本`);
    const no = norm(r[iNo]);
    const name = norm(r[iName]);
    if (!no) issues.push(`第 ${line} 行：学号为空`);
    if (!name) issues.push(`第 ${line} 行：姓名为空`);
    if (no && seenNo.has(no)) issues.push(`第 ${line} 行：学号与第 ${seenNo.get(no)} 行重复`);
    else if (no) seenNo.set(no, line);
    if (no && name) {
      const sig = `${no}|${name}`;
      if (seenSig.has(sig)) issues.push(`第 ${line} 行：与前面记录完全相同`);
      seenSig.add(sig);
    }
    const active = iStatus >= 0 ? !INACTIVE.has(norm(r[iStatus]).toLowerCase()) : true;
    records.push({ line, no, name, id: iId >= 0 ? norm(r[iId]) || null : null, active });
  });
  if (!records.length) issues.push('名单没有学生记录');
  return { records, errors: issues, warnings };
}

export async function readRosterFile(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.csv') {
    const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    return parseCsv(text);
  }
  if (ext === '.xlsx') {
    const { default: readXlsx } = await import('read-excel-file/node');
    const sheets = await readXlsx(file);
    const rows = Array.isArray(sheets) && sheets[0]?.data ? sheets[0].data : sheets;
    return rows;
  }
  throw new Error('仅支持 .csv / .xlsx');
}

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') {
      row.push(cur);
      cur = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cur);
      cur = '';
      rows.push(row);
      row = [];
    } else cur += c;
  }
  if (cur !== '' || row.length) {
    row.push(cur);
    rows.push(row);
  }
  return rows;
}

/**
 * 对比数据库生成导入计划。匹配顺序：学生ID → 班级内学号。
 * 改名只更新姓名，不新建档案；名单中缺席的在读学生仅在 deactivateMissing 时停用。
 */
export function planRosterImport(db, records, { classId = DEFAULT_CLASS_ID, deactivateMissing = false } = {}) {
  const existing = db.prepare('SELECT * FROM students WHERE class_id = ?').all(classId);
  const byId = new Map(existing.map((s) => [s.student_id, s]));
  const byNo = new Map(existing.map((s) => [s.student_no, s]));
  const plan = { create: [], rename: [], reactivate: [], deactivate: [], unchanged: [], conflicts: [] };
  const touched = new Set();
  for (const r of records) {
    let hit = r.id ? byId.get(r.id) : undefined;
    if (r.id && !hit) {
      plan.conflicts.push(`第 ${r.line} 行：学生ID 不存在`);
      continue;
    }
    if (!hit) hit = byNo.get(r.no);
    if (hit && r.id) {
      const clash = byNo.get(r.no);
      if (clash && clash.student_id !== hit.student_id) {
        plan.conflicts.push(`第 ${r.line} 行：学号已属于另一名学生`);
        continue;
      }
    }
    if (!hit) {
      plan.create.push(r);
      continue;
    }
    if (touched.has(hit.student_id)) {
      plan.conflicts.push(`第 ${r.line} 行：多行匹配到同一名学生`);
      continue;
    }
    touched.add(hit.student_id);
    const changed = hit.name !== r.name || hit.student_no !== r.no;
    const toggled = (!r.active && hit.active) || (r.active && !hit.active);
    if (!r.active && hit.active) plan.deactivate.push({ ...r, student_id: hit.student_id });
    if (r.active && !hit.active) plan.reactivate.push({ ...r, student_id: hit.student_id });
    if (changed) plan.rename.push({ ...r, student_id: hit.student_id, oldName: hit.name, oldNo: hit.student_no });
    if (!changed && !toggled) plan.unchanged.push(r);
  }
  plan.missing = existing.filter((s) => s.active && !touched.has(s.student_id)).map((s) => ({ student_id: s.student_id, no: s.student_no, name: s.name }));
  if (deactivateMissing) for (const m of plan.missing) plan.deactivate.push({ ...m, student_id: m.student_id });
  return plan;
}

export function applyRosterPlan(db, plan, { classId = DEFAULT_CLASS_ID } = {}) {
  const now = Date.now();
  tx(db, () => {
    const ins = db.prepare('INSERT INTO students (student_id, class_id, student_no, name, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
    for (const r of plan.create) ins.run(r.id ?? `stu_${crypto.randomUUID()}`, classId, r.no, r.name, r.active ? 1 : 0, now, now);
    const upd = db.prepare('UPDATE students SET student_no = ?, name = ?, updated_at = ? WHERE student_id = ?');
    for (const r of plan.rename) upd.run(r.no, r.name, now, r.student_id);
    const setActive = db.prepare('UPDATE students SET active = ?, updated_at = ? WHERE student_id = ?');
    for (const r of plan.reactivate) setActive.run(1, now, r.student_id);
    for (const r of plan.deactivate) setActive.run(0, now, r.student_id);
  });
}

export { listStudents } from './store.mjs';

/** 仅用于测试库：灌入明确标注的测试学生。 */
export function seedTestStudents(db, n = 36) {
  const surnames = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'];
  const records = Array.from({ length: n }, (_, i) => ({
    line: i + 2,
    no: String(i + 1).padStart(2, '0'),
    name: `测试${surnames[i % 10]}${String(i + 1).padStart(2, '0')}`,
    id: null,
    active: true
  }));
  const plan = planRosterImport(db, records);
  applyRosterPlan(db, plan);
  return plan.create.length;
}
