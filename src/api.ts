import type { DuelRound } from './core/debrief';
import type { Side, AnswerStatus, Question, QuestionSnapshot, Student, UnansweredReason } from './domain/types';
import { sitePath } from './sitePath';
import type { FocusEntry } from './core/relay';

export class ApiError extends Error {}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(sitePath(path), { headers: { 'content-type': 'application/json' }, ...init });
  } catch {
    throw new ApiError('无法连接本地服务');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && import.meta.env.BASE_URL === '/arena/') location.replace('/?teacher-access=arena');
  if (!res.ok) throw new ApiError((data as { error?: string }).error ?? `请求失败 ${res.status}`);
  return data as T;
}

const post = <T>(path: string, body: unknown) => call<T>(path, { method: 'POST', body: JSON.stringify(body) });

export interface Agg {
  correct: number;
  wrong: number;
  unanswered: number;
  submitted: number;
  opportunities: number;
  accuracy: number | null;
  unansweredRate: number | null;
}
export interface WinStats {
  games: number;
  win: number;
  loss: number;
  draw: number;
  winRate: number | null;
}
export interface AnswerGroup {
  total: Agg;
  bySubject: Record<string, Agg>;
}
export interface SoloBest {
  matchId: string;
  subject: string;
  heroId: string;
  durationMs: number;
  correct: number;
  wrong: number;
  cleared: boolean | null;
  maxStreak: number;
}
export interface Stats {
  student: { id: string; no: string; name: string; active: number };
  started: number;
  unfinished: number;
  hasData: boolean;
  pk: { total: WinStats; same: Record<string, WinStats>; cross: WinStats & { pairs: Array<WinStats & { own: string; opponent: string }> }; maxStreak: number | null };
  answers: { pk: AnswerGroup; campaign: AnswerGroup; timed: AnswerGroup; review: AnswerGroup };
  solo: { best: { campaign: Record<string, SoloBest>; timed: Record<string, SoloBest> }; clears: Record<string, { played: number; cleared: number }> };
  heroes: Array<{ heroId: string; count: number }>;
}
export interface RecordRow {
  matchId: string;
  mode: string;
  classification: string | null;
  status: string;
  startedAt: number;
  durationMs: number | null;
  reason: string | null;
  subject: string;
  heroId: string;
  result: 'win' | 'loss' | 'draw' | null;
  finalHp: number | null;
  initialHp: number;
  maxStreak: number | null;
  correct: number;
  wrong: number;
  unanswered: number;
  opponent: { name: string; subject: string; heroId: string; initialHp: number; finalHp: number | null } | null;
  solo: { cleared?: boolean; correct?: number } | null;
}
export interface RecordAnswer {
  roundNo: number;
  question: QuestionSnapshot;
  selectedOptionId: string | null;
  status: AnswerStatus;
  reason: UnansweredReason | null;
  elapsedMs: number | null;
  voided: boolean;
}
export interface RecordDetail {
  record: RecordRow;
  duel?: { side: Side; rounds: DuelRound[] } | null;
  answers: RecordAnswer[];
}
export interface WrongEntry {
  questionId: string;
  subjectId: string;
  revision: number;
  wrongCount: number;
  lastWrongAt: number;
  lastCorrectAt: number | null;
  pending: boolean;
  available: boolean;
  stem: string;
}

export const api = {
  focus: (signal: AbortSignal) => call<{ questions: FocusEntry[] }>('/api/relay/focus', { signal }).then(r => r.questions),
  students: () => call<{ students: Student[] }>('/api/students').then((r) => r.students),
  questions: () => call<{ questions: Question[]; counts: unknown[] }>('/api/questions').then((r) => r.questions),
  settings: () => call<Record<string, unknown>>('/api/settings'),
  saveSettings: (patch: Record<string, unknown>) => call<Record<string, unknown>>('/api/settings', { method: 'PUT', body: JSON.stringify(patch) }),
  createMatch: (body: unknown) => post<{ id: string; created: boolean }>('/api/matches', body),
  events: (id: string, events: unknown[]) => call<{ ok: boolean; settled: boolean }>(`/api/matches/${encodeURIComponent(id)}/events`, {
    method: 'POST', body: JSON.stringify({ events }), signal: AbortSignal.timeout(5000)
  }),
  endArena: (id: string) => post<{ ok: boolean }>(`/api/arena-sessions/${encodeURIComponent(id)}/end`, {}),
  stats: (id: string) => call<Stats>(`/api/students/${encodeURIComponent(id)}/stats`),
  records: (id: string) => call<{ records: RecordRow[] }>(`/api/students/${encodeURIComponent(id)}/records?limit=30`).then((r) => r.records),
  recordDetail: (studentId: string, matchId: string, signal?: AbortSignal) => call<RecordDetail>(
    `/api/students/${encodeURIComponent(studentId)}/records/${encodeURIComponent(matchId)}`, { signal }
  ),
  wrong: (id: string) => call<{ wrong: WrongEntry[]; pending: number; unanswered: Array<{ questionId: string; subjectId: string; count: number }> }>(`/api/students/${encodeURIComponent(id)}/wrong`)
};
