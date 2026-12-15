// 用法: node scripts/import-questions.mjs <题库.json> [--commit]   默认只预览
import fs from 'node:fs';
import { dbPath } from '../server/paths.mjs';
import { openAndPrepare } from '../server/db.mjs';
import { importQuestions, syncBundledQuestions } from '../server/questions.mjs';
import { parseArgs } from './_common.mjs';

const { flags, rest } = parseArgs();
if (Object.keys(flags).some(key => !['builtin','commit'].includes(key) || flags[key] !== true) || rest.length !== (flags.builtin ? 0 : 1)) {
  console.error('用法: node scripts/import-questions.mjs <本班题库.json> [--commit] 或 --builtin [--commit]');
  process.exit(2);
}
if (flags.builtin) {
  if (flags.commit) {
    const db = openAndPrepare(dbPath());
    const sync = syncBundledQuestions(db);
    if (!sync?.committed) throw new Error('内置题库校验失败，未切换');
    db.exec('DELETE FROM classroom_selection');
    db.close();
  }
  console.log(flags.commit ? '已恢复内置高中三科，保留本班题目和战绩。请刷新页面。' : '将只抽取内置高中三科，确认后加 --commit。');
  process.exit(0);
}
const data = JSON.parse(fs.readFileSync(rest[0], 'utf8').replace(/^\uFEFF/, ''));
const list = Array.isArray(data) ? data : data?.questions;
const db = openAndPrepare(dbPath());
const r = importQuestions(db, list, { commit: !!flags.commit, classroom: true });
r.warnings.slice(0, 20).forEach((w) => console.warn('警告:', w));
r.errors.forEach((e) => console.error('错误:', e));
r.conflicts.forEach((e) => console.error('冲突:', e));
console.log(`共 ${r.total} 题：新增 ${r.inserted}，状态更新 ${r.updated}，新版本 ${r.newRevisions}，无变化 ${r.unchanged}`);
if (r.errors.length || r.conflicts.length) {
  console.error('导入失败，原题库未改动。');
  process.exit(1);
}
console.log(`只从本文件抽取 ${r.selected} 道启用题，保留历史记录。不会混入内置题或旧题包。`);
console.log(flags.commit ? '已切换本班题库，请刷新页面。' : '预览完成（未写入）。确认后加 --commit。');
db.close();
