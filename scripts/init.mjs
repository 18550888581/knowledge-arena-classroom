import { dbPath } from '../server/paths.mjs';
import { migrate, openDb, bootstrap, currentVersion } from '../server/db.mjs';
import { syncBundledQuestions, questionCounts } from '../server/questions.mjs';

const file = dbPath();
const db = openDb(file);
const applied = migrate(db);
bootstrap(db);
console.log(`数据库 ${file}`);
console.log(applied.length ? `已应用迁移: ${applied.join(', ')}` : '迁移已是最新', `(版本 ${currentVersion(db)})`);
const r = syncBundledQuestions(db);
if (r) {
  const issues = [...r.errors, ...r.conflicts];
  if (issues.length) {
    console.error('题库校验失败:', issues);
    process.exitCode = 1;
  }
  else console.log(`题库: 新增 ${r.inserted}，状态更新 ${r.updated}，无变化 ${r.unchanged}，新版本 ${r.newRevisions}`);
}
console.table(questionCounts(db));
db.close();
