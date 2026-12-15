import { describe, expect, it } from 'vitest';
import { BattleEngine, type BattleConfig, type BattleEvent, type RoundQuestions } from '../src/core/battleEngine';
import { ArenaSession } from '../src/core/arenaSession';
import { PkSampler, snapshotQuestion, mulberry32 } from '../src/services/questionSampler';
import { mapKey, DEFAULT_KEYMAP } from '../src/core/inputController';
import type { Question, QuestionSnapshot, SubjectId } from '../src/domain/types';
import battle from '../config/battle.json';
import heroesCfg from '../config/heroes.json';

const cfg: BattleConfig = { ...battle.pk };
const type = (id: string) => heroesCfg.types.find((t) => t.id === id)!;
const hero = (id: 'attack' | 'balance' | 'defense') => ({ maxHp: type(id).maxHp, attackDamage: type(id).attackDamage });

let qn = 0;
const snap = (subjectId: SubjectId = 'physics'): QuestionSnapshot => ({
  questionId: `T-${++qn}`,
  revision: 1,
  subjectId,
  type: 'single_choice',
  stem: 'stem',
  options: [
    { id: 'o1', text: 'a' },
    { id: 'o2', text: 'b' },
    { id: 'o3', text: 'c' },
    { id: 'o4', text: 'd' }
  ],
  correctOptionId: 'o3',
  explanation: 'x'
});
const RIGHT = 'o3';
const WRONG = 'o1';

function setup(a: 'attack' | 'balance' | 'defense' = 'balance', b: 'attack' | 'balance' | 'defense' = 'balance', overrides: Partial<BattleConfig> = {}) {
  const queue: RoundQuestions[] = [];
  const provider = { next: () => queue.shift() ?? ({ A: snap(), B: snap() } as RoundQuestions) };
  const e = new BattleEngine({ config: { ...cfg, ...overrides }, heroes: { A: hero(a), B: hero(b) }, provider });
  const events: BattleEvent[] = [];
  e.on((ev) => events.push(ev));
  let t = 0;
  const api = {
    e,
    events,
    queue,
    now: () => t,
    go(ms: number) {
      t += ms;
      e.tick(t);
    },
    open() {
      e.start(t);
      api.go(cfg.readyMs);
    },
    ans(side: 'A' | 'B', opt: string, after = 0) {
      t += after;
      return e.submit(side, opt, t);
    },
    toNextRound() {
      api.go(cfg.resolutionMs);
    }
  };
  return api;
}

const attacks = (evs: BattleEvent[]) => evs.filter((x) => x.type === 'attack') as Extract<BattleEvent, { type: 'attack' }>[];

describe('核心规则 G05-G08', () => {
  it('G05 先后答对：先答对方攻击一次，补答正确计入连击', () => {
    const s = setup();
    s.open();
    expect(s.ans('A', RIGHT, 1000)).toBe(true);
    expect(s.e.phase).toBe('FOLLOWUP_WINDOW');
    expect(s.ans('B', RIGHT, 500)).toBe(true);
    expect(attacks(s.events)).toHaveLength(1);
    expect(s.e.fighters.B.hp).toBe(120 - 15);
    expect(s.e.fighters.A.hp).toBe(120);
    expect(s.e.fighters.B.streak).toBe(1);
    const closed = s.events.find((x) => x.type === 'round_closed') as Extract<BattleEvent, { type: 'round_closed' }>;
    expect(closed.summary.answers.B.status).toBe('correct');
    expect(closed.summary.answers.B.gotAttack).toBe(false);
  });

  it('G06 先答错、后答对：错误不扣自身血，对方正常攻击', () => {
    const s = setup();
    s.open();
    s.ans('A', WRONG, 800);
    expect(s.e.fighters.A.hp).toBe(120);
    expect(s.e.phase).toBe('QUESTION_OPEN');
    s.ans('B', RIGHT, 800);
    expect(s.e.fighters.A.hp).toBe(105);
    expect(s.e.phase).toBe('ROUND_RESOLUTION');
  });

  it('G07 双方错误/超时/错误加超时：无伤害，记录正确', () => {
    const s = setup();
    s.open();
    s.ans('A', WRONG, 100);
    s.ans('B', WRONG, 100);
    expect(attacks(s.events)).toHaveLength(0);
    s.toNextRound();
    s.go(cfg.questionTimeMs + 1);
    let closed = s.events.filter((x) => x.type === 'round_closed') as Extract<BattleEvent, { type: 'round_closed' }>[];
    expect(closed[1].summary.answers.A.status).toBe('unanswered');
    expect(closed[1].summary.answers.A.reason).toBe('timeout');
    s.toNextRound();
    s.ans('A', WRONG, 100);
    s.go(cfg.questionTimeMs + 1);
    closed = s.events.filter((x) => x.type === 'round_closed') as Extract<BattleEvent, { type: 'round_closed' }>[];
    expect(closed[2].summary.answers.A.status).toBe('wrong');
    expect(closed[2].summary.answers.B.status).toBe('unanswered');
    expect(s.e.fighters.A.hp).toBe(120);
    expect(s.e.fighters.B.hp).toBe(120);
  });

  it('G08 重复提交：同一人同回合仅首次有效', () => {
    const s = setup();
    s.open();
    expect(s.ans('A', RIGHT, 300)).toBe(true);
    expect(s.ans('A', RIGHT, 10)).toBe(false);
    expect(s.ans('A', WRONG, 10)).toBe(false);
    expect(attacks(s.events)).toHaveLength(1);
    expect(s.e.fighters.B.hp).toBe(105);
  });

  it('补答窗口最长4秒且不超过原截止时间', () => {
    const s = setup();
    s.open();
    s.ans('A', RIGHT, 1000);
    expect(s.e.questionRemainingMs()).toBe(4000);
    s.go(4001);
    expect(s.e.phase).toBe('ROUND_RESOLUTION');
    const closed = s.events.find((x) => x.type === 'round_closed') as Extract<BattleEvent, { type: 'round_closed' }>;
    expect(closed.summary.answers.B.reason).toBe('followup_expired');

    const t = setup();
    t.open();
    t.go(11_000);
    t.ans('A', RIGHT, 0);
    expect(t.e.questionRemainingMs()).toBe(1000);
    expect(t.ans('B', RIGHT, 1001)).toBe(false);
  });
});

