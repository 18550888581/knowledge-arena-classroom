import { ACTIVE_SUBJECT_IDS, currentSubject } from './subjects.mjs';
import { DEFAULT_CLASS_ID } from './store.mjs';
const VALID_UNANSWERED = new Set(['timeout', 'followup_expired']);
const ratio = (n, d) => (d > 0 ? n / d : null);

// Only return question keys. A learner's repeated attempts count once, and a
// correction removes the vote. A new revision starts with no evidence.
export function classFocus(db) {
  return db.prepare(`
    WITH latest AS (
      SELECT ar.question_id, ar.revision, ar.status,
        ROW_NUMBER() OVER (
          PARTITION BY ar.student_id, ar.question_id
          ORDER BY ar.answered_at DESC, ar.rowid DESC
        ) AS rn
      FROM answer_records ar
      JOIN students s ON s.student_id = ar.student_id
      JOIN question_versions v ON v.question_id = ar.question_id AND v.revision = ar.revision
      JOIN classroom_questions pool ON pool.question_id = ar.question_id
      WHERE s.active = 1 AND s.class_id = ?
        AND ar.status IN ('wrong', 'correct')
        AND v.voided = 0 AND v.enabled = 1 AND v.review_status <> 'draft'
        AND v.revision = (SELECT MAX(x.revision) FROM question_versions x WHERE x.question_id = v.question_id)
    )
    SELECT question_id AS id, revision FROM latest
    WHERE rn = 1 AND status = 'wrong'
    GROUP BY question_id, revision HAVING COUNT(*) >= 2
    ORDER BY question_id
  `).all(DEFAULT_CLASS_ID);
}

const emptyAgg = () => ({ correct: 0, wrong: 0, unanswered: 0, submitted: 0, opportunities: 0, accuracy: null, unansweredRate: null });

function finalizeAgg(a) {
  a.submitted = a.correct + a.wrong;
  a.opportunities = a.submitted + a.unanswered;
  a.accuracy = ratio(a.correct, a.submitted);
  a.unansweredRate = ratio(a.unanswered, a.opportunities);
  return a;
}

function addAnswer(agg, row) {
  if (row.status === 'correct') agg.correct += 1;
  else if (row.status === 'wrong') agg.wrong += 1;
  else if (row.status === 'unanswered' && VALID_UNANSWERED.has(row.unanswered_reason)) agg.unanswered += 1;
}

const winStats = () => ({ games: 0, win: 0, loss: 0, draw: 0, winRate: null });
function addResult(w, result) {
  w.games += 1;
  w[result === 'win' ? 'win' : result === 'loss' ? 'loss' : 'draw'] += 1;
  w.winRate = ratio(w.win, w.games);
  return w;
}

const AGG_KEYS = { pk: 'pk', solo_campaign: 'campaign', solo_timed: 'timed', solo_review: 'review' };

