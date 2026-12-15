import type { Classification, Question, QuestionSnapshot, SubjectChoice, SubjectId } from '../domain/types';
import type { QuestionProvider, RoundQuestions } from '../core/battleEngine';
import type { TrainingProvider } from '../core/trainingEngine';
import { activeSubjects } from '../domain/heroes';

export type Rng = () => number;

export const mulberry32 = (seed: number): Rng => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export function shuffle<T>(arr: readonly T[], rng: Rng): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 判断题保持「正确/错误」固定顺序，单选题打乱；正确答案始终以选项 ID 判定。 */
export function snapshotQuestion(q: Question, rng: Rng): QuestionSnapshot {
  const options = q.type === 'true_false' ? q.options.map((o) => ({ ...o })) : shuffle(q.options, rng).map((o) => ({ ...o }));
  return {
    questionId: q.id,
    revision: q.revision,
    subjectId: q.subjectId,
    type: q.type,
    stem: q.stem,
    options,
    correctOptionId: q.correctOptionId,
    explanation: q.explanation
  };
}

export const classify = (a: SubjectChoice, b: SubjectChoice): Classification => (a === b ? 'same' : 'cross');

const SUBJECTS = activeSubjects.map(({ id }) => id);

/** 全科每轮遍历一次仍有可用题目的题库，局内不重复。 */
class DrawStream {
  private used = new Set<string>();
  private queue: SubjectId[] = [];
  private bySubject = new Map<SubjectId, Question[]>();

  constructor(
    pool: Question[],
    private choice: SubjectChoice,
    private rng: Rng,
    private exclude: Set<string> = new Set()
  ) {
    for (const q of pool) {
      const list = this.bySubject.get(q.subjectId);
      if (list) list.push(q);
      else this.bySubject.set(q.subjectId, [q]);
    }
  }

  private remaining(s: SubjectId) {
    return (this.bySubject.get(s) ?? []).filter((q) => !this.used.has(q.id) && !this.exclude.has(q.id));
  }

  draw(): Question | null {
    let subject: SubjectId | null = null;
    if (this.choice !== 'all') {
      subject = this.choice;
    } else {
      for (let guard = 0; guard <= SUBJECTS.length && subject === null; guard++) {
        if (this.queue.length === 0) {
          const alive = SUBJECTS.filter((s) => this.remaining(s).length > 0);
          if (alive.length === 0) return null;
          this.queue = shuffle(alive, this.rng);
        }
        const s = this.queue.shift()!;
        if (this.remaining(s).length > 0) subject = s;
      }
    }
    if (subject === null) return null;
    const left = this.remaining(subject);
    if (left.length === 0) return null;
    const q = left[Math.floor(this.rng() * left.length)];
    this.used.add(q.id);
    return q;
  }
}

/** 双人 PK：同选择共用一份题与选项排列；不同选择各自独立抽题与打乱。 */
export class PkSampler implements QuestionProvider {
  readonly classification: Classification;
  private shared: DrawStream | null = null;
  private streams: { A: DrawStream; B: DrawStream } | null = null;

  constructor(
    pool: Question[],
    choices: { A: SubjectChoice; B: SubjectChoice },
    private rng: Rng = Math.random
  ) {
    this.classification = classify(choices.A, choices.B);
    if (this.classification === 'same') this.shared = new DrawStream(pool, choices.A, rng);
    else this.streams = { A: new DrawStream(pool, choices.A, rng), B: new DrawStream(pool, choices.B, rng) };
  }

  next(): RoundQuestions | null {
    if (this.shared) {
      const q = this.shared.draw();
      if (!q) return null;
      const snap = snapshotQuestion(q, this.rng);
      return { A: snap, B: snap };
    }
    const a = this.streams!.A.draw();
    const b = this.streams!.B.draw();
    if (!a || !b) return null;
    return { A: snapshotQuestion(a, this.rng), B: snapshotQuestion(b, this.rng) };
  }
}

/** 单人随机训练（闯关/限时挑战）。 */
export class SoloSampler implements TrainingProvider {
  private stream: DrawStream;
  constructor(
    pool: Question[],
    choice: SubjectChoice,
    private rng: Rng = Math.random
  ) {
    this.stream = new DrawStream(pool, choice, rng);
  }
  next(): QuestionSnapshot | null {
    const q = this.stream.draw();
    return q ? snapshotQuestion(q, this.rng) : null;
  }
}

/** 错题试炼：按给定顺序（待复习优先）抽取，最多 limit 题。 */
export class ReviewSampler implements TrainingProvider {
  private list: Question[];
  private i = 0;
  constructor(questions: Question[], limit: number, private rng: Rng = Math.random) {
    this.list = questions.slice(0, limit);
  }
  get total() {
    return this.list.length;
  }
  next(): QuestionSnapshot | null {
    const q = this.list[this.i++];
    return q ? snapshotQuestion(q, this.rng) : null;
  }
}
