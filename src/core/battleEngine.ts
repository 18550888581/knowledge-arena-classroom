import type { AnswerStatus, HeroSnapshot, QuestionSnapshot, Side, UnansweredReason } from '../domain/types';
import { applyCorrect, applyDamage, applyMiss, compareHpRatio, createFighter, isLowHp, type Fighter } from './combat';

export interface BattleConfig {
  readyMs: number;
  questionTimeMs: number;
  followupMs: number;
  matchTimeMs: number;
  resolutionMs: number;
  chargeNeeded: number;
  ultimateMultiplier: number;
}

export interface RoundQuestions {
  A: QuestionSnapshot;
  B: QuestionSnapshot;
}

export interface QuestionProvider {
  next(): RoundQuestions | null;
}

export type BattlePhase =
  | 'SETUP'
  | 'READY'
  | 'QUESTION_OPEN'
  | 'FOLLOWUP_WINDOW'
  | 'ROUND_RESOLUTION'
  | 'MATCH_FINISHED'
  | 'MATCH_ABORTED';

export interface RoundAnswer {
  status: AnswerStatus;
  reason?: UnansweredReason;
  optionId: string | null;
  elapsedMs: number | null;
  gotAttack: boolean;
  answeredAt: number | null;
  question: QuestionSnapshot;
}

export interface RoundSummary {
  roundNo: number;
  openedAt: number;
  deadline: number;
  attacker: Side | null;
  damage: number;
  ultimate: boolean;
  interrupted: boolean;
  answers: Record<Side, RoundAnswer>;
}

export interface BattleResult {
  winner: Side | 'draw';
  reason: 'ko' | 'timeout' | 'questions_exhausted';
  hp: Record<Side, number>;
  maxHp: Record<Side, number>;
  maxStreak: Record<Side, number>;
  durationMs: number;
  rounds: number;
}

export type BattleEvent =
  | { type: 'ready'; at: number }
  | { type: 'round_open'; at: number; roundNo: number; questions: RoundQuestions; deadline: number }
  | {
      type: 'answer';
      at: number;
      roundNo: number;
      side: Side;
      status: 'correct' | 'wrong';
      optionId: string;
      elapsedMs: number;
      gotAttack: boolean;
      question: QuestionSnapshot;
      streak: number;
    }
  | { type: 'attack'; at: number; roundNo: number; attacker: Side; defender: Side; damage: number; ultimate: boolean; defenderHp: number }
  | { type: 'ultimate_ready'; at: number; side: Side }
  | { type: 'low_hp'; at: number; side: Side }
  | { type: 'followup_open'; at: number; roundNo: number; deadline: number }
  | { type: 'round_closed'; at: number; summary: RoundSummary }
  | { type: 'finished'; at: number; result: BattleResult }
  | { type: 'aborted'; at: number }
  | { type: 'paused'; at: number }
  | { type: 'resumed'; at: number };

interface RoundState {
  no: number;
  openedAt: number;
  deadline: number;
  followupDeadline: number | null;
  questions: RoundQuestions;
  answers: Partial<Record<Side, RoundAnswer>>;
  attacker: Side | null;
  damage: number;
  ultimate: boolean;
}

const other = (s: Side): Side => (s === 'A' ? 'B' : 'A');
const SIDES: Side[] = ['A', 'B'];

export interface BattleOptions {
  config: BattleConfig;
  heroes: Record<Side, Pick<HeroSnapshot, 'maxHp' | 'attackDamage'>>;
  provider: QuestionProvider;
}

export class BattleEngine {
  readonly config: BattleConfig;
  private provider: QuestionProvider;
  phase: BattlePhase = 'SETUP';
  paused = false;
  gameTime = 0;
  fighters: Record<Side, Fighter>;
  round: RoundState | null = null;
  result: BattleResult | null = null;
  roundCount = 0;
  private lastNow = 0;
  private readyUntil = 0;
  private resolutionUntil = 0;
  private matchStart: number | null = null;
  private matchDeadline = Infinity;
  private listeners: Array<(e: BattleEvent) => void> = [];
  private lowHpAnnounced: Record<Side, boolean> = { A: false, B: false };

  constructor(opts: BattleOptions) {
    this.config = opts.config;
    this.provider = opts.provider;
    this.fighters = { A: createFighter(opts.heroes.A), B: createFighter(opts.heroes.B) };
  }

