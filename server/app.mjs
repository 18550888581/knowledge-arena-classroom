import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './paths.mjs';
import { latestVersion } from './db.mjs';
import { listPlayableQuestions, questionCounts } from './questions.mjs';
import { listStudents } from './students.mjs';
import { applyEvents, createMatch, endArenaSession, getSettings, putSettings } from './records.mjs';
import { classFocus, studentRecordDetail, studentRecords, studentStats, wrongQuestions } from './stats.mjs';

export function createApp(db) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    if (!['127.0.0.1', 'localhost'].includes(req.hostname)) return res.sendStatus(403);
    next();
  });
  app.use(express.json({ limit: '2mb' }));
  const wrap = (fn) => (req, res, next) => {
    try {
      res.json(fn(req, res));
    } catch (e) {
      next(e);
    }
  };

  app.get('/api/health', wrap(() => ({ ok: true, schema: latestVersion(), time: Date.now() })));
  app.get('/api/classroom', wrap(() => ({
    students: listStudents(db).length,
    pool: db.prepare('SELECT 1 FROM classroom_selection LIMIT 1').get() ? 'local' : 'builtin',
    subjects: Object.entries(listPlayableQuestions(db).reduce((totals, q) => {
      totals[q.subjectId] = (totals[q.subjectId] ?? 0) + 1;
      return totals;
    }, {})).map(([subject, count]) => ({ subject, count }))
  })));
  app.get('/api/students', wrap(() => ({ students: listStudents(db) })));
  app.get('/api/questions', wrap(() => ({ questions: listPlayableQuestions(db), counts: questionCounts(db) })));
  app.get('/api/relay/focus', wrap((_req, res) => {
    res.set('Cache-Control', 'private, no-store');
    return { questions: classFocus(db) };
  }));
  app.get('/api/settings', wrap(() => getSettings(db)));
  app.put('/api/settings', wrap((req) => putSettings(db, req.body)));

  app.post('/api/matches', wrap((req) => createMatch(db, req.body)));
  app.post('/api/matches/:id/events', wrap((req) => applyEvents(db, req.params.id, req.body?.events)));
  app.post('/api/arena-sessions/:id/end', wrap((req) => (endArenaSession(db, req.params.id), { ok: true })));

  app.get('/api/students/:id/stats', wrap((req) => {
    const st = studentStats(db, req.params.id);
    if (!st) throw Object.assign(new Error('学生不存在'), { status: 404 });
    return st;
  }));
  app.get('/api/students/:id/records', wrap((req) => ({ records: studentRecords(db, req.params.id, Number(req.query.limit) || 40) })));
  app.get('/api/students/:id/records/:matchId', wrap((req) => {
    const detail = studentRecordDetail(db, req.params.id, req.params.matchId);
    if (!detail) throw Object.assign(new Error('没有这局的个人记录'), { status: 404 });
    return detail;
  }));
  app.get('/api/students/:id/wrong', wrap((req) => wrongQuestions(db, req.params.id)));

  const dist = path.join(ROOT, 'dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist, { cacheControl: false }));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  app.use((err, _req, res, _next) => {
    const status = err.status ?? 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: err.message ?? '服务器错误' });
  });
  return app;
}
