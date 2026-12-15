import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openAndPrepare, migrate, currentVersion, markInterrupted } from '../server/db.mjs';
import { importQuestions, listPlayableQuestions, loadQuestionFiles, syncBundledQuestions, validateQuestions } from '../server/questions.mjs';
import { BUNDLED_SUBJECT_IDS } from '../server/subjects.mjs';
import { applyRosterPlan, listStudents, parseCsv, parseRoster, planRosterImport } from '../server/students.mjs';
import { applyEvents, createMatch, getSettings, putSettings } from '../server/records.mjs';
import { classFocus, studentRecordDetail, studentRecords, studentStats, wrongQuestions } from '../server/stats.mjs';
import { createApp } from '../server/app.mjs';
import { inspectDb } from '../scripts/_inspect.mjs';

const mkQ = (id, subject = 'physics', extra = {}) => ({
  id,
  revision: 1,
  subject_id: subject,
  type: 'single_choice',
  difficulty: 'basic',
  stem: `题干${id}`,
  options: [
    { id: 'opt1', text: `甲${id}` },
    { id: 'opt2', text: `乙${id}` },
    { id: 'opt3', text: `丙${id}` },
    { id: 'opt4', text: `丁${id}` }
  ],
  correct_option_id: 'opt3',
  explanation: '解析',
  curriculum: { edition: null, book_id: null, chapter_id: null },
  knowledge_point_ids: ['KP-1'],
  source: { description: '测试', reference: null },
  review_status: 'agent_verified',
  enabled: true,
  ...extra
});

const snap = (id, subject = 'physics') => ({
  questionId: id, revision: 1, subjectId: subject, type: 'single_choice', stem: `题干${id}`,
  options: [{ id: 'opt1', text: 'a' }, { id: 'opt3', text: 'c' }], correctOptionId: 'opt3', explanation: 'e'
});

function fresh() {
  const db = openAndPrepare(':memory:');
  const roster = parseRoster(parseCsv('学号,姓名\n01,张三\n02,李四\n03,王五\n'));
  applyRosterPlan(db, planRosterImport(db, roster.records));
  importQuestions(db, [mkQ('Q1'), mkQ('Q2'), mkQ('Q3', 'english')]);
  const ids = Object.fromEntries(listStudents(db).map((s) => [s.no, s.id]));
  return { db, ids };
}

const pkBody = (id, ids, extra = {}) => ({
  id, mode: 'pk', classification: 'same', ruleVersion: '1.0.0', ruleConfig: {}, startedAt: 1000,
  participants: [
    { side: 'A', studentId: ids['01'], subject: 'physics', hero: { heroId: 'libai', name: '李白', typeId: 'attack', maxHp: 80, attackDamage: 20, ultimateMultiplier: 2, configVersion: 1 } },
    { side: 'B', studentId: ids['02'], subject: 'physics', hero: { heroId: 'lianpo', name: '廉颇', typeId: 'defense', maxHp: 180, attackDamage: 10, ultimateMultiplier: 2, configVersion: 1 } }
  ],
  ...extra
});

