import { DEFAULT_CLASS_ID, tx } from './store.mjs';

const MODES = ['pk', 'solo_campaign', 'solo_timed', 'solo_review'];
const bad = (msg) => Object.assign(new Error(msg), { status: 400 });

export function createMatch(db, body) {
  const { id, mode, classification = null, arenaSessionId = null, ruleVersion, ruleConfig, startedAt, participants } = body ?? {};
  if (!id || !MODES.includes(mode) || !ruleVersion || !Array.isArray(participants) || !participants.length) throw bad('对局参数不完整');
  if (mode === 'pk' && (participants.length !== 2 || participants[0].studentId === participants[1].studentId)) throw bad('双人对局必须是两名不同学生');
  const sides = new Set(participants.map((p) => p.side));
  if (sides.size !== participants.length) throw bad('参赛位置重复');
  return tx(db, () => {
    const exists = db.prepare('SELECT 1 FROM matches WHERE match_id = ?').get(id);
    if (exists) return { id, created: false };
    for (const p of participants) {
      const s = db.prepare('SELECT active FROM students WHERE student_id = ?').get(p.studentId);
      if (!s) throw bad(`学生不存在: ${p.studentId}`);
    }
    if (arenaSessionId) db.prepare('INSERT OR IGNORE INTO arena_sessions (arena_session_id, class_id, started_at) VALUES (?, ?, ?)').run(arenaSessionId, DEFAULT_CLASS_ID, startedAt ?? Date.now());
    db.prepare(
      `INSERT INTO matches (match_id, class_id, mode, classification, status, arena_session_id, started_at, rule_version, rule_config_json)
       VALUES (?, ?, ?, ?, 'in_progress', ?, ?, ?, ?)`
    ).run(id, DEFAULT_CLASS_ID, mode, classification, arenaSessionId, startedAt ?? Date.now(), ruleVersion, JSON.stringify(ruleConfig ?? {}));
    const ins = db.prepare(
      `INSERT INTO match_participants (match_id, side, student_id, selected_subject, hero_id, hero_snapshot_json, initial_hp)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    for (const p of participants) ins.run(id, p.side, p.studentId, p.subject, p.hero.heroId, JSON.stringify(p.hero), p.hero.maxHp);
    return { id, created: true };
  });
}

function writeAnswer(db, matchId, roundNo, a, studentBySide) {
  const studentId = studentBySide[a.side];
  if (!studentId) throw bad(`未知参赛位置: ${a.side}`);
  const q = a.question;
  if (!q?.questionId || !q.correctOptionId) throw bad('作答缺少题目快照');
  db.prepare(
    `INSERT OR IGNORE INTO answer_records
     (answer_id, match_id, round_id, round_no, side, student_id, subject_id, question_id, revision, snapshot_json,
      selected_option_id, correct_option_id, status, unanswered_reason, elapsed_ms, got_attack, answered_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `${matchId}:${roundNo}:${a.side}`,
    matchId,
    `${matchId}:${roundNo}`,
    roundNo,
    a.side,
    studentId,
    q.subjectId,
    q.questionId,
    q.revision,
    JSON.stringify(q),
    a.selectedOptionId ?? null,
    q.correctOptionId,
    a.status,
    a.reason ?? null,
    a.elapsedMs ?? null,
    a.gotAttack ? 1 : 0,
    a.answeredAt ?? Date.now()
  );
}

function ensureRound(db, matchId, r) {
  db.prepare(
    `INSERT INTO rounds (round_id, match_id, round_no, opened_at, deadline, attacker_side, damage, ultimate, interrupted)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(round_id) DO UPDATE SET opened_at = COALESCE(rounds.opened_at, excluded.opened_at),
       attacker_side = excluded.attacker_side, damage = excluded.damage, ultimate = excluded.ultimate,
       interrupted = excluded.interrupted, deadline = excluded.deadline`
  ).run(`${matchId}:${r.roundNo}`, matchId, r.roundNo, r.openedAt ?? null, r.deadline ?? null, r.attacker ?? null, r.damage ?? 0, r.ultimate ? 1 : 0, r.interrupted ? 1 : 0);
}

/** 批量写入事件，幂等：重复提交不会产生重复作答、回合或结算。 */
export function applyEvents(db, matchId, events) {
  if (!Array.isArray(events)) throw bad('events 必须是数组');
  return tx(db, () => {
    const m = db.prepare('SELECT * FROM matches WHERE match_id = ?').get(matchId);
    if (!m) throw Object.assign(new Error('对局不存在'), { status: 404 });
    const parts = db.prepare('SELECT * FROM match_participants WHERE match_id = ?').all(matchId);
    const studentBySide = Object.fromEntries(parts.map((p) => [p.side, p.student_id]));
    let settledNow = false;
    for (const ev of events) {
      if (ev.type === 'answer') {
        db.prepare('INSERT OR IGNORE INTO rounds (round_id, match_id, round_no) VALUES (?, ?, ?)')
          .run(`${matchId}:${ev.roundNo}`, matchId, ev.roundNo);
        writeAnswer(db, matchId, ev.roundNo, ev, studentBySide);
      } else if (ev.type === 'round') {
        ensureRound(db, matchId, ev);
        for (const a of ev.answers ?? []) writeAnswer(db, matchId, ev.roundNo, a, studentBySide);
      } else if (ev.type === 'finish') {
        if (m.settled) continue;
        const r = ev.result ?? {};
        const winner = r.winner ?? null;
        const ch = db.prepare(
          `UPDATE matches SET status = 'finished', settled = 1, ended_at = ?, duration_ms = ?, end_reason = ?, winner_side = ?, result_json = ? WHERE match_id = ? AND settled = 0`
        ).run(ev.endedAt ?? Date.now(), r.durationMs ?? null, r.reason ?? null, winner, JSON.stringify(r), matchId).changes;
        if (ch) {
          settledNow = true;
          m.settled = 1;
          const upd = db.prepare('UPDATE match_participants SET final_hp = ?, result = ?, max_streak = ? WHERE match_id = ? AND side = ?');
          for (const p of parts) {
            const result = m.mode === 'pk' ? (winner === 'draw' ? 'draw' : winner === p.side ? 'win' : 'loss') : null;
            upd.run(r.hp?.[p.side] ?? null, result, r.maxStreak?.[p.side] ?? r.maxStreak ?? null, matchId, p.side);
          }
        }
      } else if (ev.type === 'abort') {
        if (m.settled) continue;
        const ch = db.prepare(
          `UPDATE matches SET status = 'aborted', settled = 1, ended_at = ?, end_reason = 'aborted' WHERE match_id = ? AND settled = 0`
        ).run(ev.endedAt ?? Date.now(), matchId).changes;
        if (ch) m.settled = 1;
      } else throw bad(`未知事件类型: ${ev.type}`);
    }
    return { ok: true, settled: !!m.settled, settledNow };
  });
}

export function endArenaSession(db, id) {
  db.prepare('UPDATE arena_sessions SET ended_at = COALESCE(ended_at, ?) WHERE arena_session_id = ?').run(Date.now(), id);
}

export function getSettings(db) {
  const out = {};
  for (const r of db.prepare('SELECT key, value_json FROM app_settings').all()) out[r.key] = JSON.parse(r.value_json);
  return out;
}

export function putSettings(db, patch) {
  const up = db.prepare(
    'INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at'
  );
  tx(db, () => {
    for (const [k, v] of Object.entries(patch ?? {})) up.run(k, JSON.stringify(v), Date.now());
  });
  return getSettings(db);
}
