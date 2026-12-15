import { describe, expect, it } from 'vitest';
import { sampleDuel } from '../scripts/demo-match';
import { traceHp, retryPool } from '../src/core/debrief';
import type { Question, QuestionSnapshot } from '../src/domain/types';

describe('战局回放', () => {
  it('离线反超示例由对战引擎生成，双方有一道共同错题，回放与结算一致', () => {
    const bank = Array.from({ length: 12 }, (_, i): Question => ({
      id: 'p' + i, subjectId: 'physics', type: 'true_false', stem: '例题', revision: 1,
      options: [{id:'a', text:'正确'}, {id:'b', text:'错误'}], correctOptionId:'a', explanation:'解析'
    }));
    const { events, result } = sampleDuel(bank);
    const rounds = events.filter(e => e.type === 'round_closed').map(e => e.summary);
    const frames = traceHp(result.maxHp, rounds);
    expect(result.winner).toBe('A');
    expect(rounds.filter(r => r.answers.A.status === 'wrong' && r.answers.B.status === 'wrong')).toHaveLength(1);
    expect(frames.at(-1)).toMatchObject({ hp: result.hp, turn: true, ultimate: true, roundNo: 7 });
  });
  it('两边各按自己的初始生命计算，记录平手、先后反超与溢出伤害', () => {
    const frames = traceHp({ A: 80, B: 180 }, [
      { roundNo: 1, attacker: 'A', damage: 20, ultimate: false },
      { roundNo: 2, attacker: null, damage: 0, ultimate: false },
      { roundNo: 3, attacker: 'B', damage: 10, ultimate: false },
      { roundNo: 4, attacker: 'A', damage: 40, ultimate: true },
      { roundNo: 5, attacker: 'B', damage: 100, ultimate: true }
    ]);
    expect(frames.map(r => r.leader)).toEqual(['draw','A','A','B','A','B']);
    expect(frames[2].hp).toEqual({A:80, B:160});
    expect(frames[3].turn).toBe(true);
    expect(frames.at(-1)?.hp.A).toBe(0);
    expect(frames[0].hp).toEqual({A:80, B:180});
  });
  it('战平后反超也能识别，同比分值按比例判定', () => {
    const frames = traceHp({ A: 80, B: 180 }, [
      { roundNo: 1, attacker: 'A', damage: 90, ultimate: false },
      { roundNo: 2, attacker: 'B', damage: 40, ultimate: false },
      { roundNo: 3, attacker: 'B', damage: 10, ultimate: false }
    ]);
    expect(frames[2].leader).toBe('draw');
    expect(frames[3].turn).toBe(true);
  });
  it('只练本局错题，去重并跳过作废、下架、未作答和已有新版的题目', () => {
    const bank = ['a','b','c','d'].map(id => ({id,revision:1} as Question));
    const wrong = (questionId: string, revision=1) => ({status:'wrong', question:{ questionId,revision } as QuestionSnapshot});
    expect(retryPool(bank, [wrong('d'), wrong('d'), { ...wrong('b'), status:'unanswered' },
      { ...wrong('c'), voided:true }, wrong('a',2), wrong('e')])).toEqual([bank[3]]);
  });
});