  on(fn: (e: BattleEvent) => void): () => void {
    this.listeners.push(fn);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== fn);
    };
  }

  private emit(e: BattleEvent) {
    for (const l of this.listeners) l(e);
  }

  get finished() {
    return this.phase === 'MATCH_FINISHED' || this.phase === 'MATCH_ABORTED';
  }

  start(now: number) {
    if (this.phase !== 'SETUP') return;
    this.lastNow = now;
    this.phase = 'READY';
    this.readyUntil = this.gameTime + this.config.readyMs;
    this.emit({ type: 'ready', at: this.gameTime });
  }

  tick(now: number) {
    const dt = Math.max(0, now - this.lastNow);
    this.lastNow = Math.max(this.lastNow, now);
    if (this.paused || this.finished || this.phase === 'SETUP') return;
    this.advanceTo(this.gameTime + dt);
  }

  pause(now: number) {
    if (this.paused || this.finished || this.phase === 'SETUP') return;
    this.tick(now);
    if (this.finished) return;
    this.paused = true;
    this.emit({ type: 'paused', at: this.gameTime });
  }

  resume(now: number) {
    if (!this.paused) return;
    this.lastNow = now;
    this.paused = false;
    this.emit({ type: 'resumed', at: this.gameTime });
  }

  abort(now: number) {
    if (this.finished || this.phase === 'SETUP') return;
    if (!this.paused) this.tick(now);
    if (this.finished) return;
    if (this.round) {
      const r = this.round;
      this.emit({ type: 'round_closed', at: this.gameTime, summary: this.summarize(r, true) });
      this.round = null;
    }
    this.phase = 'MATCH_ABORTED';
    this.emit({ type: 'aborted', at: this.gameTime });
  }

  /** 提交答案。返回是否被接受。 */
  submit(side: Side, optionId: string, now: number): boolean {
    if (this.paused || this.finished) return false;
    this.tick(now);
    if (this.finished || this.paused) return false;
    const r = this.round;
    if (!r || (this.phase !== 'QUESTION_OPEN' && this.phase !== 'FOLLOWUP_WINDOW')) return false;
    if (r.answers[side]) return false;
    const deadline = this.phase === 'FOLLOWUP_WINDOW' ? r.followupDeadline! : r.deadline;
    if (this.gameTime > deadline) return false;
    const q = r.questions[side];
    if (!q.options.some((o) => o.id === optionId)) return false;

    const correct = optionId === q.correctOptionId;
    const f = this.fighters[side];
    const elapsedMs = this.gameTime - r.openedAt;
    let gotAttack = false;
    let outcome: ReturnType<typeof applyCorrect> | null = null;
    if (correct) {
      gotAttack = r.attacker === null;
      outcome = applyCorrect(f, this.config, gotAttack);
    } else {
      applyMiss(f);
    }
    r.answers[side] = {
      status: correct ? 'correct' : 'wrong',
      optionId,
      elapsedMs,
      gotAttack,
      answeredAt: this.gameTime,
      question: q
    };
    this.emit({
      type: 'answer',
      at: this.gameTime,
      roundNo: r.no,
      side,
      status: correct ? 'correct' : 'wrong',
      optionId,
      elapsedMs,
      gotAttack,
      question: q,
      streak: f.streak
    });
    if (outcome?.becameReady) this.emit({ type: 'ultimate_ready', at: this.gameTime, side });

    if (gotAttack && outcome) {
      const defender = other(side);
      const hp = applyDamage(this.fighters[defender], outcome.damage);
      r.attacker = side;
      r.damage = outcome.damage;
      r.ultimate = outcome.ultimate;
      this.emit({
        type: 'attack',
        at: this.gameTime,
        roundNo: r.no,
        attacker: side,
        defender,
        damage: outcome.damage,
        ultimate: outcome.ultimate,
        defenderHp: hp
      });
      this.checkLowHp(defender);
    }

    if (r.answers.A && r.answers.B) {
      this.closeRound();
    } else if (gotAttack) {
      r.followupDeadline = Math.min(r.deadline, this.gameTime + this.config.followupMs, this.matchDeadline);
      this.phase = 'FOLLOWUP_WINDOW';
      this.emit({ type: 'followup_open', at: this.gameTime, roundNo: r.no, deadline: r.followupDeadline });
    }
    return true;
  }

  private checkLowHp(side: Side) {
    if (!this.lowHpAnnounced[side] && isLowHp(this.fighters[side])) {
      this.lowHpAnnounced[side] = true;
      this.emit({ type: 'low_hp', at: this.gameTime, side });
    }
  }

  private advanceTo(target: number) {
    for (let guard = 0; guard < 64; guard++) {
      if (this.finished) break;
      const t = this.nextTimer();
      if (t === null || !t.due(target)) break;
      this.gameTime = Math.max(this.gameTime, t.at);
      t.fire();
    }
    if (!this.finished) this.gameTime = Math.max(this.gameTime, target);
  }

  private nextTimer(): { at: number; due: (target: number) => boolean; fire: () => void } | null {
    switch (this.phase) {
      case 'READY':
        return { at: this.readyUntil, due: (x) => x >= this.readyUntil, fire: () => this.openRound(this.readyUntil) };
      case 'QUESTION_OPEN': {
        const d = this.round!.deadline;
        return { at: d, due: (x) => x > d, fire: () => this.closeRound() };
      }
      case 'FOLLOWUP_WINDOW': {
        const d = this.round!.followupDeadline!;
        return { at: d, due: (x) => x > d, fire: () => this.closeRound() };
      }
      case 'ROUND_RESOLUTION': {
        const end = Math.min(this.resolutionUntil, this.matchDeadline);
        return {
          at: end,
          due: (x) => (end === this.matchDeadline ? x > end : x >= end),
          fire: () => (this.resolutionUntil >= this.matchDeadline ? this.finish('timeout') : this.openRound(this.resolutionUntil))
        };
      }
      default:
        return null;
    }
  }

  private openRound(at: number) {
    const questions = this.provider.next();
    if (!questions) {
      this.finish('questions_exhausted');
      return;
    }
    if (this.matchStart === null) {
      this.matchStart = at;
      this.matchDeadline = at + this.config.matchTimeMs;
    }
    this.roundCount += 1;
    this.round = {
      no: this.roundCount,
      openedAt: at,
      deadline: Math.min(at + this.config.questionTimeMs, this.matchDeadline),
      followupDeadline: null,
      questions,
      answers: {},
      attacker: null,
      damage: 0,
      ultimate: false
    };
    this.phase = 'QUESTION_OPEN';
    this.emit({ type: 'round_open', at, roundNo: this.round.no, questions, deadline: this.round.deadline });
  }

  private closeRound() {
    const r = this.round!;
    const t = this.gameTime;
    const reason: UnansweredReason =
      t >= this.matchDeadline ? 'match_end' : this.phase === 'FOLLOWUP_WINDOW' && t < r.deadline ? 'followup_expired' : 'timeout';
    for (const s of SIDES) {
      if (!r.answers[s]) {
        applyMiss(this.fighters[s]);
        r.answers[s] = { status: 'unanswered', reason, optionId: null, elapsedMs: null, gotAttack: false, answeredAt: null, question: r.questions[s] };
      }
    }
    this.emit({ type: 'round_closed', at: t, summary: this.summarize(r, false) });
    if (this.fighters.A.hp === 0 || this.fighters.B.hp === 0) {
      this.finish('ko');
    } else if (t >= this.matchDeadline) {
      this.finish('timeout');
    } else {
      this.phase = 'ROUND_RESOLUTION';
      this.resolutionUntil = t + this.config.resolutionMs;
    }
  }

  private summarize(r: RoundState, interrupted: boolean): RoundSummary {
    const answers = {} as Record<Side, RoundAnswer>;
    for (const s of SIDES) {
      answers[s] =
        r.answers[s] ??
        ({ status: 'interrupted', optionId: null, elapsedMs: null, gotAttack: false, answeredAt: null, question: r.questions[s] } as RoundAnswer);
    }
    return { roundNo: r.no, openedAt: r.openedAt, deadline: r.deadline, attacker: r.attacker, damage: r.damage, ultimate: r.ultimate, interrupted, answers };
  }

  private finish(reason: BattleResult['reason']) {
    if (this.finished) return;
    const { A, B } = this.fighters;
    let winner: BattleResult['winner'];
    if (A.hp === 0) winner = 'B';
    else if (B.hp === 0) winner = 'A';
    else {
      const c = compareHpRatio(A, B);
      winner = c > 0 ? 'A' : c < 0 ? 'B' : 'draw';
    }
    this.result = {
      winner,
      reason,
      hp: { A: A.hp, B: B.hp },
      maxHp: { A: A.maxHp, B: B.maxHp },
      maxStreak: { A: A.maxStreak, B: B.maxStreak },
      durationMs: this.matchStart === null ? 0 : Math.min(this.gameTime, this.matchDeadline) - this.matchStart,
      rounds: this.roundCount
    };
    this.round = null;
    this.phase = 'MATCH_FINISHED';
    this.emit({ type: 'finished', at: this.gameTime, result: this.result });
  }

  matchRemainingMs(): number {
    if (this.matchStart === null) return this.config.matchTimeMs;
    return Math.max(0, this.matchDeadline - this.gameTime);
  }

  questionRemainingMs(): number {
    const r = this.round;
    if (!r) return 0;
    const d = this.phase === 'FOLLOWUP_WINDOW' ? r.followupDeadline! : r.deadline;
    return Math.max(0, d - this.gameTime);
  }

  readyRemainingMs(): number {
    return this.phase === 'READY' ? Math.max(0, this.readyUntil - this.gameTime) : 0;
  }
}
