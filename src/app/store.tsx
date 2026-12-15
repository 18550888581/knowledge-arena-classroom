import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api } from '../api';
import { ArenaSession, type ArenaState } from '../core/arenaSession';
import type { BattleResult, RoundSummary } from '../core/battleEngine';
import type { TrainingResult, TrainingRoundSummary } from '../core/trainingEngine';
import type { Classification, Question, Student, SubjectChoice } from '../domain/types';
import { audio } from '../services/audio';
import { DEFAULT_SETTINGS, settingsCache, type Settings } from '../services/storage';
import type { TrainingKind } from '../core/trainingEngine';

export type Screen =
  | { name: 'lobby' }
  | { name: 'relay' }
  | { name: 'pkPick' }
  | { name: 'pkSetup' }
  | { name: 'pkBattle' }
  | { name: 'pkResult' }
  | { name: 'soloMode' }
  | { name: 'soloPick' }
  | { name: 'soloSetup' }
  | { name: 'soloBattle' }
  | { name: 'soloResult' }
  | { name: 'profilePick' }
  | { name: 'profile'; studentId: string };

export interface PkSetup {
  A?: Student;
  B?: Student;
  subjectA?: SubjectChoice;
  subjectB?: SubjectChoice;
  heroA?: string;
  heroB?: string;
}

export interface SoloSetup {
  mode: TrainingKind;
  student?: Student;
  subject?: SubjectChoice;
  heroId?: string;
}

export interface PkResultData {
  matchId: string;
  result: BattleResult | null;
  rounds: RoundSummary[];
  setup: Required<PkSetup>;
  classification: Classification;
  arena: ArenaState;
  aborted: boolean;
}

export interface SoloResultData {
  matchId: string;
  result: TrainingResult | null;
  rounds: TrainingRoundSummary[];
  setup: Required<SoloSetup>;
  aborted: boolean;
}

interface Ctx {
  students: Student[];
  questions: Question[];
  load: 'loading' | 'ready' | 'error';
  loadError: string;
  reload: () => void;
  settings: Settings;
  updateSettings: (patch: Partial<Settings>) => void;
  screen: Screen;
  go: (s: Screen) => void;
  pk: PkSetup;
  setPk: (p: PkSetup | ((p: PkSetup) => PkSetup)) => void;
  arena: ArenaSession;
  arenaState: ArenaState;
  syncArena: () => void;
  resetPk: () => void;
  pkResult: PkResultData | null;
  setPkResult: (r: PkResultData | null) => void;
  solo: SoloSetup;
  setSolo: (s: SoloSetup | ((s: SoloSetup) => SoloSetup)) => void;
  soloResult: SoloResultData | null;
  setSoloResult: (r: SoloResultData | null) => void;
  reviewReturn: Screen | null;
  setReviewReturn: (s: Screen | null) => void;
  reviewPool: Question[] | null;
  setReviewPool: (q: Question[] | null) => void;
  fullscreen: boolean;
  toggleFullscreen: () => void;
}

const AppCtx = createContext<Ctx | null>(null);
export const useApp = () => {
  const c = useContext(AppCtx);
  if (!c) throw new Error('AppProvider 缺失');
  return c;
};

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
export const newId = uid;

export function AppProvider({ children }: { children: ReactNode }) {
  const [students, setStudents] = useState<Student[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [load, setLoad] = useState<Ctx['load']>('loading');
  const [loadError, setLoadError] = useState('');
  const [settings, setSettings] = useState<Settings>(settingsCache.get());
  const [screen, setScreen] = useState<Screen>({ name: 'lobby' });
  const [pk, setPkState] = useState<PkSetup>({});
  const [solo, setSoloState] = useState<SoloSetup>({ mode: 'campaign' });
  const arenaRef = useRef<ArenaSession>(new ArenaSession(uid()));
  const [arenaState, setArenaState] = useState<ArenaState>(arenaRef.current.state());
  const [pkResult, setPkResult] = useState<PkResultData | null>(null);
  const [soloResult, setSoloResult] = useState<SoloResultData | null>(null);
  const [reviewReturn, setReviewReturn] = useState<Screen | null>(null);
  const [reviewPool, setReviewPool] = useState<Question[] | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const saveTimer = useRef<number | null>(null);

  const reload = useCallback(() => {
    setLoad('loading');
    Promise.all([api.students(), api.questions(), api.settings().catch(() => ({}))])
      .then(([s, q, st]) => {
        setStudents(s);
        setQuestions(q);
        const merged = { ...DEFAULT_SETTINGS, ...settingsCache.get(), ...(st as Partial<Settings>) };
        setSettings(merged);
        settingsCache.set(merged);
        setLoad('ready');
      })
      .catch((e) => {
        setLoadError(e instanceof Error ? e.message : '加载失败');
        setLoad('error');
      });
  }, []);

  useEffect(() => reload(), [reload]);
  useEffect(() => audio.set(settings), [settings]);

  useEffect(() => {
    const unlock = () => audio.unlock();
    window.addEventListener('pointerdown', unlock, { once: false });
    window.addEventListener('keydown', unlock, { once: false });
    const vis = () => (document.hidden ? audio.suspend() : audio.resume());
    const fs = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener('visibilitychange', vis);
    document.addEventListener('fullscreenchange', fs);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      document.removeEventListener('visibilitychange', vis);
      document.removeEventListener('fullscreenchange', fs);
    };
  }, []);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((cur) => {
      const next = { ...cur, ...patch };
      settingsCache.set(next);
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => void api.saveSettings(next as unknown as Record<string, unknown>).catch(() => undefined), 400);
      return next;
    });
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => undefined);
  }, []);

  const value = useMemo<Ctx>(
    () => ({
      students,
      questions,
      load,
      loadError,
      reload,
      settings,
      updateSettings,
      screen,
      go: (s) => {
        if (s.name !== 'soloBattle' && s.name !== 'soloResult') setReviewReturn(null);
        setScreen(s);
      },
      pk,
      setPk: (p) => setPkState(p),
      arena: arenaRef.current,
      arenaState,
      syncArena: () => setArenaState(arenaRef.current.state()),
      resetPk: () => {
        const old = arenaRef.current;
        if (old.matches > 0) void api.endArena(old.id).catch(() => undefined);
        arenaRef.current = new ArenaSession(uid());
        setArenaState(arenaRef.current.state());
        setPkState({});
        setPkResult(null);
      },
      pkResult,
      setPkResult,
      solo,
      setSolo: (s) => setSoloState(s),
      soloResult,
      setSoloResult,
      reviewReturn,
      setReviewReturn,
      reviewPool,
      setReviewPool,
      fullscreen,
      toggleFullscreen
    }),
    [students, questions, load, loadError, reload, settings, updateSettings, screen, pk, arenaState, pkResult, solo, soloResult, reviewReturn, reviewPool, fullscreen, toggleFullscreen]
  );

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}