describe('名单导入 C04', () => {
  it('学号按文本保留前导零，校验空值/重复', () => {
    const r = parseRoster(parseCsv('学号,姓名\n001,甲\n,乙\n003,\n001,丙\n'));
    expect(r.records[0].no).toBe('001');
    expect(r.errors.join('|')).toMatch(/学号为空/);
    expect(r.errors.join('|')).toMatch(/姓名为空/);
    expect(r.errors.join('|')).toMatch(/重复/);
  });

  it('重名以学号区分；再次导入改名不新建档案，历史保留', () => {
    const { db, ids } = fresh();
    const r = parseRoster(parseCsv('学号,姓名\n01,张三\n02,李四\n03,张三\n'));
    expect(r.errors).toEqual([]);
    const before = listStudents(db).length;
    const r2 = parseRoster(parseCsv('学号,姓名\n01,张三丰\n02,李四\n03,王五\n'));
    const plan = planRosterImport(db, r2.records);
    expect(plan.rename).toHaveLength(1);
    expect(plan.create).toHaveLength(0);
    applyRosterPlan(db, plan);
    expect(listStudents(db)).toHaveLength(before);
    expect(listStudents(db).find((s) => s.no === '01').id).toBe(ids['01']);
    expect(listStudents(db).find((s) => s.no === '01').name).toBe('张三丰');
  });

  it('缺席学生默认不停用，选择停用后历史保留', () => {
    const { db, ids } = fresh();
    createMatch(db, pkBody('m1', ids));
    const plan = planRosterImport(db, parseRoster(parseCsv('学号,姓名\n02,李四\n03,王五\n')).records);
    expect(plan.deactivate).toHaveLength(0);
    expect(plan.missing).toHaveLength(1);
    const plan2 = planRosterImport(db, parseRoster(parseCsv('学号,姓名\n02,李四\n03,王五\n')).records, { deactivateMissing: true });
    applyRosterPlan(db, plan2);
    expect(listStudents(db)).toHaveLength(2);
    expect(studentStats(db, ids['01']).student.name).toBe('张三');
  });
});

