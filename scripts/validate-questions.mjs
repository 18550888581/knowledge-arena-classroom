// 用法: node scripts/validate-questions.mjs [目录或文件]   默认 content/questions
import fs from 'node:fs';
import { loadQuestionFiles, validateQuestions } from '../server/questions.mjs';
import { QUESTIONS_DIR } from '../server/paths.mjs';
import { BUNDLED_SUBJECT_IDS } from '../server/subjects.mjs';

const target = process.argv[2] ?? QUESTIONS_DIR;
const list = fs.statSync(target).isDirectory() ? loadQuestionFiles(target) : (() => { const d = JSON.parse(fs.readFileSync(target, 'utf8').replace(/^\uFEFF/, '')); return Array.isArray(d) ? d : d?.questions; })();
const { errors, warnings } = validateQuestions(list);
if (errors.length) {
  errors.forEach(e => console.error('错误:', e));
  process.exit(1);
}
if (!process.argv[2]) {
  const playableIds = new Set(list.filter((q) => q.enabled).map((q) => q.subject_id));
  for (const subject of BUNDLED_SUBJECT_IDS) {
    const active = list.filter((q) => q.subject_id === subject && q.enabled);
    if (!active.length) errors.push(`${subject} 缺少启用题目`);
    if (active.some((q) => q.review_status === 'draft')) errors.push(`${subject} 含未审核的启用题目`);
    playableIds.delete(subject);
  }
  if (playableIds.size) errors.push('正式题库含额外的启用科目：' + [...playableIds].join('、'));
}
const tally = {};
for (const q of list) {
  const k = `${q.subject_id}`;
  tally[k] ??= { 总数: 0, 启用: 0, draft: 0, agent_verified: 0, teacher_approved: 0 };
  tally[k].总数 += 1;
  if (q.enabled) tally[k].启用 += 1;
  tally[k][q.review_status] += 1;
}
console.table(tally);
warnings.forEach((w) => console.warn('警告:', w));
errors.forEach((e) => console.error('错误:', e));
console.log(errors.length ? `校验失败：${errors.length} 个错误，${warnings.length} 个警告` : `校验通过：${list.length} 题，${warnings.length} 个警告`);
process.exit(errors.length ? 1 : 0);
