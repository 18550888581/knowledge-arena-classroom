// 用法: node scripts/import-students.mjs <名单.csv|xlsx> [--commit] [--deactivate-missing]
// 默认只预览。正式名单导入到默认数据库 runtime-data/arena.sqlite；测试请用 ARENA_ENV=dev。
import { dbPath } from '../server/paths.mjs';
import { openAndPrepare } from '../server/db.mjs';
import { applyRosterPlan, parseRoster, planRosterImport, readRosterFile } from '../server/students.mjs';
import { parseArgs } from './_common.mjs';

const { flags, rest } = parseArgs();
if (rest.length !== 1 || Object.keys(flags).some(k => !['commit','deactivate-missing'].includes(k) || flags[k] !== true)) {
  console.error('用法: node scripts/import-students.mjs <名单文件> [--commit] [--deactivate-missing]');
  process.exit(2);
}
const rows = await readRosterFile(rest[0]);
const { records, errors, warnings } = parseRoster(rows);
warnings.forEach((w) => console.warn('警告:', w));
if (errors.length) {
  console.error(`校验未通过（${errors.length} 项），未导入：`);
  errors.forEach((e) => console.error(' -', e));
  process.exit(1);
}
const db = openAndPrepare(dbPath());
const plan = planRosterImport(db, records, { deactivateMissing: !!flags['deactivate-missing'] });
console.log(`数据库 ${dbPath()}`);
console.log(`名单 ${records.length} 人：新增 ${plan.create.length}，改名/改号 ${plan.rename.length}，恢复在读 ${plan.reactivate.length}，停用 ${plan.deactivate.length}，无变化 ${plan.unchanged.length}`);
if (plan.rename.length) console.log('涉及改名或改号的行号', plan.rename.map(r => r.line).join('、'));
if (plan.missing.length && !flags['deactivate-missing']) console.log('本次名单未包含的在读学生数', plan.missing.length, '（默认保留）');
if (plan.conflicts.length) {
  plan.conflicts.forEach((c) => console.error(' -', c));
  process.exit(1);
}
if (!flags.commit) console.log('预览完成。确认无误后加 --commit 执行导入。');
else {
  applyRosterPlan(db, plan);
  console.log('已导入。');
}
db.close();