describe('题库导入 C03', () => {
  it('启动补题不覆盖同版本已审和停用状态，也不回退题目版本', () => {
    const { db } = fresh();
    const original = mkQ('Q1');
    importQuestions(db, [{ ...original, review_status: 'teacher_approved', enabled: false }]);
    expect(importQuestions(db, [original], { startup: true }).updated).toBe(0);
    const version = db.prepare('SELECT review_status, enabled FROM question_versions WHERE question_id = ? AND revision = ?');
    expect(version.get('Q1', 1)).toMatchObject({ review_status: 'teacher_approved', enabled: 0 });

    const newer = { ...original, revision: 2, explanation: '修订解析' };
    expect(importQuestions(db, [newer], { startup: true }).newRevisions).toBe(1);
    expect(version.get('Q1', 2)).toMatchObject({ review_status: 'agent_verified', enabled: 0 });
    expect(importQuestions(db, [original], { startup: true }).conflicts).toEqual([]);
    importQuestions(db, [newer]);
    expect(listPlayableQuestions(db).find((q) => q.id === 'Q1')?.revision).toBe(2);
    db.close();
  });

  it('三科随包题库通过校验，新班级不带名单，反复初始化不重复', () => {
    const db = openAndPrepare(':memory:');
    const list = loadQuestionFiles();
    expect(validateQuestions(list)).toEqual({ errors: [], warnings: [] });
    expect(list.some(q => q.id.startsWith('LOCAL-'))).toBe(false);
    expect(syncBundledQuestions(db).inserted).toBe(list.length);
    expect(syncBundledQuestions(db).unchanged).toBe(list.length);
    expect(listStudents(db)).toEqual([]);
    const counts = Object.fromEntries(BUNDLED_SUBJECT_IDS.map(id => [id, listPlayableQuestions(db, id).length]));
    expect(counts).toEqual({ physics: 763, chinese: 1353, english: 1436 });
    db.close();
  });

  it('本班题库预览、切换、校验失败、切换新单元和恢复内置，相互独立', () => {
    const db = openAndPrepare(':memory:');
    const ids = () => listPlayableQuestions(db).map(q => q.id);
    const run = (list, commit = true) => importQuestions(db, list, { classroom: true, commit });
    const pkg = [mkQ('LOCAL-U1', 'math'), mkQ('LOCAL-U2', 'history')];
    importQuestions(db, [mkQ('Q1')]);
    expect(run(pkg, false).selected).toBe(2);
    expect(ids()).toEqual(['Q1']);
    expect(db.prepare('SELECT COUNT(*) n FROM questions').get().n).toBe(1);
    expect(run(pkg).committed).toBe(true);
    expect(ids()).toEqual(['LOCAL-U1', 'LOCAL-U2']);
    expect(run([mkQ('Q1')]).errors.length).toBeGreaterThan(0);
    expect(run([mkQ('LOCAL-BAD', 'math', { review_status: 'draft' })]).errors.length).toBeGreaterThan(0);
    expect(run([]).errors.length).toBeGreaterThan(0);
    expect(run([mkQ('LOCAL-EMPTY', 'english', { enabled: false })]).errors.length).toBeGreaterThan(0);
    expect(run([mkQ('LOCAL-U3'), mkQ('LOCAL-U1','english')]).conflicts).toHaveLength(1);
    expect(db.prepare("SELECT 1 FROM questions WHERE question_id='LOCAL-U3'").get()).toBeUndefined();
    expect(ids()).toEqual(['LOCAL-U1', 'LOCAL-U2']);
    expect(run([pkg[1]]).selected).toBe(1);
    expect(ids()).toEqual(['LOCAL-U2']);
    db.exec('DELETE FROM classroom_selection');
    expect(ids()).toEqual(['Q1']);
    expect(run(pkg).unchanged).toBe(2);
    expect(ids()).toEqual(['LOCAL-U1', 'LOCAL-U2']);
    db.close();
  });

  it('切换题库后保留原战绩，原题不再参与班级易错和个人错题练习', () => {
    const { db, ids } = fresh();
    createMatch(db, pkBody('pool', ids));
    applyEvents(db, 'pool', ['A', 'B'].map(side => ({ type: 'answer', roundNo: 1, side, question: snap('Q1'), status: 'wrong' })));
    expect(classFocus(db)).toHaveLength(1);
    importQuestions(db, [mkQ('LOCAL-1', 'science')], { classroom: true });
    expect(classFocus(db)).toEqual([]);
    expect(wrongQuestions(db, ids['01'])).toMatchObject({ pending: 0, wrong: [{ questionId: 'Q1', available: false }] });
    db.close();
  });

  it('校验：选项数量、唯一正确答案、解析、判断题格式', () => {
    const bad = mkQ('B1', 'physics', { options: [{ id: 'a', text: '1' }, { id: 'b', text: '1' }], correct_option_id: 'zz', explanation: '' });
    const { errors } = validateQuestions([bad]);
    expect(errors.join('|')).toMatch(/选项数量/);
    expect(errors.join('|')).toMatch(/选项文本重复/);
    expect(errors.join('|')).toMatch(/correct_option_id/);
    expect(errors.join('|')).toMatch(/解析为空/);
    const tf = mkQ('B2', 'physics', { type: 'true_false', options: [{ id: 'true', text: '对' }, { id: 'false', text: '错' }], correct_option_id: 'true' });
    expect(validateQuestions([tf]).errors.join('|')).toMatch(/判断题选项/);
  });

  it('校验失败不改动原题库；内容变化须提升 revision；新版本不影响历史快照', () => {
    const { db } = fresh();
    expect(importQuestions(db, [mkQ('X', 'physics', { explanation: '' })]).errors.length).toBeGreaterThan(0);
    expect(listPlayableQuestions(db)).toHaveLength(3);
    const changed = mkQ('Q1', 'physics', { stem: '改过的题干' });
    const r = importQuestions(db, [changed]);
    expect(r.conflicts[0]).toMatch(/提升 revision/);
    expect(listPlayableQuestions(db).find((q) => q.id === 'Q1').stem).toBe('题干Q1');
    const r2 = importQuestions(db, [{ ...changed, revision: 2 }]);
    expect(r2.newRevisions).toBe(1);
    expect(listPlayableQuestions(db).find((q) => q.id === 'Q1')).toMatchObject({ revision: 2, stem: '改过的题干' });
  });

  it('预览不写入；重复导入无变化', () => {
    const { db } = fresh();
    const p = importQuestions(db, [mkQ('N1')], { commit: false });
    expect(p.inserted).toBe(1);
    expect(p.committed).toBe(false);
    expect(listPlayableQuestions(db)).toHaveLength(3);
    expect(importQuestions(db, [mkQ('Q1')]).unchanged).toBe(1);
  });

  it('审核退回草稿后退出随机题库和待复习池，保留原作答记录', () => {
    const { db, ids } = fresh();
    createMatch(db, pkBody('draft', ids));
    applyEvents(db, 'draft', [{ type: 'answer', roundNo: 1, side: 'A', question: snap('Q1'), status: 'wrong' }]);
    expect(wrongQuestions(db, ids['01']).pending).toBe(1);
    importQuestions(db, [mkQ('Q1', 'physics', { enabled: true, review_status: 'draft' })]);
    expect(listPlayableQuestions(db).map(q => q.id)).not.toContain('Q1');
    expect(wrongQuestions(db, ids['01'])).toMatchObject({ pending: 0, wrong: [{ questionId: 'Q1', available: false }] });
    db.close();
  });

  it('未启用题目不进入出题池', () => {
    const { db } = fresh();
    importQuestions(db, [mkQ('D1', 'physics', { enabled: false, review_status: 'draft' })]);
    expect(listPlayableQuestions(db).some((q) => q.id === 'D1')).toBe(false);
  });
});

