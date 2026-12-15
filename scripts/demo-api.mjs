// Only bundled by build-demo. All writes stay in this tab's in-memory SQLite.
import initSqlJs from 'sql.js';
import { sampleDuel } from './demo-match';
import { battleConfig } from '../src/domain/heroes';
import { pkEventToRecord } from '../src/services/recorder';
import { listStudents, listPlayableQuestions } from '../server/store.mjs';
import { applyEvents, createMatch, endArenaSession, getSettings, putSettings } from '../server/records.mjs';
import { classFocus, studentStats, studentRecords, studentRecordDetail, wrongQuestions } from '../server/stats.mjs';

async function unpack(id) {
  const el = document.getElementById(id);
  const bytes = Uint8Array.from(atob(el.textContent), c => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// sql.js uses a cursor, while the regular server uses node:sqlite statements.
// Bind and release each query, including when there's an exception.
function adapt(db) {
  db.exec('PRAGMA foreign_keys = ON');
  return {
    exec: sql => db.exec(sql),
    prepare(sql) {
      const query = (args, first) => {
        const cursor = db.prepare(sql);
        try {
          cursor.bind(args);
          if (first) return cursor.step() ? cursor.getAsObject() : undefined;
          const rows = [];
          while (cursor.step()) rows.push(cursor.getAsObject());
          return rows;
        } finally { cursor.free(); }
      };
      return {
        get: (...args) => query(args, true),
        all: (...args) => query(args, false),
        run(...args) {
          db.run(sql, args);
          return { changes: db.getRowsModified() };
        }
      };
    }
  };
}

let session;
async function run(fn, ...args) {
  session ??= Promise.all([unpack('arena-wasm').then(wasmBinary => initSqlJs({ wasmBinary })), unpack('arena-db')])
    .then(([SQL, data]) => adapt(new SQL.Database(data)))
    .catch(() => {
      session = undefined;
      throw new Error('试玩版初始化失败，请用新版 Edge 或 Chrome 打开下载后的完整 HTML。');
    });
  return fn(await session, ...args);
}

// No server endpoint exists for this action. A second view opens the same record.
function exampleReplay(db, students, questions) {
  const id = 'demo-comeback';
  if (db.prepare('SELECT 1 FROM matches WHERE match_id = ? AND settled = 1').get(id)) return id;
  const { pair, events, result } = sampleDuel(questions);
  const start = Date.now() - result.durationMs - battleConfig.pk.readyMs;
  createMatch(db, {
    id, mode: 'pk', classification: 'same', ruleVersion: battleConfig.ruleVersion, ruleConfig: battleConfig.pk,
    startedAt: start,
    participants: ['A', 'B'].map((side, i) => ({ side, studentId: students[i].id, subject: 'all', hero: pair[side] }))
  });
  const batch = events.map(e => {
    const entry = pkEventToRecord(e);
    if (entry?.type === 'answer') entry.answeredAt = start + e.at;
    if (entry?.type === 'round') for (const a of entry.answers) a.answeredAt = start + e.at;
    return entry;
  }).filter(Boolean);
  applyEvents(db, id, batch);
  return id;
}

export const api = {
  exampleReplay: (students, questions) => run(exampleReplay, students, questions),
  students: () => run(listStudents),
  questions: () => run(listPlayableQuestions),
  focus: () => run(classFocus),
  settings: () => run(getSettings),
  saveSettings: patch => run(putSettings, patch),
  createMatch: body => run(createMatch, body),
  events: (id, events) => run(applyEvents, id, events),
  endArena: id => run(endArenaSession, id),
  stats: id => run(studentStats, id),
  records: id => run(studentRecords, id, 30),
  recordDetail: (id, matchId) => run(studentRecordDetail, id, matchId),
  wrong: id => run(wrongQuestions, id)
};
