import { describe, expect, it } from 'vitest';
import { createGame, focusBank, makeDeck, move, points, requeue, type Plan } from '../src/core/relay';
import type { Question, SubjectId } from '../src/domain/types';
import { mulberry32 } from '../src/services/questionSampler';

const bank = (['physics', 'english', 'chinese'] as SubjectId[]).flatMap((subjectId) =>
  Array.from({length: 7}, (_, i): Question => ({
    id: subjectId + i, revision: 1, subjectId, type: 'single_choice', stem: '题' + i, explanation: '解析',
    options: ['a', 'b', 'c', 'd'].map(id => ({ id, text: id })), correctOptionId: 'a'
  })));
const plan: Plan = { subject: 'all', count: 6, seconds: 15, roll: true, focus: false };
const deck = makeDeck(bank, plan, mulberry32(5));
const start = () => createGame(deck, plan, ['A', 'B', 'C'], 100, mulberry32(42));

describe('全班接力', () => {
  it('全科按三题一个循环，局内不重复，不在原题上重排选项', () => {
    expect(new Set(deck.map(q => q.questionId)).size).toBe(6);
    for (const offset of [0, 3]) expect(new Set(deck.slice(offset, offset + 3).map(q => q.subjectId)).size).toBe(3);
    expect(makeDeck(bank, plan, mulberry32(5))).toEqual(deck);
    expect(bank[0].options[0].id).toBe('a');
  });
  it('单科题少时不补入其他题，已更新版本不沿用旧错因', () => {
    const selected = focusBank(bank, [{ id: 'physics0', revision: 1 }, { id: 'physics1', revision: 2 }, { id: 'english1', revision: 1 }]);
    const list = makeDeck(selected, { ...plan, subject: 'physics' }, mulberry32(9));
    expect(list.map(q => q.questionId)).toEqual(['physics0']);
    expect(makeDeck([], plan)).toEqual([]);
  });
  it('截止瞬间仍可提交，同题连按、非法选项、过期事件不重复计分', () => {
    const g = start();
    const play = { type: 'pick', index: 0, option: 'a', now: 15100 } as const;
    expect(move(g, { ...play, option: 'x' })).toBe(g);
    const ok = move(g, play);
    expect(points(ok)).toMatchObject({ correct: 1, streak: 1, target: 4 });
    expect(move(ok, play)).toBe(ok);
    const next = move(ok, { type: 'next', index: 0, now: 15200 });
    expect(move(next, play)).toBe(next);
    expect(move(next, { type: 'next', index: 0, now: 15210 })).toBe(next);
    expect(next.deadline).toBe(30200);
  });
  it('倒计时过期自动判超时，讲评前不翻题，重练只取失分题', () => {
    const late = move(start(), { type: 'pick', index: 0, option: 'a', now: 15101 });
    expect(late.answers[0].status).toBe('timeout');
    expect(move(late, { type: 'tick', index: 0, now: 50000 })).toBe(late);
    expect(requeue(late, mulberry32(10)).map(q=>q.questionId)).toEqual([deck[0].questionId]);
  });
  it('暂停冻结，不限时不会被动揭晓，可手动查看答案', () => {
    const paused = move(start(), { type: 'pause', now: 10100 });
    expect(move(paused, {type:'pick', option:'a', now: 22100, index:0})).toBe(paused);
    expect(move(paused, {type:'resume', now:22100}).deadline).toBe(27100);
    const open = createGame(deck, { ...plan, seconds:0, roll:false }, ['A'], 0);
    expect(open.queue).toEqual([]);
    expect(move(open, {type:'tick', index:0, now:888888})).toBe(open);
    expect(move(open, {type:'pick', index:0, now:888888, option:null}).answers[0].status).toBe('shown');
  });
  it('轮答公平抽签、换人不加时，最后一题讲评后才结算', () => {
    let g = start();
    const turn = move(g, {type:'swap', index:0, now:105});
    expect(turn.queue[0]).not.toBe(g.queue[0]);
    expect(turn.deadline).toBe(g.deadline);
    const drawn = [];
    for (let i = 0; i < 6; i++) {
      drawn.push(g.queue[0]);
      g = move(g, { type:'pick', index:i, now:200+i*20, option:i===3?'b':'a' });
      expect(g.done).toBe(false);
      g = move(g, { type:'next', index:i, now:210+i*20 });
    }
    expect(new Set(drawn.slice(0,3)).size).toBe(3);
    expect(new Set(drawn.slice(3,6)).size).toBe(3);
    expect(g.done).toBe(true);
    expect(points(g)).toMatchObject({correct:5, best:3, streak:2});
    expect(requeue(g).map(q=>q.questionId)).toEqual([deck[3].questionId]);
  });
});
