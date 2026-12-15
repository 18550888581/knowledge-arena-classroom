import type { Question, QuestionSnapshot, Side } from '../domain/types';
import { compareHpRatio } from './combat';

export interface DuelRound {
  roundNo: number;
  attacker: Side | null;
  damage: number;
  ultimate: boolean;
}

export function traceHp(start: Record<Side, number>, rounds: DuelRound[]) {
  type Leader = Side | 'draw';
  let lastLead: Side | null = null;
  const hp = { ...start };
  const frames: Array<DuelRound & { hp: typeof hp; leader: Leader; turn: boolean }> = [
    { hp: { ...hp }, leader:'draw', turn:false, roundNo:0, attacker:null, damage:0, ultimate:false }
  ];
  for (const r of rounds) {
    if (r.attacker) {
      const side = r.attacker === 'A' ? 'B' : 'A';
      hp[side] = Math.max(0, hp[side] - r.damage);
    }
    const diff = compareHpRatio({hp:hp.A, maxHp:start.A}, {hp:hp.B, maxHp:start.B});
    const leader: Leader = diff > 0 ? 'A' : diff < 0 ? 'B' : 'draw';
    const turn = !!lastLead && leader !== 'draw' && leader !== lastLead;
    if (leader !== 'draw') lastLead = leader;
    frames.push({ ...r, hp: { ...hp }, leader, turn });
  }
  return frames;
}

export interface Attempt { status: string; question: QuestionSnapshot; voided?: boolean }

export function retryPool(bank: Question[], attempts: Attempt[]) {
  const byId = new Map(bank.map(q => [q.id, q]));
  const pool = new Set<Question>();
  for (const a of attempts) {
    const q = byId.get(a.question.questionId);
    if (a.status === 'wrong' && !a.voided && q?.revision === a.question.revision) pool.add(q);
  }
  return [...pool];
}