describe('记录与统计 C08-C11', () => {
  it('幂等：重复事件与重复结算不重复写入', () => {
    const { db, ids } = fresh();
    expect(createMatch(db, pkBody('m1', ids)).created).toBe(true);
    expect(createMatch(db, pkBody('m1', ids)).created).toBe(false);
    const ans = { type: 'answer', roundNo: 1, side: 'A', question: snap('Q1'), status: 'correct', selectedOptionId: 'opt3', elapsedMs: 800, gotAttack: true, answeredAt: 2000 };
    const round = {
      type: 'round', roundNo: 1, openedAt: 1500, deadline: 11500, attacker: 'A', damage: 20,
      answers: [ans, { type: 'answer', roundNo: 1, side: 'B', question: snap('Q1'), status: 'unanswered', reason: 'timeout', selectedOptionId: null, answeredAt: 11500 }]
    };
    const fin = { type: 'finish', endedAt: 5000, result: { winner: 'A', reason: 'timeout', durationMs: 4000, hp: { A: 80, B: 160 }, maxStreak: { A: 1, B: 0 } } };
    for (let i = 0; i < 3; i++) applyEvents(db, 'm1', [ans, round, fin]);
    applyEvents(db, 'm1', [ans]);
    expect(db.prepare('SELECT COUNT(*) AS n FROM answer_records').get().n).toBe(2);
    expect(db.prepare('SELECT COUNT(*) AS n FROM rounds').get().n).toBe(1);
    expect(db.prepare('SELECT attacker_side, damage, deadline FROM rounds').get()).toMatchObject({ attacker_side: 'A', damage: 20, deadline: 11500 });
    const st = studentStats(db, ids['01']);
    expect(db.prepare('SELECT opened_at FROM rounds').get().opened_at).toBe(1500);
    // Before 1.1 a provisional answer row did not retain the opening time.
    db.exec('UPDATE rounds SET opened_at = NULL');
    expect(studentRecordDetail(db, ids['02'], 'm1').duel).toEqual({
      side: 'B', rounds: [{ roundNo: 1, attacker: 'A', damage: 20, ultimate: false }]
    });
    expect(st.pk.total.games).toBe(1);
    expect(st.pk.total.win).toBe(1);
    expect(st.answers.pk.total.correct).toBe(1);
  });

  it('零记录学生：比率为 null，不是 0% 或 NaN', () => {
    const { db, ids } = fresh();
    const st = studentStats(db, ids['03']);
    expect(st.hasData).toBe(false);
    expect(st.pk.total.winRate).toBeNull();
    expect(st.answers.pk.total.accuracy).toBeNull();
    expect(st.answers.pk.total.unansweredRate).toBeNull();
    expect(studentRecords(db, ids['03'])).toEqual([]);
  });

  it('同学科/跨学科分别统计，平局单独显示，未完成不计胜负', () => {
    const { db, ids } = fresh();
    const play = (id, cls, subjB, winner) => {
      createMatch(db, { ...pkBody(id, ids, { classification: cls }), participants: pkBody(id, ids).participants.map((p) => (p.side === 'B' ? { ...p, subject: subjB } : p)) });
      if (winner === 'abort') applyEvents(db, id, [{ type: 'abort' }]);
      else applyEvents(db, id, [{ type: 'finish', result: { winner, reason: 'ko', hp: { A: 10, B: 0 }, maxStreak: { A: 2, B: 1 } } }]);
    };
    play('s1', 'same', 'physics', 'A');
    play('s2', 'same', 'physics', 'draw');
    play('x1', 'cross', 'english', 'B');
    play('a1', 'cross', 'english', 'abort');
    const st = studentStats(db, ids['01']);
    expect(st.pk.total).toMatchObject({ games: 3, win: 1, loss: 1, draw: 1 });
    expect(st.pk.same.physics).toMatchObject({ games: 2, win: 1, draw: 1, winRate: 0.5 });
    expect(st.pk.cross).toMatchObject({ games: 1, loss: 1, winRate: 0 });
    expect(st.pk.cross.pairs[0]).toMatchObject({ own: 'physics', opponent: 'english' });
    expect(st.unfinished).toBe(1);
    expect(st.pk.maxStreak).toBe(2);
  });

  it('错题：答错待复习 → 答对已纠正 → 再错恢复；未作答不算错题；作废题目排除', () => {
    const { db, ids } = fresh();
    createMatch(db, pkBody('w1', ids));
    const a = (n, status, id = 'Q1', reason = undefined) => ({ type: 'answer', roundNo: n, side: 'A', question: snap(id), status, reason, selectedOptionId: status === 'unanswered' ? null : 'opt1', answeredAt: 1000 + n * 10 });
    applyEvents(db, 'w1', [a(1, 'wrong'), a(2, 'wrong', 'Q2'), a(3, 'unanswered', 'Q1', 'timeout')]);
    let w = wrongQuestions(db, ids['01']);
    expect(w.pending).toBe(2);
    expect(w.wrong.find((x) => x.questionId === 'Q1').wrongCount).toBe(1);
    expect(w.unanswered).toHaveLength(1);
    applyEvents(db, 'w1', [a(4, 'correct', 'Q1')]);
    w = wrongQuestions(db, ids['01']);
    expect(w.wrong.find((x) => x.questionId === 'Q1')).toMatchObject({ pending: false, wrongCount: 1 });
    expect(w.pending).toBe(1);
    applyEvents(db, 'w1', [a(5, 'wrong', 'Q1')]);
    expect(wrongQuestions(db, ids['01']).wrong.find((x) => x.questionId === 'Q1')).toMatchObject({ pending: true, wrongCount: 2 });
    db.prepare("UPDATE question_versions SET voided = 1 WHERE question_id = 'Q2'").run();
    expect(wrongQuestions(db, ids['01']).wrong.some((x) => x.questionId === 'Q2')).toBe(false);
    expect(listPlayableQuestions(db).some((q) => q.id === 'Q2')).toBe(false);
  });

  it('未作答与错误分别记录；超时在对局末尾被截断的不计入未作答率', () => {
    const { db, ids } = fresh();
    createMatch(db, pkBody('u1', ids));
    const mk = (n, status, reason) => ({ type: 'answer', roundNo: n, side: 'A', question: snap('Q1'), status, reason, selectedOptionId: null, answeredAt: 1000 + n });
    applyEvents(db, 'u1', [mk(1, 'unanswered', 'timeout'), mk(2, 'unanswered', 'match_end'), { ...mk(3, 'correct'), selectedOptionId: 'opt3' }]);
    const t = studentStats(db, ids['01']).answers.pk.total;
    expect(t).toMatchObject({ correct: 1, wrong: 0, unanswered: 1, submitted: 1, opportunities: 2, accuracy: 1, unansweredRate: 0.5 });
  });

  it('异常重启：进行中的对局标记为中断，不判胜负', () => {
    const { db, ids } = fresh();
    createMatch(db, pkBody('i1', ids));
    expect(markInterrupted(db)).toBe(1);
    expect(db.prepare("SELECT status, winner_side FROM matches WHERE match_id='i1'").get()).toMatchObject({ status: 'interrupted', winner_side: null });
    expect(studentStats(db, ids['01']).pk.total.games).toBe(0);
  });

  it('双人对局必须是两名不同学生；设置读写', () => {
    const { db, ids } = fresh();
    expect(() => createMatch(db, { ...pkBody('d1', ids), participants: pkBody('d1', ids).participants.map((p) => ({ ...p, studentId: ids['01'] })) })).toThrow();
    putSettings(db, { volume: { bgm: 0.3 } });
    expect(getSettings(db).volume.bgm).toBe(0.3);
  });
});

