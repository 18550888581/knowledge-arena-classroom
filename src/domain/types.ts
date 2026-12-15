export type SubjectId = 'physics' | 'classical' | 'dictation' | 'english' | 'chinese'
  | 'math' | 'chemistry' | 'biology' | 'history' | 'geography' | 'politics' | 'ethics' | 'science' | 'technology';
export type SubjectChoice = SubjectId | 'all';
export type QuestionType = 'single_choice' | 'true_false';
export type Side = 'A' | 'B';
export type HeroTypeId = 'attack' | 'balance' | 'defense';

export interface QuestionOption {
  id: string;
  text: string;
}

export interface Question {
  id: string;
  revision: number;
  subjectId: SubjectId;
  type: QuestionType;
  stem: string;
  options: QuestionOption[];
  correctOptionId: string;
  explanation: string;
}

export interface QuestionSnapshot {
  questionId: string;
  revision: number;
  subjectId: SubjectId;
  type: QuestionType;
  stem: string;
  options: QuestionOption[];
  correctOptionId: string;
  explanation: string;
}

export interface HeroType {
  id: HeroTypeId;
  name: string;
  maxHp: number;
  attackDamage: number;
  ultimateMultiplier: number;
  color: string;
  tagline: string;
}

export interface HeroConfig {
  id: string;
  name: string;
  typeId: HeroTypeId;
  palette: [string, string];
  emblem: string;
  enabled: boolean;
}

export interface HeroSnapshot {
  heroId: string;
  name: string;
  typeId: HeroTypeId;
  maxHp: number;
  attackDamage: number;
  ultimateMultiplier: number;
  configVersion: number;
}

export interface Student {
  id: string;
  classId: string;
  no: string;
  name: string;
  active: boolean;
}

export type AnswerStatus = 'correct' | 'wrong' | 'unanswered' | 'interrupted';
export type UnansweredReason = 'timeout' | 'followup_expired' | 'match_end' | 'time_up';

export type MatchMode = 'pk' | 'solo_campaign' | 'solo_timed' | 'solo_review';
export type Classification = 'same' | 'cross';
export type MatchResultSide = Side | 'draw';
export type EndReason = 'ko' | 'timeout' | 'questions_exhausted' | 'cleared' | 'time_up' | 'completed' | 'aborted';

export interface AnswerRecord {
  id: string;
  matchId: string;
  roundNo: number;
  side: Side;
  question: QuestionSnapshot;
  status: AnswerStatus;
  reason?: UnansweredReason;
  selectedOptionId: string | null;
  elapsedMs: number | null;
  gotAttack: boolean;
  answeredAt: number;
}
