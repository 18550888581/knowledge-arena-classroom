import type { Question, QuestionSnapshot, SubjectChoice } from '../domain/types';
import { shuffle, snapshotQuestion, SoloSampler, type Rng } from '../services/questionSampler';

export interface Plan {
  subject: SubjectChoice;
  count: number;
  seconds: number;
  roll: boolean;
  focus: boolean;
}

export interface FocusEntry { id: string; revision: number }

export function focusBank(bank: Question[], focus: FocusEntry[]) {
  const versions = new Map(focus.map(f => [f.id, f.revision]));
  return bank.filter(q => versions.get(q.id) === q.revision);
}

export function makeDeck(bank: Question[], plan: Plan, rng: Rng = Math.random) {
  const sampler = new SoloSampler(bank, plan.subject, rng);
  const deck: QuestionSnapshot[] = [];
  while (deck.length < plan.count) {
    const q = sampler.next();
    if (!q) break;
    deck.push(q);
  }
  return deck;
}

export interface RelayAnswer {
  option: string | null;
  status: 'correct' | 'wrong' | 'timeout' | 'shown';
}

export interface RelayGame {
  deck: QuestionSnapshot[];
  plan: Plan;
  queue: string[];
  index: number;
  answers: RelayAnswer[];
  deadline: number | null;
  pausedAt: number | null;
  done: boolean;
}

const deadline = (plan: Plan, now: number) => plan.seconds ? now + plan.seconds * 1000 : null;

export function createGame(deck: QuestionSnapshot[], plan: Plan, students: string[], now: number, rng: Rng = Math.random): RelayGame {
  return { deck, plan, index: 0, answers: [], pausedAt: null, done: deck.length === 0,
    queue: plan.roll ? shuffle([...new Set(students)], rng) : [], deadline: deadline(plan, now) };
}

type Action = { now: number } & (
  | { type: 'pause' | 'resume' }
  | { type: 'tick' | 'next' | 'swap'; index: number }
  | { type: 'pick'; index: number; option: string | null }
);

function rotate(queue: string[]) {
  return queue.length > 1 ? [...queue.slice(1), queue[0]] : queue;
}

// Keep the question open through its exact deadline. Only a teacher advances the explanation.
export function move(game: RelayGame, action: Action): RelayGame {
  const { now, type } = action;
  if (game.done || ('index' in action && action.index !== game.index)) return game;
  if (game.pausedAt !== null) {
    if (type !== 'resume') return game;
    return { ...game, pausedAt: null, deadline: game.deadline === null ? null : game.deadline + Math.max(0, now - game.pausedAt) };
  }
  if (type === 'resume') return game;
  const closed = !!game.answers[game.index];
  const expired = !closed && game.deadline !== null && now > game.deadline;
  if (type === 'pause') {
    const settled = expired ? move(game, { type: 'tick', index: game.index, now }) : game;
    return { ...settled, pausedAt: now };
  }
  if (closed) {
    if (type !== 'next') return game;
    if (game.index + 1 >= game.deck.length) return { ...game, done: true };
    return { ...game, index: game.index + 1, deadline: deadline(game.plan, now), queue: rotate(game.queue) };
  }
  if (!expired && type === 'swap') return { ...game, queue: rotate(game.queue) };
  if (!expired && type !== 'pick') return game;
  const q = game.deck[game.index];
  const option = !expired && action.type === 'pick' ? action.option : null;
  if (option !== null && !q.options.some(o => o.id === option)) return game;
  const status = expired ? 'timeout' : option === null ? 'shown' : option === q.correctOptionId ? 'correct' : 'wrong';
  return { ...game, answers: [...game.answers, { option, status }], deadline: null };
}

export function points(game: RelayGame) {
  let correct = 0, streak = 0, best = 0;
  for (const answer of game.answers) {
    if (answer.status === 'correct') {
      correct++;
      best = Math.max(best, ++streak);
    } else streak = 0;
  }
  return { correct, streak, best, target: Math.ceil(game.deck.length * 2 / 3) };
}

export function requeue(game: RelayGame, rng: Rng = Math.random) {
  const missed = game.answers.flatMap((a, index) => a.status === 'correct' ? [] : [game.deck[index]]);
  return shuffle(missed, rng).map(q => snapshotQuestion({ ...q, id: q.questionId }, rng));
}
