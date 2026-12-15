import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createApp } from './app.mjs';
import { ROOT, dbPath } from './paths.mjs';
import { markInterrupted, openAndPrepare } from './db.mjs';
import { syncBundledQuestions } from './questions.mjs';
import { listStudents, seedTestStudents } from './students.mjs';

if (process.env.ARENA_ENV !== 'dev' && !fs.existsSync(path.join(ROOT, 'dist', 'index.html'))) {
  console.error('请先在项目根目录执行 npm ci 和 npm run build。');
  process.exit(1);
}
const file = dbPath();
const db = openAndPrepare(file);
const sync = syncBundledQuestions(db);
if (process.env.ARENA_ENV === 'dev' && listStudents(db, { includeInactive: true }).length === 0) {
  console.log(`[dev] 已写入 ${seedTestStudents(db)} 名测试学生（仅存在于 ${file}）`);
}
const questionIssues = sync ? [...sync.errors, ...sync.conflicts] : [];
if (questionIssues.length) console.warn('题库校验有错误，未导入:', questionIssues.slice(0, 5));
const port = Number(process.env.PORT ?? 8196);
const host = '127.0.0.1';
const server = createApp(db).listen(port, host, () => {
  const interrupted = markInterrupted(db);
  if (interrupted) console.log(`上次未正常结束的 ${interrupted} 场对局已标记为中断`);
  const url = `http://${host}:${server.address().port}/`;
  console.log(`知识峡谷已启动  ${url}  保持此窗口打开，按 Ctrl+C 退出。`);
  if (process.argv.includes('--open')) {
    const [command, ...args] = process.platform === 'win32' ? ['rundll32.exe', 'url.dll,FileProtocolHandler', url]
      : [process.platform === 'darwin' ? 'open' : 'xdg-open', url];
    const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => console.warn('请在浏览器打开', url));
    child.unref();
  }
});
server.on('error', e => {
  console.error(e.code === 'EADDRINUSE' ? `端口 ${port} 已在使用。请先检查是否已开启本班的知识峡谷。` : e.message);
  db.close();
  process.exitCode = 1;
});