describe('英雄属性与大招 G09-G13', () => {
  it('G09 三类英雄血量与伤害与配置一致，同类一致', () => {
    for (const id of ['attack', 'balance', 'defense'] as const) {
      const s = setup(id, 'balance');
      expect(s.e.fighters.A.maxHp).toBe(type(id).maxHp);
      expect(s.e.fighters.A.damage).toBe(type(id).attackDamage);
    }
    expect([80, 120, 180]).toEqual(heroesCfg.types.map((t) => t.maxHp));
    expect([20, 15, 10]).toEqual(heroesCfg.types.map((t) => t.attackDamage));
    const byType = new Set(heroesCfg.heroes.map((h) => h.typeId));
    expect(byType.size).toBe(3);
    expect(heroesCfg.heroes).toHaveLength(12);
  });

  it('G10 连续三次正确后，下一次取得攻击权自动双倍', () => {
    const s = setup('balance', 'defense');
    s.open();
    for (let i = 0; i < 3; i++) {
      s.ans('A', RIGHT, 100);
      s.ans('B', WRONG, 100);
      s.toNextRound();
    }
    expect(s.e.fighters.A.ultimateReady).toBe(true);
    const hpBefore = s.e.fighters.B.hp;
    expect(hpBefore).toBe(180 - 45);
    s.ans('A', RIGHT, 100);
    expect(s.e.fighters.B.hp).toBe(hpBefore - 30);
    const last = attacks(s.events).at(-1)!;
    expect(last.ultimate).toBe(true);
  });

  it('第三次完成充能的那一题仍是普通攻击', () => {
    const s = setup('balance', 'defense');
    s.open();
    for (let i = 0; i < 3; i++) {
      s.ans('A', RIGHT, 100);
      s.ans('B', WRONG, 100);
      s.toNextRound();
    }
    const a = attacks(s.events);
    expect(a.map((x) => x.damage)).toEqual([15, 15, 15]);
  });

  it('G11 未抢到攻击权但答对，仍增加连击与充能', () => {
    const s = setup();
    s.open();
    for (let i = 0; i < 3; i++) {
      s.ans('B', RIGHT, 100);
      s.ans('A', RIGHT, 100);
      s.toNextRound();
    }
    expect(s.e.fighters.A.streak).toBe(3);
    expect(s.e.fighters.A.ultimateReady).toBe(true);
    expect(s.e.fighters.A.hp).toBe(120 - 45);
  });

  it('已就绪但未取得攻击权：保持就绪，不叠加', () => {
    const s = setup();
    s.open();
    for (let i = 0; i < 3; i++) {
      s.ans('A', RIGHT, 100);
      s.ans('B', WRONG, 100);
      s.toNextRound();
    }
    s.ans('B', RIGHT, 100);
    s.ans('A', RIGHT, 100);
    expect(s.e.fighters.A.ultimateReady).toBe(true);
    expect(s.e.fighters.A.charge).toBe(3);
    expect(s.e.fighters.A.streak).toBe(4);
  });

  it('G12 错误或超时清零连击与充能，保留最大连击', () => {
    const s = setup();
    s.open();
    for (let i = 0; i < 3; i++) {
      s.ans('A', RIGHT, 100);
      s.ans('B', WRONG, 100);
      s.toNextRound();
    }
    s.ans('A', WRONG, 100);
    s.ans('B', WRONG, 100);
    expect(s.e.fighters.A.streak).toBe(0);
    expect(s.e.fighters.A.charge).toBe(0);
    expect(s.e.fighters.A.ultimateReady).toBe(false);
    expect(s.e.fighters.A.maxStreak).toBe(3);
    s.toNextRound();
    for (let i = 0; i < 2; i++) {
      s.ans('A', RIGHT, 100);
      s.ans('B', WRONG, 100);
      s.toNextRound();
    }
    s.go(cfg.questionTimeMs + 1);
    expect(s.e.fighters.A.streak).toBe(0);
    expect(s.e.fighters.A.maxStreak).toBe(3);
  });

  it('G13 大招只消耗一次，释放题计作下一轮充能第1次', () => {
    const s = setup('attack', 'defense');
    s.open();
    for (let i = 0; i < 4; i++) {
      s.ans('A', RIGHT, 100);
      s.ans('B', WRONG, 100);
      s.toNextRound();
    }
    const a = attacks(s.events);
    expect(a.map((x) => x.ultimate)).toEqual([false, false, false, true]);
    expect(s.e.fighters.A.ultimateReady).toBe(false);
    expect(s.e.fighters.A.charge).toBe(1);
    expect(s.e.fighters.A.streak).toBe(4);
    for (let i = 0; i < 2; i++) {
      s.ans('A', RIGHT, 100);
      s.ans('B', WRONG, 100);
      s.toNextRound();
    }
    expect(s.e.fighters.A.ultimateReady).toBe(true);
    expect(attacks(s.events).filter((x) => x.ultimate)).toHaveLength(1);
  });
});