export function studentStats(db, studentId) {
  const student = db.prepare('SELECT student_id AS id, student_no AS no, name, active FROM students WHERE student_id = ?').get(studentId);
  if (!student) return null;

  const answers = db
    .prepare(
      `SELECT ar.status, ar.unanswered_reason, ar.subject_id, m.mode
       FROM answer_records ar JOIN matches m USING (match_id)
       JOIN question_versions qv ON qv.question_id = ar.question_id AND qv.revision = ar.revision
       WHERE ar.student_id = ? AND qv.voided = 0`
    )
    .all(studentId);
  const mk = () => ({ total: emptyAgg(), bySubject: Object.fromEntries(ACTIVE_SUBJECT_IDS.map((s) => [s, emptyAgg()])) });
  const agg = { pk: mk(), campaign: mk(), timed: mk(), review: mk() };
  for (const r of answers) {
    const g = agg[AGG_KEYS[r.mode]];
    addAnswer(g.total, r);
    const subject = currentSubject(r.subject_id);
    if (g.bySubject[subject]) addAnswer(g.bySubject[subject], r);
  }
  for (const g of Object.values(agg)) {
    finalizeAgg(g.total);
    Object.values(g.bySubject).forEach(finalizeAgg);
  }

  const parts = db
    .prepare(
      `SELECT mp.*, m.mode, m.classification, m.status, m.started_at, m.duration_ms, m.end_reason, m.result_json,
              (SELECT selected_subject FROM match_participants o WHERE o.match_id = mp.match_id AND o.side <> mp.side) AS opp_subject
       FROM match_participants mp JOIN matches m USING (match_id) WHERE mp.student_id = ? ORDER BY m.started_at`
    )
    .all(studentId);

  const pk = { total: winStats(), same: Object.fromEntries([...ACTIVE_SUBJECT_IDS, 'all'].map((s) => [s, winStats()])), cross: { ...winStats(), pairs: [] }, maxStreak: null };
  const heroes = {};
  const solo = { campaign: [], timed: [] };
  const pairIdx = new Map();
  for (const p of parts) {
    if (p.status !== 'in_progress') heroes[p.hero_id] = (heroes[p.hero_id] ?? 0) + 1;
    if (p.max_streak !== null) pk.maxStreak = Math.max(pk.maxStreak ?? 0, p.max_streak);
    if (p.mode === 'pk' && p.status === 'finished' && p.result) {
      addResult(pk.total, p.result);
      if (p.classification === 'same') {
        const subject = currentSubject(p.selected_subject);
        addResult(pk.same[subject] ?? (pk.same[subject] = winStats()), p.result);
      } else {
        addResult(pk.cross, p.result);
        const key = `${p.selected_subject}>${p.opp_subject}`;
        if (!pairIdx.has(key)) {
          pairIdx.set(key, { own: p.selected_subject, opponent: p.opp_subject, ...winStats() });
          pk.cross.pairs.push(pairIdx.get(key));
        }
        addResult(pairIdx.get(key), p.result);
      }
    } else if ((p.mode === 'solo_campaign' || p.mode === 'solo_timed') && p.status === 'finished') {
      const r = JSON.parse(p.result_json ?? '{}');
      const item = {
        matchId: p.match_id,
        subject: currentSubject(p.selected_subject),
        heroId: p.hero_id,
        heroSnapshot: JSON.parse(p.hero_snapshot_json),
        startedAt: p.started_at,
        durationMs: p.duration_ms,
        ruleVersion: undefined,
        cleared: r.cleared ?? null,
        correct: r.correct ?? 0,
        wrong: r.wrong ?? 0,
        unanswered: r.unanswered ?? 0,
        maxStreak: r.maxStreak ?? 0
      };
      solo[p.mode === 'solo_campaign' ? 'campaign' : 'timed'].push(item);
    }
  }

  const best = { campaign: {}, timed: {} };
  for (const c of solo.campaign) {
    if (!c.cleared) continue;
    const cur = best.campaign[c.subject];
    if (!cur || c.durationMs < cur.durationMs) best.campaign[c.subject] = c;
  }
  for (const t of solo.timed) {
    const cur = best.timed[t.subject];
    const acc = (x) => ratio(x.correct, x.correct + x.wrong) ?? 0;
    if (!cur || t.correct > cur.correct || (t.correct === cur.correct && acc(t) > acc(cur))) best.timed[t.subject] = t;
  }
  const clears = {};
  for (const c of solo.campaign) {
    clears[c.subject] ??= { played: 0, cleared: 0 };
    clears[c.subject].played += 1;
    if (c.cleared) clears[c.subject].cleared += 1;
  }

  const heroList = Object.entries(heroes)
    .map(([heroId, count]) => ({ heroId, count }))
    .sort((a, b) => b.count - a.count);
  const started = parts.filter((p) => p.status !== 'in_progress').length;
  const unfinished = parts.filter((p) => p.status === 'aborted' || p.status === 'interrupted').length;

  return { student, started, unfinished, pk, answers: agg, solo: { best, clears }, heroes: heroList, hasData: started > 0 };
}

export function studentRecords(db, studentId, limit = 40, matchId = null) {
  const rows = db
    .prepare(
      `SELECT m.match_id, m.mode, m.classification, m.status, m.started_at, m.duration_ms, m.end_reason, m.result_json,
              mp.side, mp.selected_subject, mp.hero_id, mp.hero_snapshot_json, mp.final_hp, mp.initial_hp, mp.result, mp.max_streak
       FROM match_participants mp JOIN matches m USING (match_id)
       WHERE mp.student_id = ? AND m.status <> 'in_progress' ${matchId === null ? '' : 'AND m.match_id = ?'}
       ORDER BY m.started_at DESC LIMIT ?`
    )
    .all(...(matchId === null ? [studentId, limit] : [studentId, matchId, limit]));
  const oppStmt = db.prepare(
    `SELECT s.name, mp.selected_subject, mp.hero_id, mp.final_hp, mp.initial_hp FROM match_participants mp JOIN students s USING (student_id) WHERE mp.match_id = ? AND mp.side <> ?`
  );
  const cnt = db.prepare(
    `SELECT SUM(status='correct') AS c, SUM(status='wrong') AS w, SUM(status='unanswered' AND unanswered_reason IN ('timeout','followup_expired')) AS u FROM answer_records WHERE match_id = ? AND student_id = ?`
  );
  return rows.map((r) => {
    const opp = r.mode === 'pk' ? oppStmt.get(r.match_id, r.side) : null;
    const c = cnt.get(r.match_id, studentId);
    return {
      matchId: r.match_id,
      mode: r.mode,
      classification: r.classification,
      status: r.status,
      startedAt: r.started_at,
      durationMs: r.duration_ms,
      reason: r.end_reason,
      side: r.side,
      subject: r.selected_subject,
      heroId: r.hero_id,
      result: r.result,
      finalHp: r.final_hp,
      initialHp: r.initial_hp,
      maxStreak: r.max_streak,
      correct: c.c ?? 0,
      wrong: c.w ?? 0,
      unanswered: c.u ?? 0,
      opponent: opp ? { name: opp.name, subject: opp.selected_subject, heroId: opp.hero_id, finalHp: opp.final_hp, initialHp: opp.initial_hp } : null,
      solo: r.mode === 'pk' ? null : JSON.parse(r.result_json ?? 'null')
    };
  });
}

