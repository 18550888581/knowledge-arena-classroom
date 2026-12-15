import { api } from '../api';
import type { BattleEvent, RoundSummary } from '../core/battleEngine';
import type { TrainingEvent, TrainingRoundSummary } from '../core/trainingEngine';
import type { Side } from '../domain/types';

/** 顺序、可重试地把战斗事件写入本地服务。写入失败会暴露给界面，由界面决定重试或安全退出。 */
export class MatchRecorder {
  private queue: unknown[] = [];
  private inflight = false;
  private waiters: Array<(ok: boolean) => void> = [];
  failed = false;
  lastError = '';

  constructor(
    readonly matchId: string,
    private onFail: (msg: string) => void,
    private send = api.events
  ) {}

  push(ev: unknown) {
    this.queue.push(ev);
    void this.pump();
  }

  private async pump() {
    if (this.inflight || this.failed || !this.queue.length) return;
    this.inflight = true;
    try {
      while (this.queue.length) {
        const batch = this.queue.slice();
        await this.send(this.matchId, batch);
        this.queue.splice(0, batch.length);
      }
    } catch (e) {
      this.failed = true;
      this.lastError = e instanceof Error ? e.message : '保存失败';
    } finally {
      this.inflight = false;
      this.waiters.splice(0).forEach((resolve) => resolve(!this.failed));
    }
    if (this.failed) this.onFail(this.lastError);
  }

  retry(): Promise<boolean> {
    if (this.failed) {
      this.failed = false;
      void this.pump();
    }
    return this.flushed();
  }

  /** 等待队列清空；失败返回 false。 */
  flushed(): Promise<boolean> {
    if (this.failed) return Promise.resolve(false);
    if (!this.queue.length && !this.inflight) return Promise.resolve(true);
    return new Promise((r) => this.waiters.push(r));
  }
}

/** 即使保存重试与初次结算同时返回，每局也只发布一次结果。 */
export class MatchCompletion {
  private closed = false;
  private presentation = Promise.resolve();

  constructor(readonly matchId: string) {}

  get inactive() {
    return this.closed;
  }

  waitForPresentation(ms: number) {
    this.presentation = new Promise<void>((resolve) => setTimeout(resolve, ms));
  }

  cancel() {
    this.closed = true;
  }

  async publish(recorder: MatchRecorder, onFinish: () => void) {
    if (recorder.matchId !== this.matchId || this.closed || !(await recorder.flushed())) return;
    await this.presentation;
    if (this.closed) return;
    this.closed = true;
    onFinish();
  }
}

const answerPayload = (side: Side, a: RoundSummary['answers'][Side], roundNo: number) => ({
  type: 'answer',
  roundNo,
  side,
  question: a.question,
  status: a.status,
  reason: a.reason,
  selectedOptionId: a.optionId,
  elapsedMs: a.elapsedMs,
  gotAttack: a.gotAttack,
  answeredAt: Date.now()
});

export function pkEventToRecord(e: BattleEvent): unknown | null {
  switch (e.type) {
    case 'answer':
      return {
        type: 'answer',
        roundNo: e.roundNo,
        side: e.side,
        question: e.question,
        status: e.status,
        selectedOptionId: e.optionId,
        elapsedMs: e.elapsedMs,
        gotAttack: e.gotAttack,
        answeredAt: Date.now()
      };
    case 'round_closed': {
      const s = e.summary;
      return {
        type: 'round',
        roundNo: s.roundNo,
        openedAt: s.openedAt,
        deadline: s.deadline,
        attacker: s.attacker,
        damage: s.damage,
        ultimate: s.ultimate,
        interrupted: s.interrupted,
        answers: (['A', 'B'] as Side[]).map((side) => answerPayload(side, s.answers[side], s.roundNo))
      };
    }
    case 'finished':
      return {
        type: 'finish',
        endedAt: Date.now(),
        result: { winner: e.result.winner, reason: e.result.reason, durationMs: e.result.durationMs, hp: e.result.hp, maxStreak: e.result.maxStreak, rounds: e.result.rounds }
      };
    case 'aborted':
      return { type: 'abort', endedAt: Date.now() };
    default:
      return null;
  }
}

const soloAnswer = (s: TrainingRoundSummary) => ({
  type: 'answer',
  roundNo: s.roundNo,
  side: 'A' as Side,
  question: s.question,
  status: s.status,
  reason: s.reason,
  selectedOptionId: s.optionId,
  elapsedMs: s.elapsedMs,
  gotAttack: s.gotAttack,
  answeredAt: Date.now()
});

export function soloEventToRecord(e: TrainingEvent): unknown | null {
  switch (e.type) {
    case 'answer':
      return {
        type: 'answer',
        roundNo: e.roundNo,
        side: 'A',
        question: e.question,
        status: e.status,
        selectedOptionId: e.optionId,
        elapsedMs: e.elapsedMs,
        gotAttack: e.status === 'correct',
        answeredAt: Date.now()
      };
    case 'round_closed':
      return {
        type: 'round',
        roundNo: e.summary.roundNo,
        openedAt: e.summary.openedAt,
        attacker: e.summary.gotAttack ? 'A' : null,
        damage: e.summary.damage,
        ultimate: e.summary.ultimate,
        interrupted: e.summary.interrupted,
        answers: [soloAnswer(e.summary)]
      };
    case 'finished': {
      const r = e.result;
      return {
        type: 'finish',
        endedAt: Date.now(),
        result: { winner: null, reason: r.reason, durationMs: r.durationMs, hp: { A: null }, maxStreak: r.maxStreak, cleared: r.cleared, correct: r.correct, wrong: r.wrong, unanswered: r.unanswered, rounds: r.rounds, enemyHp: r.enemyHp }
      };
    }
    case 'aborted':
      return { type: 'abort', endedAt: Date.now() };
    default:
      return null;
  }
}
