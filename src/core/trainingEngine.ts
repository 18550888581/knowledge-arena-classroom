import type { AnswerStatus, HeroSnapshot, QuestionSnapshot, UnansweredReason } from '../domain/types';
import { applyCorrect, applyMiss, createFighter, isLowHp, type Fighter } from './combat';

export type TrainingKind = 'campaign' | 'timed' | 'review';

export interface TrainingConfig {
  mode: TrainingKind;
  readyMs: number;
  totalTimeMs: number | null;
  questionTimeMs: number | null;
  enemyHp: number | null;
  maxQuestions: number | null;
  manualFeedback?: boolean;
  resolutionCorrectMs: number;
  resolutionWrongMs: number;
  chargeNeeded: number;
  ultimateMultiplier: number;
}

export interface TrainingProvider {
  next(): QuestionSnapshot | null;
}

export type TrainingPhase = 'SETUP' | 'READY' | 'QUESTION_OPEN' | 'ROUND_RESOLUTION' | 'FINISHED' | 'ABORTED';

export interface TrainingRoundSummary {
  roundNo: number;
  openedAt: number;
  status: AnswerStatus;
  reason?: UnansweredReason;
  optionId: string | null;
  elapsedMs: number | null;
  gotAttack: boolean;
  answeredAt: number | null;
  question: QuestionSnapshot;
  damage: number;
  ultimate: boolean;
  interrupted: boolean;
}

export interface TrainingResult {
  mode: TrainingKind;
  reason: 'cleared' | 'time_up' | 'completed' | 'questions_exhausted';
  cleared: boolean | null;
  correct: number;
  wrong: number;
  unanswered: number;
  maxStreak: number;
  durationMs: number;
  enemyHp: number | null;
  enemyMaxHp: number | null;
  rounds: number;
}

export type TrainingEvent =
  | { type: 'ready'; at: number }
  | { type: 'round_open'; at: number; roundNo: number; question: QuestionSnapshot; deadline: number | null }
  | {
      type: 'answer';
      at: number;
      roundNo: number;
      status: 'correct' | 'wrong';
      optionId: string;
      elapsedMs: number;
      question: QuestionSnapshot;
      streak: number;
    }
  | { type: 'attack'; at: number; roundNo: number; damage: number; ultimate: boolean; enemyHp: number | null }
  | { type: 'ultimate_ready'; at: number }
  | { type: 'low_hp'; at: number }
  | { type: 'round_closed'; at: number; summary: TrainingRoundSummary }
  | { type: 'finished'; at: number; result: TrainingResult }
  | { type: 'aborted'; at: number }
  | { type: 'paused'; at: number }
  | { type: 'resumed'; at: number };

interface Round {
  no: number;
  openedAt: number;
  deadline: number | null;
  question: QuestionSnapshot;
  answered: TrainingRoundSummary | null;
}

export interface TrainingOptions {
  config: TrainingConfig;
  hero: Pick<HeroSnapshot, 'maxHp' | 'attackDamage'>;
  provider: TrainingProvider;
}

export class TrainingEngine {
  readonly config: TrainingConfig;
  private provider: TrainingProvider;
  phase: TrainingPhase = 'SETUP';
  paused = false;
  gameTime = 0;
  fighter: Fighter;
  enemyHp: number | null;
  round: Round | null = null;
  result: TrainingResult | null = null;
  stats = { correct: 0, wrong: 0, unanswered: 0 };
  roundCount = 0;
  private lastNow = 0;
  private readyUntil = 0;
  private resolutionUntil = 0;
  private startedAt: number | null = null;
  private totalDeadline = Infinity;
  private listeners: Array<(e: TrainingEvent) => void> = [];
  private lowHpAnnounced = false;

  constructor(opts: TrainingOptions) {
    this.config = opts.config;
    this.provider = opts.provider;
    this.fighter = createFighter(opts.hero);
    this.enemyHp = opts.config.enemyHp;
  }

