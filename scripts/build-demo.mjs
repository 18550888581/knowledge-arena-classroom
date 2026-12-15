// An isolated, single-file classroom demo. Always start from an empty database.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { gzipSync } from 'node:zlib';
import { createRequire } from 'node:module';
import { build } from 'vite';
import { openAndPrepare } from '../server/db.mjs';
import { ROOT, QUESTIONS_DIR } from '../server/paths.mjs';
import { importQuestions } from '../server/questions.mjs';
import { seedTestStudents } from '../server/students.mjs';
import { BUNDLED_SUBJECT_IDS } from '../server/subjects.mjs';

const require = createRequire(import.meta.url);
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const pack = data => gzipSync(data, { level: 9 }).toString('base64');
const db = openAndPrepare(':memory:');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-demo-'));
let database;
try {
  const questions = BUNDLED_SUBJECT_IDS.flatMap(id => JSON.parse(fs.readFileSync(path.join(QUESTIONS_DIR, id + '.json'), 'utf8')))
    .filter(q => q.enabled && q.review_status !== 'draft');
  const report = importQuestions(db, questions);
  if (!report.committed || !questions.length || report.inserted !== questions.length) {
    throw new Error('试玩题库导入失败 ' + report.errors.join('、'));
  }
  seedTestStudents(db, 36);
  const snapshot = path.join(temp, 'demo.sqlite');
  db.prepare('VACUUM INTO ?').run(snapshot);
  database = pack(fs.readFileSync(snapshot));
  console.log('内置题目', questions.length);
} finally {
  db.close();
  fs.rmSync(temp, { recursive: true, force: true });
}

const bundle = await build({
  root: ROOT, configFile: false, mode: 'demo', publicDir: 'assets', envFile: false,
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  resolve: { alias: [{ find: /^(?:\.\.\/)+api$/, replacement: path.join(ROOT, 'scripts/demo-api.mjs') }] },
  build: {
    write: false, copyPublicDir: false, target: 'es2022', cssCodeSplit: false,
    lib: { entry: path.join(ROOT, 'src/main.tsx'), name: 'KnowledgeArena', formats: ['iife'] }
  }
});
const files = (Array.isArray(bundle) ? bundle[0] : bundle).output;
const js = files.find(f => f.type === 'chunk').code.replace(/<\/script/gi, '<\\/script');
const bg = fs.readFileSync(path.join(ROOT, 'assets/arena-dusk.png')).toString('base64');
const css = files.find(f => f.fileName.endsWith('.css')).source.replaceAll('/arena-dusk.png', 'data:image/png;base64,' + bg);
const wasm = pack(fs.readFileSync(require.resolve('sql.js/dist/sql-wasm-browser.wasm')));
const licenses = ['react','react-dom','scheduler','sql.js'].map(pkg => pkg + '\n' + read('node_modules/' + pkg + '/LICENSE')).join('\n\n');
const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>知识峡谷 · 离线试玩</title>
<style>${css}</style></head><body>
<div id="root">正在启动离线试玩…</div>
<script type="application/octet-stream" id="arena-db">${database}</script>
<script type="application/octet-stream" id="arena-wasm">${wasm}</script>
<script type="text/plain" id="licenses">${licenses}</script>
<script>${js}</script>
</body></html>`;
fs.mkdirSync(path.join(ROOT, 'exports'), { recursive: true });
const out = path.join(ROOT, 'exports', '知识峡谷_离线试玩.html');
fs.writeFileSync(out, html);
console.log('试玩文件', out);