describe('班级易错题', () => {
  function fixture() {
    const { db, ids } = fresh();
    createMatch(db, pkBody('relay', ids));
    const submit = (n, side, status = 'wrong') => applyEvents(db, 'relay', [{
      type: 'answer', roundNo: n, side, question: snap('Q1'), status, answeredAt: 1000
    }]);
    submit(1, 'A');
    submit(2, 'A');
    return { db, ids, submit };
  }
  it('重复失分只计一人，超时不计，答对后移除，只有题号和版本', () => {
    const { db, submit } = fixture();
    submit(1, 'B', 'unanswered');
    expect(classFocus(db)).toEqual([]);
    submit(2, 'B');
    expect(classFocus(db)).toEqual([{ id: 'Q1', revision: 1 }]);
    submit(3, 'A', 'correct');
    expect(classFocus(db)).toEqual([]);
    db.close();
  });
  it('接力接口只给题号和版本，禁止缓存，订正后重新计算', async () => {
    const { db, submit } = fixture();
    submit(1, 'B');
    const server = createApp(db).listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    const path = `http://127.0.0.1:${server.address().port}/api/relay/focus`;
    try {
      const response = await fetch(path);
      expect(response.headers.get('Cache-Control')).toContain('no-store');
      expect(await response.json()).toEqual({ questions: [{ id: 'Q1', revision: 1 }] });
      submit(3, 'A', 'correct');
      expect(await (await fetch(path)).json()).toEqual({ questions: [] });
    } finally {
      await new Promise(resolve => server.close(resolve));
      db.close();
    }
  });

  it('下架、作废、停用学生、题目升版均重新计算', () => {
    const { db, ids, submit } = fixture();
    submit(1, 'B');
    expect(classFocus(db)).toHaveLength(1);
    const active = db.prepare('UPDATE students SET active = ? WHERE student_id = ?');
    active.run(0, ids['02']);
    expect(classFocus(db)).toHaveLength(0);
    active.run(1, ids['02']);
    for (const patch of ['voided=1', 'enabled=0', "review_status='draft'"]) {
      db.exec('SAVEPOINT undo');
      db.exec('UPDATE question_versions SET ' + patch);
      expect(classFocus(db)).toHaveLength(0);
      db.exec('ROLLBACK TO undo; RELEASE undo');
    }
    importQuestions(db, [mkQ('Q1', 'physics', { revision: 2, stem: '新版' })]);
    expect(classFocus(db)).toHaveLength(0);
    db.close();
  });
});