  on(fn: (e: TrainingEvent) => void): () => void {
    this.listeners.push(fn);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== fn);
    };
  }

  private emit(e: TrainingEvent) {
    for (const l of this.listeners) l(e);
  }

  get finished() {
    return this.phase === 'FINISHED' || this.phase === 'ABORTED';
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
    if (this.round && !this.round.answered) {
      this.emit({
        type: 'round_closed',
        at: this.gameTime,
        summary: this.summary(this.round, { status: 'interrupted', optionId: null, elapsedMs: null, gotAttack: false, answeredAt: null, damage: 0, ultimate: false }, true)
      });
    }
    this.round = null;
    this.phase = 'ABORTED';
    this.emit({ type: 'aborted', at: this.gameTime });
  }

  /** 跳过当前反馈等待，立即进入下一题。 */
  skipResolution(now: number) {
    if (this.paused || this.finished) return;
    this.tick(now);
    if (this.phase === 'ROUND_RESOLUTION') this.openRound(this.gameTime);
  }

  submit(optionId: string, now: number): boolean {
    if (this.paused || this.finished) return false;
    this.tick(now);
    const r = this.round;
    if (this.finished || this.paused || !r || this.phase !== 'QUESTION_OPEN' || r.answered) return false;
    if (r.deadline !== null && this.gameTime > r.deadline) return false;
    const q = r.question;
    if (!q.options.some((o) => o.id === optionId)) return false;

    const correct = optionId === q.correctOptionId;
    const elapsedMs = this.gameTime - r.openedAt;
    let damage = 0;
    let ultimate = false;
    if (correct) {
      const out = applyCorrect(this.fighter, this.config, true);
      damage = out.damage;
      ultimate = out.ultimate;
      this.stats.correct += 1;
      this.emit({ type: 'answer', at: this.gameTime, roundNo: r.no, status: 'correct', optionId, elapsedMs, question: q, streak: this.fighter.streak });
      if (out.becameReady) this.emit({ type: 'ultimate_ready', at: this.gameTime });
      let enemyHp = this.enemyHp;
      if (enemyHp !== null) {
        enemyHp = this.enemyHp = Math.max(0, enemyHp - damage);
      }
      this.emit({ type: 'attack', at: this.gameTime, roundNo: r.no, damage, ultimate, enemyHp });
      if (enemyHp !== null && enemyHp * 4 <= (this.config.enemyHp ?? 0) && enemyHp > 0 && !this.lowHpAnnounced) {
        this.lowHpAnnounced = true;
        this.emit({ type: 'low_hp', at: this.gameTime });
      }
    } else {
      applyMiss(this.fighter);
      this.stats.wrong += 1;
      this.emit({ type: 'answer', at: this.gameTime, roundNo: r.no, status: 'wrong', optionId, elapsedMs, question: q, streak: 0 });
    }
    this.closeRound({ status: correct ? 'correct' : 'wrong', optionId, elapsedMs, gotAttack: correct, answeredAt: this.gameTime, damage, ultimate });
    return true;
  }

  private advanceTo(target: number) {
    for (let guard = 0; guard < 64; guard++) {
      if (this.finished) break;
      let at: number;
      let due: boolean;
      let fire: () => void;
      if (this.phase === 'READY') {
        at = this.readyUntil;
        due = target >= at;
        fire = () => this.openRound(at);
      } else if (this.phase === 'QUESTION_OPEN' && this.round!.deadline !== null) {
        at = this.round!.deadline;
        due = target > at;
        fire = () => this.timeoutRound();
      } else if (this.phase === 'ROUND_RESOLUTION') {
        if (this.config.mode === 'review' && this.config.manualFeedback) break;
        at = Math.min(this.resolutionUntil, this.totalDeadline);
        const cut = this.resolutionUntil >= this.totalDeadline;
        due = cut ? target > at : target >= at;
        fire = () => (cut ? this.finish('time_up') : this.openRound(at));
      } else break;
      if (!due) break;
      this.gameTime = Math.max(this.gameTime, at);
      fire();
    }
    if (!this.finished) this.gameTime = Math.max(this.gameTime, target);
  }

  private openRound(at: number) {
    if (this.config.maxQuestions !== null && this.roundCount >= this.config.maxQuestions) return this.finish('completed');
    const q = this.provider.next();
    if (!q) return this.finish(this.config.mode === 'review' ? 'completed' : 'questions_exhausted');
    if (this.startedAt === null) {
      this.startedAt = at;
      if (this.config.totalTimeMs !== null) this.totalDeadline = at + this.config.totalTimeMs;
    }
    this.roundCount += 1;
    let deadline: number | null = null;
    if (this.config.questionTimeMs !== null) deadline = at + this.config.questionTimeMs;
    if (this.config.totalTimeMs !== null) deadline = Math.min(deadline ?? Infinity, this.totalDeadline);
    this.round = { no: this.roundCount, openedAt: at, deadline, question: q, answered: null };
    this.phase = 'QUESTION_OPEN';
    this.emit({ type: 'round_open', at, roundNo: this.round.no, question: q, deadline });
  }

  private timeoutRound() {
    applyMiss(this.fighter);
    const cut = this.gameTime >= this.totalDeadline;
    // Match the profile's count. A round cut short by the overall clock is kept only in the log.
    if (!cut) this.stats.unanswered += 1;
    this.closeRound({ status: 'unanswered', reason: cut ? 'time_up' : 'timeout', optionId: null, elapsedMs: null, gotAttack: false, answeredAt: null, damage: 0, ultimate: false });
  }

  private summary(
    r: Round,
    a: Pick<TrainingRoundSummary, 'status' | 'optionId' | 'elapsedMs' | 'gotAttack' | 'answeredAt' | 'damage' | 'ultimate'> & { reason?: UnansweredReason },
    interrupted: boolean
  ): TrainingRoundSummary {
    return { roundNo: r.no, openedAt: r.openedAt, question: r.question, interrupted, ...a };
  }

  private closeRound(a: Parameters<TrainingEngine['summary']>[1]) {
    const r = this.round!;
    r.answered = this.summary(r, a, false);
    this.emit({ type: 'round_closed', at: this.gameTime, summary: r.answered });
    if (this.enemyHp !== null && this.enemyHp === 0) return this.finish('cleared');
    if (this.gameTime >= this.totalDeadline) return this.finish('time_up');
    this.phase = 'ROUND_RESOLUTION';
    this.resolutionUntil = this.gameTime + (a.status === 'correct' ? this.config.resolutionCorrectMs : this.config.resolutionWrongMs);
  }

  private finish(reason: TrainingResult['reason']) {
    if (this.finished) return;
    const mode = this.config.mode;
    this.result = {
      mode,
      reason,
      cleared: mode === 'campaign' ? reason === 'cleared' : null,
      correct: this.stats.correct,
      wrong: this.stats.wrong,
      unanswered: this.stats.unanswered,
      maxStreak: this.fighter.maxStreak,
      durationMs: this.startedAt === null ? 0 : Math.min(this.gameTime, this.totalDeadline) - this.startedAt,
      enemyHp: this.enemyHp,
      enemyMaxHp: this.config.enemyHp,
      rounds: this.roundCount
    };
    this.round = null;
    this.phase = 'FINISHED';
    this.emit({ type: 'finished', at: this.gameTime, result: this.result });
  }

  totalRemainingMs(): number | null {
    if (this.config.totalTimeMs === null) return null;
    if (this.startedAt === null) return this.config.totalTimeMs;
    return Math.max(0, this.totalDeadline - this.gameTime);
  }

  questionRemainingMs(): number | null {
    const r = this.round;
    if (!r || r.deadline === null) return null;
    return Math.max(0, r.deadline - this.gameTime);
  }

  readyRemainingMs(): number {
    return this.phase === 'READY' ? Math.max(0, this.readyUntil - this.gameTime) : 0;
  }

  isLow(): boolean {
    return isLowHp(this.fighter);
  }
}