export function studentRecordDetail(db, studentId, matchId) {
  const [record] = studentRecords(db, studentId, 1, matchId);
  if (!record) return null;
  const rows = db.prepare(`
    SELECT ar.round_no, ar.snapshot_json, ar.selected_option_id, ar.status, ar.unanswered_reason, ar.elapsed_ms, qv.voided
    FROM answer_records ar
    LEFT JOIN question_versions qv ON qv.question_id = ar.question_id AND qv.revision = ar.revision
    WHERE ar.match_id = ? AND ar.student_id = ? ORDER BY ar.round_no
  `).all(matchId, studentId);
  // Old or interrupted games can have partial round rows. Never invent the missing hits.
  const history = record.mode === 'pk' && record.status === 'finished' ? db.prepare(`
    SELECT round_no AS roundNo, attacker_side AS attacker, damage, ultimate
    FROM rounds WHERE match_id = ? AND interrupted = 0 AND deadline IS NOT NULL ORDER BY round_no
  `).all(matchId) : [];
  const complete = history.length > 0 && history.length === rows.length &&
    history.every((row, i) => row.roundNo === i + 1 && row.roundNo === rows[i].round_no);
  return {
    record,
    duel: complete ? { side: record.side, rounds: history.map(r => ({ ...r, ultimate: Boolean(r.ultimate) })) } : null,
    answers: rows.map((row) => ({
      roundNo: row.round_no,
      question: JSON.parse(row.snapshot_json),
      selectedOptionId: row.selected_option_id,
      status: row.status,
      reason: row.unanswered_reason,
      elapsedMs: row.elapsed_ms,
      voided: Boolean(row.voided)
    }))
  };
}

/** 错题：由逐题作答记录派生。答错→待复习，其后答对→已纠正，再次答错→恢复待复习。 */
export function wrongQuestions(db, studentId) {
  const rows = db
    .prepare(
      `SELECT ar.rowid AS rid, ar.question_id, ar.revision, ar.subject_id, ar.status, ar.unanswered_reason, ar.answered_at, ar.snapshot_json,
              qv.voided, latest.revision AS latest_rev,
              (latest.enabled = 1 AND latest.voided = 0 AND latest.review_status <> 'draft'
                AND latest.question_id IN (SELECT question_id FROM classroom_questions)) AS available
       FROM answer_records ar JOIN question_versions qv ON qv.question_id = ar.question_id AND qv.revision = ar.revision
       JOIN question_versions latest ON latest.question_id = ar.question_id
         AND latest.revision = (SELECT MAX(revision) FROM question_versions x WHERE x.question_id = ar.question_id)
       WHERE ar.student_id = ? AND ar.status IN ('correct', 'wrong', 'unanswered') ORDER BY ar.answered_at, ar.rowid`
    )
    .all(studentId);
  const map = new Map();
  const unanswered = new Map();
  for (const r of rows) {
    if (r.voided) continue;
    if (r.status === 'unanswered') {
      if (!VALID_UNANSWERED.has(r.unanswered_reason)) continue;
      const u = unanswered.get(r.question_id) ?? { questionId: r.question_id, subjectId: r.subject_id, count: 0, lastAt: 0 };
      u.count += 1;
      u.lastAt = r.answered_at;
      unanswered.set(r.question_id, u);
      continue;
    }
    let e = map.get(r.question_id);
    if (r.status === 'wrong') {
      if (!e) e = { questionId: r.question_id, subjectId: r.subject_id, revision: r.revision, wrongCount: 0, firstWrongAt: r.answered_at, lastWrongAt: 0, lastCorrectAt: null, pending: false, available: !!r.available, latestRevision: r.latest_rev, stem: '' };
      e.wrongCount += 1;
      e.lastWrongAt = r.answered_at;
      e.pending = true;
      e.revision = r.revision;
      e.stem = JSON.parse(r.snapshot_json).stem;
      map.set(r.question_id, e);
    } else if (e) {
      e.lastCorrectAt = r.answered_at;
      e.pending = false;
    }
  }
  const needsPractice = (item) => item.pending && item.available;
  const list = [...map.values()].sort((a, b) => Number(needsPractice(b)) - Number(needsPractice(a)) || b.lastWrongAt - a.lastWrongAt);
  return { wrong: list, pending: list.filter(needsPractice).length, unanswered: [...unanswered.values()].sort((a, b) => b.lastAt - a.lastAt) };
}