describe('终局 G14-G18', () => {
  it('正式双人 PK 每题 12 秒，整局有效比赛时间 90 秒', () => {
    const s = setup();
    s.open();
    expect(s.e.matchRemainingMs()).toBe(90_000);
    expect(s.e.questionRemainingMs()).toBe(12_000);
    expect(s.ans('A', WRONG, 11_000)).toBe(true);
    expect(s.ans('B', RIGHT, 1000)).toBe(true);
    s.go(78_001);
    expect(s.e.result).toMatchObject({ reason: 'timeout', durationMs: 90_000 });
  });

  it('G14 击败后锁定胜负，保留合法补答，不再出新题', () => {
    const s = setup('attack', 'attack');
    s.open();
    for (let i = 0; i < 3; i++) {
      s.ans('A', RIGHT, 100);
      s.ans('B', WRONG, 100);
      s.toNextRound();
    }
    // 第4次：大招 40 伤害，B 剩 80-60=20 → 被大招击败
    s.ans('A', RIGHT, 100);
    expect(s.e.fighters.B.hp).toBe(0);
    expect(s.e.phase).toBe('FOLLOWUP_WINDOW');
    expect(s.ans('B', RIGHT, 1000)).toBe(true);
    expect(s.e.phase).toBe('MATCH_FINISHED');
    expect(s.e.result?.winner).toBe('A');
    expect(s.e.result?.reason).toBe('ko');
    const opens = s.events.filter((x) => x.type === 'round_open').length;
    s.go(10_000);
    expect(s.events.filter((x) => x.type === 'round_open').length).toBe(opens);
  });

  it('G15 超时按血量比例结算：40/80 与 90/180 平局', () => {
    const s = setup('attack', 'defense', { matchTimeMs: 8000, questionTimeMs: 3000, resolutionMs: 500 });
    s.open();
    // A(进攻80) 被打到 40：需要 B 打 4 次*10。B(防御180) 被打到 90：A 打 90 → 不整除，改用手工设置
    s.e.fighters.A.hp = 40;
    s.e.fighters.B.hp = 90;
    s.go(8000 + 1);
    expect(s.e.phase).toBe('MATCH_FINISHED');
    expect(s.e.result?.winner).toBe('draw');
    expect(s.e.result?.reason).toBe('timeout');
  });

  it('G15b 血量比例不同则高者胜', () => {
    const s = setup('attack', 'defense', { matchTimeMs: 5000 });
    s.open();
    s.e.fighters.A.hp = 40;
    s.e.fighters.B.hp = 100;
    s.go(5001);
    expect(s.e.result?.winner).toBe('B');
  });

  it('G16 时间边界：截止前接受，截止后拒绝，不额外延长', () => {
    const s = setup('balance', 'balance', { matchTimeMs: 4000, questionTimeMs: 10000 });
    s.open();
    s.go(3999);
    expect(s.ans('A', RIGHT, 0)).toBe(true);
    s.go(10);
    expect(s.ans('B', RIGHT, 0)).toBe(false);
    expect(s.e.phase).toBe('MATCH_FINISHED');
    expect(s.e.result?.durationMs).toBe(4000);
  });

  it('G17 暂停与恢复：计时冻结，保留答案、血量与剩余时间', () => {
    const s = setup();
    s.open();
    s.ans('A', RIGHT, 1000);
    const remain = s.e.questionRemainingMs();
    const match = s.e.matchRemainingMs();
    s.e.pause(s.now());
    s.go(60_000);
    expect(s.e.questionRemainingMs()).toBe(remain);
    expect(s.e.matchRemainingMs()).toBe(match);
    expect(s.ans('B', RIGHT, 0)).toBe(false);
    s.e.resume(s.now());
    s.go(100);
    expect(s.e.questionRemainingMs()).toBe(remain - 100);
    expect(s.e.fighters.B.hp).toBe(105);
    expect(s.e.round?.answers.A?.status).toBe('correct');
    expect(s.ans('B', RIGHT, 0)).toBe(true);
  });

  it('G18 提前结束：未完成、已答记录保留，新局满血', () => {
    const s = setup();
    s.open();
    s.ans('A', RIGHT, 500);
    s.e.abort(s.now());
    expect(s.e.phase).toBe('MATCH_ABORTED');
    expect(s.e.result).toBeNull();
    const closed = s.events.find((x) => x.type === 'round_closed') as Extract<BattleEvent, { type: 'round_closed' }>;
    expect(closed.summary.interrupted).toBe(true);
    expect(closed.summary.answers.A.status).toBe('correct');
    expect(closed.summary.answers.B.status).toBe('interrupted');
    const fresh = setup();
    expect(fresh.e.fighters.A.hp).toBe(120);
    expect(fresh.e.fighters.A.streak).toBe(0);
  });

  it('题库耗尽时正常结算，不死循环', () => {
    const queue: RoundQuestions[] = [{ A: snap(), B: snap() }];
    const e = new BattleEngine({ config: cfg, heroes: { A: hero('balance'), B: hero('balance') }, provider: { next: () => queue.shift() ?? null } });
    e.start(0);
    e.tick(3000);
    e.submit('A', RIGHT, 3100);
    e.submit('B', WRONG, 3200);
    e.tick(3200 + cfg.resolutionMs + 1);
    expect(e.phase).toBe('MATCH_FINISHED');
    expect(e.result?.reason).toBe('questions_exhausted');
    expect(e.result?.winner).toBe('A');
  });

  it('同一时刻两次正确提交：按事件队列顺序，仅一次攻击', () => {
    const s = setup();
    s.open();
    const t = s.now();
    s.e.submit('B', RIGHT, t + 500);
    s.e.submit('A', RIGHT, t + 500);
    expect(attacks(s.events)).toHaveLength(1);
    expect(attacks(s.events)[0].attacker).toBe('B');
  });

  it('选项必须属于该方题目', () => {
    const s = setup();
    s.open();
    expect(s.ans('A', 'nope', 10)).toBe(false);
  });
});

