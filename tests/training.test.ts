import { describe, expect, it } from 'vitest';
import { TrainingEngine, type TrainingConfig, type TrainingEvent } from '../src/core/trainingEngine';
import type { QuestionSnapshot } from '../src/domain/types';
import battle from '../config/battle.json';

let n = 0;
const q = (): QuestionSnapshot => ({
  questionId: `S-${++n}`, revision: 1, subjectId: 'english', type: 'single_choice', stem: 's',
  options: ['o1', 'o2', 'o3', 'o4'].map((id) => ({ id, text: id })), correctOptionId: 'o2', explanation: 'e'
});
const mk = (mode: 'campaign' | 'timed' | 'review', hero: { maxHp: number; attackDamage: number }, over: Partial<TrainingConfig> = {}, limit = Infinity) => {
  const s = battle.solo;
  const base = { campaign: s.campaign, timed: s.timed, review: s.review }[mode] as Record<string, number>;
  const config: TrainingConfig = {
    mode, readyMs: base.readyMs,
    totalTimeMs: base.totalTimeMs ?? null, questionTimeMs: base.questionTimeMs ?? null,
    enemyHp: base.enemyHp ?? null, maxQuestions: base.maxQuestions ?? null,
    resolutionCorrectMs: base.resolutionCorrectMs, resolutionWrongMs: base.resolutionWrongMs,
    chargeNeeded: s.chargeNeeded, ultimateMultiplier: s.ultimateMultiplier, ...over
  };
  let served = 0;
  const e = new TrainingEngine({ config, hero, provider: { next: () => (served++ < limit ? q() : null) } });
  const events: TrainingEvent[] = [];
  e.on((x) => events.push(x));
  let t = 0;
  const api = {
    e, events,
    go(ms: number) { t += ms; e.tick(t); },
    start() { e.start(t); api.go(config.readyMs); },
    ans(o: string, after = 0) { t += after; return e.submit(o, t); },
    next(correct: boolean) { api.go(correct ? config.resolutionCorrectMs : config.resolutionWrongMs); }
  };
  return api;
};

it.each(['campaign', 'timed'] as const)('%s 的单题截止为 12 秒', (mode) => {
  const s = mk(mode, { maxHp: 120, attackDamage: 15 });
  s.start();
  expect(s.e.questionRemainingMs()).toBe(12_000);
  expect(s.ans('o2', 12_000)).toBe(true);
  s.next(true);
  expect(s.ans('o2', 12_001)).toBe(false);
});

describe('单人闯关 C05', () => {
  it('答对攻击、答错不扣学生血，击败敌人即通关', () => {
    const s = mk('campaign', { maxHp: 120, attackDamage: 15 });
    s.start();
    s.ans('o1', 100);
    expect(s.e.fighter.hp).toBe(120);
    expect(s.e.enemyHp).toBe(100);
    s.next(false);
    for (let i = 0; i < 20 && !s.e.finished; i++) {
      s.ans('o2', 100);
      if (!s.e.finished) s.next(true);
    }
    expect(s.e.result?.cleared).toBe(true);
    expect(s.e.result?.reason).toBe('cleared');
    expect(s.e.fighter.hp).toBe(120);
    expect(s.e.result?.wrong).toBe(1);
  });

  it('180秒到时未通关', () => {
    const s = mk('campaign', { maxHp: 180, attackDamage: 10 });
    s.start();
    s.go(180_000 + 10);
    expect(s.e.result?.cleared).toBe(false);
    expect(s.e.result?.reason).toBe('time_up');
  });

  it('大招在闯关中同样按充能释放', () => {
    const s = mk('campaign', { maxHp: 80, attackDamage: 20 }, { enemyHp: 1000 });
    s.start();
    for (let i = 0; i < 4; i++) { s.ans('o2', 50); s.next(true); }
    const atk = s.events.filter((x) => x.type === 'attack') as Extract<TrainingEvent, { type: 'attack' }>[];
    expect(atk.map((x) => x.damage)).toEqual([20, 20, 20, 40]);
  });
});

describe('60秒限时挑战 C06', () => {
  it('训练截止截断的题保留回放，但不重复计入未作答统计', () => {
    const s = mk('timed', { maxHp: 120, attackDamage: 15 }, { totalTimeMs: 16000 });
    s.start();
    s.go(16001);
    const closed = s.events.filter(e => e.type === 'round_closed');
    expect(closed.map(e => e.summary.reason)).toEqual(['timeout', 'time_up']);
    expect(s.e.result).toMatchObject({ rounds: 2, unanswered: 1, correct: 0, wrong: 0 });
  });

  it('按正确题数记录，伤害数值不影响得分', () => {
    const run = (hero: { maxHp: number; attackDamage: number }) => {
      const s = mk('timed', hero);
      s.start();
      let i = 0;
      while (!s.e.finished && i++ < 200) {
        s.ans(i % 4 === 0 ? 'o1' : 'o2', 1000);
        if (!s.e.finished) s.next(i % 4 !== 0);
      }
      return s.e.result!;
    };
    const a = run({ maxHp: 80, attackDamage: 20 });
    const b = run({ maxHp: 180, attackDamage: 10 });
    expect(a.correct).toBe(b.correct);
    expect(a.reason).toBe('time_up');
    expect(a.wrong).toBeGreaterThan(0);
  });

  it('单题不超过剩余时间，截止时刻的未答题不计作未作答之外的“答对”', () => {
    const s = mk('timed', { maxHp: 120, attackDamage: 15 });
    s.start();
    s.ans('o2', 59_000);
    s.next(true);
    s.go(100);
    expect(s.e.questionRemainingMs()).toBeLessThanOrEqual(450);
    s.go(1000);
    expect(s.e.finished).toBe(true);
    expect(s.e.result?.correct).toBe(1);
  });
});

describe('错题试炼 C07', () => {
  it('手动讲评允许读完解析后再翻页，最后一题同样等待确认', () => {
    const s = mk('review', { maxHp: 120, attackDamage: 15 }, { manualFeedback: true }, 1);
    s.start();
    s.ans('o1', 100);
    s.go(60_000);
    expect(s.e.phase).toBe('ROUND_RESOLUTION');
    expect(s.ans('o2')).toBe(false);
    s.e.skipResolution(80_000);
    expect(s.e.result).toMatchObject({ wrong: 1, rounds: 1 });
  });
  it('限定题数，不限时，题不足时全部抽取并正常结束', () => {
    const s = mk('review', { maxHp: 120, attackDamage: 15 }, {}, 3);
    s.start();
    s.go(120_000);
    expect(s.e.phase).toBe('QUESTION_OPEN');
    s.ans('o2'); s.next(true);
    s.ans('o1'); s.next(false);
    s.ans('o2'); s.next(true);
    expect(s.e.result?.reason).toBe('completed');
    expect(s.e.result).toMatchObject({ correct: 2, wrong: 1, rounds: 3 });
  });

  it('无题时直接结束，不造假', () => {
    const s = mk('review', { maxHp: 120, attackDamage: 15 }, {}, 0);
    s.start();
    expect(s.e.finished).toBe(true);
    expect(s.e.result?.rounds).toBe(0);
  });

  it('暂停冻结限时挑战计时', () => {
    const s = mk('timed', { maxHp: 120, attackDamage: 15 });
    s.start();
    s.go(5000);
    const left = s.e.totalRemainingMs();
    s.e.pause(0);
    s.go(100_000);
    expect(s.e.totalRemainingMs()).toBe(left);
  });
});
