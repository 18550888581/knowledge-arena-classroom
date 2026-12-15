// 用法: node scripts/restore.mjs <备份文件> [--yes]   —— 请先停止服务。覆盖前自动备份当前库，失败不破坏原数据。
import fs from 'node:fs';
import path from 'node:path';
import { BACKUP_DIR, dbPath } from '../server/paths.mjs';
import { openDb } from '../server/db.mjs';
import { confirm, ensureDir, parseArgs, stamp } from './_common.mjs';
import { inspectDb } from './_inspect.mjs';

const { flags, rest } = parseArgs();
const backup = rest[0] && path.resolve(rest[0]);
if (!backup || !fs.existsSync(backup)) {
  console.error('用法: node scripts/restore.mjs <备份文件> [--yes]');
  process.exit(2);
}
const info = inspectDb(backup);
if (!info.ok) {
  console.error('备份文件不可用:', info.problem);
  process.exit(1);
}
const target = dbPath();
console.log(`将用备份恢复数据库\n  备份: ${backup}\n  目标: ${target}`);
console.log('备份内容:', info.counts);
if (fs.existsSync(target)) console.log('当前库内容:', inspectDb(target).counts ?? '(无法读取)');
if (!(await confirm('确认覆盖当前数据库？', flags.yes))) {
  console.log('已取消。');
  process.exit(0);
}
ensureDir(BACKUP_DIR);
if (fs.existsSync(target)) {
  const safety = path.join(BACKUP_DIR, `pre-restore-${stamp()}.sqlite`);
  const cur = openDb(target);
  cur.exec(`VACUUM INTO '${safety.replace(/'/g, "''")}'`);
  cur.close();
  console.log(`已自动备份当前库: ${safety}`);
}
const staging = `${target}.restoring`;
const old = `${target}.old`;
try {
  fs.copyFileSync(backup, staging);
  const check = inspectDb(staging);
  if (!check.ok) throw new Error(check.problem);
  fs.rmSync(old, { force: true });
  const hadOld = fs.existsSync(target);
  if (hadOld) fs.renameSync(target, old);
  try {
    fs.renameSync(staging, target);
  } catch (e) {
    if (hadOld) fs.renameSync(old, target);
    throw e;
  }
  fs.rmSync(`${target}-wal`, { force: true });
  fs.rmSync(`${target}-shm`, { force: true });
  fs.rmSync(old, { force: true });
} catch (e) {
  fs.rmSync(staging, { force: true });
  console.error('恢复失败，原数据库未被改动（若服务正在运行请先停止）：', e.message);
  process.exit(1);
}
console.log('恢复完成。', inspectDb(target).counts);