describe('抽题与擂台 G01-G04 G19-G20', () => {
  const pool: Question[] = [];
  for (const sub of ['physics', 'classical', 'dictation', 'english', 'chinese'] as SubjectId[])
    for (let i = 0; i < 20; i++)
      pool.push({
        id: `${sub}-${i}`,
        revision: 1,
        subjectId: sub,
        type: 'single_choice',
        stem: `${sub}${i}`,
        options: ['o1', 'o2', 'o3', 'o4'].map((id) => ({ id, text: id + sub + i })),
        correctOptionId: 'o2',
        explanation: 'e'
      });

  it('G01 同学科：双方同题且选项排列一致', () => {
    const p = new PkSampler(pool, { A: 'physics', B: 'physics' }, mulberry32(1));
    expect(p.classification).toBe('same');
    for (let i = 0; i < 10; i++) {
      const r = p.next()!;
      expect(r.A).toEqual(r.B);
      expect(r.A.subjectId).toBe('physics');
    }
  });

  it('G02 跨学科：各自所选学科', () => {
    const p = new PkSampler(pool, { A: 'physics', B: 'english' }, mulberry32(2));
    expect(p.classification).toBe('cross');
    for (let i = 0; i < 10; i++) {
      const r = p.next()!;
      expect(r.A.subjectId).toBe('physics');
      expect(r.B.subjectId).toBe('english');
    }
  });

  it('G03 双方全科：同题，每3轮各出一科，跳过历史分类', () => {
    const p = new PkSampler(pool, { A: 'all', B: 'all' }, mulberry32(3));
    expect(p.classification).toBe('same');
    for (let k = 0; k < 6; k++) {
      const round = Array.from({ length: 3 }, () => p.next()!);
      round.forEach((r) => expect(r.A).toEqual(r.B));
      expect(new Set(round.map((r) => r.A.subjectId))).toEqual(new Set(['physics', 'chinese', 'english']));
    }
  });

  it('语文同科对战从统一语文题库发出同一题', () => {
    const p = new PkSampler(pool, { A: 'chinese', B: 'chinese' }, mulberry32(4));
    expect(p.classification).toBe('same');
    const round = p.next()!;
    expect(round.A.subjectId).toBe('chinese');
    expect(round.A).toEqual(round.B);
  });

  it('G04 单科对全科：整局为跨学科', () => {
    const p = new PkSampler(pool, { A: 'physics', B: 'all' }, mulberry32(4));
    expect(p.classification).toBe('cross');
  });

  it('G20 单局无重复题；打乱后正确选项ID仍有效；题库耗尽返回null', () => {
    const p = new PkSampler(pool, { A: 'physics', B: 'physics' }, mulberry32(5));
    const seen = new Set<string>();
    for (let r = p.next(); r; r = p.next()) {
      expect(seen.has(r.A.questionId)).toBe(false);
      seen.add(r.A.questionId);
      expect(r.A.options.find((o) => o.id === r.A.correctOptionId)).toBeTruthy();
    }
    expect(seen.size).toBe(20);
    const q = snapshotQuestion(pool[0], mulberry32(9));
    expect(q.options.find((o) => o.id === q.correctOptionId)?.text).toBe('o2physics0');
  });

  it('判断题选项顺序固定', () => {
    const tf: Question = {
      id: 'TF-1', revision: 1, subjectId: 'physics', type: 'true_false', stem: 's',
      options: [{ id: 'true', text: '正确' }, { id: 'false', text: '错误' }], correctOptionId: 'false', explanation: 'e'
    };
    for (let i = 0; i < 20; i++) expect(snapshotQuestion(tf, mulberry32(i)).options.map((o) => o.id)).toEqual(['true', 'false']);
  });

  it('G19 擂台赛：守擂连胜、挑战者替换、平局与未完成', () => {
    const a = new ArenaSession('x');
    expect(a.record('s1', 's2', 'draw')).toMatchObject({ championId: null, streak: 0 });
    expect(a.record('s1', 's2', 'A')).toMatchObject({ championId: 's1', streak: 1 });
    expect(a.record('s1', 's3', 'A')).toMatchObject({ championId: 's1', streak: 2 });
    expect(a.record('s1', 's4', 'aborted')).toMatchObject({ championId: 's1', streak: 2 });
    expect(a.record('s1', 's4', 'draw')).toMatchObject({ championId: 's1', streak: 0 });
    expect(a.record('s1', 's4', 'B')).toMatchObject({ championId: 's4', streak: 1 });
    expect(a.record('s5', 's4', 'A')).toMatchObject({ championId: 's5', streak: 1 });
    a.end();
    expect(a.state()).toMatchObject({ championId: null, streak: 0 });
  });
});

describe('输入', () => {
  it('左方 QWAS，右方 UIJK，长按忽略，判断题仅前两键有效', () => {
    const n = { A: 4, B: 2 };
    expect(mapKey(DEFAULT_KEYMAP, 'Q', false, n)).toEqual({ side: 'A', index: 0 });
    expect(mapKey(DEFAULT_KEYMAP, 's', false, n)).toEqual({ side: 'A', index: 3 });
    expect(mapKey(DEFAULT_KEYMAP, 'i', false, n)).toEqual({ side: 'B', index: 1 });
    expect(mapKey(DEFAULT_KEYMAP, 'j', false, n)).toBeNull();
    expect(mapKey(DEFAULT_KEYMAP, 'q', true, n)).toBeNull();
  });
});