describe('迁移、备份、API', () => {
  it('迁移可重复执行', () => {
    const { db } = fresh();
    expect(migrate(db)).toEqual([]);
    expect(currentVersion(db)).toBeGreaterThan(0);
  });

  it('C12 备份校验：VACUUM INTO 后计数一致，损坏文件被拒绝', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-'));
    const file = path.join(dir, 'a.sqlite');
    const db = openAndPrepare(file);
    applyRosterPlan(db, planRosterImport(db, parseRoster(parseCsv('学号,姓名\n01,甲\n02,乙\n')).records));
    importQuestions(db, [mkQ('Q1')]);
    const out = path.join(dir, 'b.sqlite');
    db.exec(`VACUUM INTO '${out.replace(/\\/g, '/')}'`);
    const info = inspectDb(out);
    expect(info.ok).toBe(true);
    expect(info.counts).toMatchObject({ students: 2, questions: 1 });
    fs.writeFileSync(path.join(dir, 'bad.sqlite'), 'not a database');
    expect(inspectDb(path.join(dir, 'bad.sqlite')).ok).toBe(false);
    db.close();
  });

  it('初版语文对局升级后可复盘，已下架错题退出抽题与试炼', () => {
    const { db, ids } = fresh();
    // Recreate the persisted state of a class that had the original bundled pool.
    db.exec("DELETE FROM schema_migrations WHERE version = 2; UPDATE subjects SET enabled = 1 WHERE subject_id = 'chinese'");
    const legacy = mkQ('CHN-0001', 'chinese', { explanation: '旧题库的当时解析' });
    const snapshot = { ...snap(legacy.id, 'chinese'), explanation: legacy.explanation };
    importQuestions(db, [legacy, mkQ('PHY-0201'), mkQ('ENG-0001', 'english')]);
    const body = pkBody('legacy-lesson', ids);
    body.participants.forEach((participant) => { participant.subject = 'chinese'; });
    createMatch(db, body);
    applyEvents(db, body.id, [
      { type: 'answer', side: 'A', roundNo: 1, question: snapshot, status: 'wrong', selectedOptionId: 'opt1' },
      { type: 'finish', result: { winner: 'B', reason: 'timeout', durationMs: 90000 } }
    ]);
    expect(wrongQuestions(db, ids['01']).pending).toBe(1);

    expect(migrate(db)).toContain('002_replace_classroom_question_pool.sql');
    expect(syncBundledQuestions(db).errors).toEqual([]);
    const active = listPlayableQuestions(db);
    const customIds = ['PHY-0201', 'Q1', 'Q2', 'Q3'];
    expect(active.filter((q) => !customIds.includes(q.id)).map((q) => q.id).sort())
      .toEqual(loadQuestionFiles().filter((q) => q.enabled).map((q) => q.id).sort());
    expect(active.some((q) => q.id === 'PHY-0201')).toBe(true);
    expect(active.some((q) => q.id === legacy.id || q.id === 'ENG-0001')).toBe(false);
    expect(studentRecordDetail(db, ids['01'], body.id).answers[0].question).toEqual(snapshot);
    expect(studentStats(db, ids['01']).answers.pk.bySubject.chinese.wrong).toBe(1);
    expect(wrongQuestions(db, ids['01'])).toMatchObject({
      pending: 0, wrong: [{ questionId: legacy.id, pending: true, available: false }]
    });
    expect(migrate(db)).toEqual([]);
    db.close();
  });

  it('把文言与默写题无损合入语文，同时保留拆科时的原题快照', () => {
    const { db, ids } = fresh();
    db.exec('DELETE FROM schema_migrations WHERE version = 3');
    const inputs = [mkQ('CLAS-FIXTURE', 'classical'), mkQ('MEM-FIXTURE', 'dictation')];
    const retired = mkQ('MEM-PRACT-334F2105A573', 'dictation');
    expect(importQuestions(db, [...inputs, retired]).inserted).toBe(3);
    const body = pkBody('split-chinese', ids, { classification: 'cross' });
    body.participants[0].subject = 'classical';
    body.participants[1].subject = 'dictation';
    createMatch(db, body);
    const snapshot = snap(inputs[0].id, 'classical');
    applyEvents(db, body.id, [
      { type: 'answer', side: 'A', roundNo: 1, question: snapshot, status: 'wrong', selectedOptionId: 'opt1' },
      { type: 'finish', result: { winner: 'B', reason: 'timeout', durationMs: 90000 } }
    ]);

    expect(migrate(db)).toEqual(['003_merge_chinese_pool.sql']);
    expect(listPlayableQuestions(db, 'chinese').map((q) => q.id)).toEqual(['CLAS-FIXTURE', 'MEM-FIXTURE']);
    expect(db.prepare('SELECT enabled FROM question_versions WHERE question_id = ?').get(retired.id).enabled).toBe(0);
    expect(importQuestions(db, inputs.map((q) => ({ ...q, subject_id: 'chinese' })), { startup: true }).conflicts).toEqual([]);
    expect(studentRecordDetail(db, ids['01'], body.id).answers[0].question).toEqual(snapshot);
    expect(studentStats(db, ids['01']).answers.pk.bySubject.chinese.wrong).toBe(1);
    expect(wrongQuestions(db, ids['01'])).toMatchObject({ pending: 1, wrong: [{ questionId: inputs[0].id, available: true }] });
    db.close();
  });

  it('HTTP 接口：学生、题库、建局、事件、统计', async () => {
    const { db, ids } = fresh();
    const server = createApp(db).listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    const j = (p, o) => fetch(base + p, { headers: { 'content-type': 'application/json' }, ...o }).then((r) => r.json());
    expect((await j('/api/students')).students).toHaveLength(3);
    expect((await j('/api/questions')).questions).toHaveLength(3);
    await j('/api/matches', { method: 'POST', body: JSON.stringify(pkBody('h1', ids)) });
    const ev = await j('/api/matches/h1/events', { method: 'POST', body: JSON.stringify({ events: [{ type: 'finish', result: { winner: 'B', reason: 'ko', hp: { A: 0, B: 50 }, maxStreak: { A: 0, B: 3 } } }] }) });
    expect(ev.settled).toBe(true);
    const st = await j(`/api/students/${ids['02']}/stats`);
    expect(st.pk.total.win).toBe(1);
    const bad = await fetch(base + '/api/matches/nope/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ events: [] }) });
    expect(bad.status).toBe(404);
    server.close();
  });

  it('逐局接口只返回本人按回合排序的原始题目快照', async () => {
    const { db, ids } = fresh();
    createMatch(db, pkBody('detail-1', ids));
    applyEvents(db, 'detail-1', [
      { type: 'answer', side: 'A', roundNo: 2, question: snap('Q2'), status: 'unanswered', reason: 'followup_expired' },
      { type: 'answer', side: 'B', roundNo: 1, question: snap('Q1'), status: 'correct', selectedOptionId: 'opt3' },
      { type: 'answer', side: 'A', roundNo: 1, question: snap('Q1'), status: 'wrong', selectedOptionId: 'opt1', elapsedMs: 800 },
      { type: 'finish', result: { winner: 'B', durationMs: 12000, reason: 'ko' } }
    ]);
    importQuestions(db, [mkQ('Q1', 'physics', { revision: 2, stem: '改版题干', explanation: '新解析' })]);
    const server = createApp(db).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}/api/students`;
    try {
      const response = await fetch(`${base}/${ids['01']}/records/detail-1`);
      expect(response.ok).toBe(true);
      const detail = await response.json();
      expect(detail.record).toMatchObject({ durationMs: 12000, result: 'loss' });
      expect(detail.answers).toMatchObject([
        { roundNo: 1, question: snap('Q1'), selectedOptionId: 'opt1', status: 'wrong', elapsedMs: 800 },
        { roundNo: 2, status: 'unanswered', reason: 'followup_expired' }
      ]);
      expect((await fetch(`${base}/${ids['03']}/records/detail-1`)).status).toBe(404);
      expect((await fetch(`${base}/${ids['01']}/records/missing`)).status).toBe(404);
    } finally {
      await new Promise((resolve) => server.close(resolve));
      db.close();
    }
  });
});
