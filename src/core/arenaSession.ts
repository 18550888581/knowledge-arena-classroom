export type ArenaOutcome = 'A' | 'B' | 'draw' | 'aborted';

export interface ArenaState {
  id: string;
  championId: string | null;
  streak: number;
  matches: number;
}

/** 擂台赛：胜者守擂；平局保留擂主但连胜清零；未完成对局不改变任何状态。 */
export class ArenaSession {
  championId: string | null = null;
  streak = 0;
  matches = 0;
  ended = false;

  constructor(public readonly id: string) {}

  record(studentA: string, studentB: string, outcome: ArenaOutcome): ArenaState {
    if (outcome === 'aborted' || this.ended) return this.state();
    this.matches += 1;
    if (this.championId !== null && this.championId !== studentA && this.championId !== studentB) {
      this.championId = null;
      this.streak = 0;
    }
    if (outcome === 'draw') {
      if (this.championId !== null) this.streak = 0;
      return this.state();
    }
    const winner = outcome === 'A' ? studentA : studentB;
    if (winner === this.championId) this.streak += 1;
    else {
      this.championId = winner;
      this.streak = 1;
    }
    return this.state();
  }

  end() {
    this.ended = true;
    this.championId = null;
    this.streak = 0;
  }

  state(): ArenaState {
    return { id: this.id, championId: this.championId, streak: this.streak, matches: this.matches };
  }
}
