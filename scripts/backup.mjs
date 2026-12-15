// 用法: node scripts/backup.mjs   —— 使用 SQLite 的 VACUUM INTO 生成一致性备份，可在服务运行时执行
import fs from 'node:fs';
import path from 'node:path';
import { BACKUP_DIR, dbPath } from '../server/paths.mjs';
import { openDb } from '../server/db.mjs';
import { ensureDir, stamp } from './_common.mjs';
import { inspectDb } from './_inspect.mjs';

const src = dbPath();
if (!fs.existsSync(src)) {
  console.error(`数据库不存在: ${src}`);
  process.exit(1);
}
ensureDir(BACKUP_DIR);
const out = path.join(BACKUP_DIR, `${path.basename(src, '.sqlite')}-${stamp()}.sqlite`);
const db = openDb(src);
db.exec(`VACUUM INTO '${out.replace(/'/g, "''")}'`);
db.close();
const info = inspectDb(out);
if (!info.ok) {
  fs.rmSync(out, { force: true });
  console.error('备份校验失败，已删除：', info.problem);
  process.exit(1);
}
console.log(`备份完成: ${out}`);
console.log(info.counts);
