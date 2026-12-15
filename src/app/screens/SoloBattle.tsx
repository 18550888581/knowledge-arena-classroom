import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../api';
import { DEFAULT_KEYMAP, mapKey } from '../../core/inputController';
import { TrainingEngine, type TrainingConfig, type TrainingEvent, type TrainingRoundSummary } from '../../core/trainingEngine';
import { battleConfig, heroById, heroSnapshot, subjectMeta } from '../../domain/heroes';
import type { HeroConfig, QuestionSnapshot } from '../../domain/types';
import { audio } from '../../services/audio';
import { ReviewSampler, SoloSampler } from '../../services/questionSampler';
import { MatchCompletion, MatchRecorder, soloEventToRecord } from '../../services/recorder';
import { recentHero } from '../../services/storage';
import { BattleHud, QuestionPanel, mmss, useFrame, type PanelView } from '../components/BattleParts';
import { CombatEffects, HeroFigure, useCombatEffects } from '../components/CombatEffects';
import { Icon } from '../components/Icon';
import { PauseOverlay, SaveErrorOverlay } from '../components/Overlays';
import { newId, useApp, type SoloSetup } from '../store';

const ENEMY: HeroConfig = { id: 'enemy', name: '训练守卫', typeId: 'balance', palette: ['#ed8f71', '#472c30'], emblem: 'horn', enabled: false };
const TRAINING_LABELS = { campaign: '单人闯关', timed: '限时挑战', review: '错题试炼' };

const MODE_KEY = { campaign: 'solo_campaign', timed: 'solo_timed', review: 'solo_review' } as const;

export function buildTrainingConfig(mode: 'campaign' | 'timed' | 'review'): TrainingConfig {
  const s = battleConfig.solo;
  const base = s[mode] as Record<string, number>;
  return {
    mode,
    readyMs: base.readyMs,
    totalTimeMs: base.totalTimeMs ?? null,
    questionTimeMs: base.questionTimeMs ?? null,
    enemyHp: base.enemyHp ?? null,
    maxQuestions: base.maxQuestions ?? null,
    resolutionCorrectMs: base.resolutionCorrectMs,
    resolutionWrongMs: base.resolutionWrongMs,
    chargeNeeded: s.chargeNeeded,
    ultimateMultiplier: s.ultimateMultiplier
  };
}

interface RView {
  no: number;
  q: QuestionSnapshot;
  locked: boolean;
  closed: boolean;
  chosen: string | null;
  status?: string;
}

export function SoloBattle() {
  const app = useApp();
  const setup = app.solo as Required<SoloSetup>;
  const ok = !!(setup.student && setup.subject && setup.heroId);
  const hero = ok ? heroById(setup.heroId) : null;
  const keymap = app.settings.keymap ?? DEFAULT_KEYMAP;
  const mode = setup.mode;

  const [boot, setBoot] = useState<'creating' | 'running' | 'error'>('creating');
  const [bootError, setBootError] = useState('');
  const [round, setRound] = useState<RView | null>(null);
  const [saveError, setSaveError] = useState('');
  const [saveBusy, setSaveBusy] = useState(false);
  const [ending, setEnding] = useState(false);
  const engineRef = useRef<TrainingEngine | null>(null);
  const recRef = useRef<MatchRecorder | null>(null);
  const completionRef = useRef<MatchCompletion | null>(null);
  const saveBlockedRef = useRef(false);
  const retryingRef = useRef(false);
  const historyRef = useRef<TrainingRoundSummary[]>([]);
  const roundRef = useRef<RView | null>(null);

  useFrame(boot === 'running');
  const combat = useCombatEffects();

  const setRoundBoth = (r: RView | null) => {
    roundRef.current = r;
    setRound(r);
  };
  useEffect(() => {
    if (!ok || !hero) {
      app.go({ name: 'lobby' });
      return;
    }
    let cancelled = false;
    const cfg = buildTrainingConfig(mode);
    let provider;
    if (mode === 'review') {
      provider = new ReviewSampler(app.reviewPool ?? [], battleConfig.solo.review.maxQuestions);
      cfg.maxQuestions = provider.total;
      cfg.manualFeedback = true;
    } else provider = new SoloSampler(app.questions, setup.subject);
    const matchId = newId();
    const completion = new MatchCompletion(matchId);
    completionRef.current = completion;
    api
      .createMatch({
        id: matchId,
        mode: MODE_KEY[mode],
        ruleVersion: battleConfig.ruleVersion,
        ruleConfig: cfg,
        startedAt: Date.now(),
        participants: [{ side: 'A', studentId: setup.student.id, subject: setup.subject, hero: heroSnapshot(hero) }]
      })
      .then(() => {
        if (cancelled) {
          void api.events(matchId, [{ type: 'abort', endedAt: Date.now() }]).catch(() => undefined);
          return;
        }
        const engine = new TrainingEngine({ config: cfg, hero: heroSnapshot(hero), provider });
        const rec = new MatchRecorder(matchId, (message) => {
          if (completion.inactive) return;
          saveBlockedRef.current = true;
          engine.pause(performance.now());
          setSaveError(message);
        });
        engineRef.current = engine;
        if (import.meta.env.DEV) (window as unknown as { __arena?: unknown }).__arena = { engine };
        recRef.current = rec;
        engine.on((e) => handle(e, engine, rec));
        audio.preloadHero(hero.id);
        audio.bgm('battle');
        engine.start(performance.now());
        setBoot('running');
      })
      .catch((e) => {
        if (cancelled) return;
        setBootError(e instanceof Error ? e.message : '无法创建训练');
        setBoot('error');
      });
    return () => {
      cancelled = true;
      completion.cancel();
      const eng = engineRef.current;
      if (eng && !eng.finished) eng.abort(performance.now());
      audio.stopAll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handle = (e: TrainingEvent, engine: TrainingEngine, rec: MatchRecorder) => {
    const r = soloEventToRecord(e);
    if (r) rec.push(r);
    if (!hero) return;
    switch (e.type) {
      case 'ready':
        audio.sfx('ready');
        break;
      case 'round_open':
        setRoundBoth({ no: e.roundNo, q: e.question, locked: false, closed: false, chosen: null });
        break;
      case 'answer': {
        const cur = roundRef.current;
        if (cur) setRoundBoth({ ...cur, locked: true, chosen: e.optionId, closed: true, status: e.status });
        audio.sfx(e.status === 'correct' ? 'correct' : 'wrong');
        if (e.status === 'correct' && e.streak >= 3 && e.streak % 3 === 0) audio.sfx('combo');
        if (e.status === 'correct' && e.streak >= 2) combat.combo('A', e.streak);
        break;
      }
      case 'ultimate_ready':
        combat.charge('A');
        break;
      case 'attack':
        combat.attack({ side: 'A', hero, damage: e.damage, ultimate: e.ultimate, defeated: e.enemyHp === 0, scoreOnly: e.enemyHp === null });
        break;
      case 'round_closed': {
        if (!e.summary.interrupted) historyRef.current.push(e.summary);
        const cur = roundRef.current;
        if (cur) setRoundBoth({ ...cur, closed: true, locked: true, chosen: e.summary.optionId });
        break;
      }
      case 'finished': {
        const res = e.result;
        if (res.mode === 'campaign' && !res.cleared) audio.sfx('lose');
        else {
          audio.sfx('win');
          audio.voice(hero.id, 'win');
        }
        setEnding(true);
        completionRef.current?.waitForPresentation(combat.resultDelay(1050));
        finish(engine, rec);
        break;
      }
      default:
        break;
    }
  };

  const finish = (engine: TrainingEngine, rec: MatchRecorder) => {
    const result = engine.result;
    if (!result) return;
    void completionRef.current?.publish(rec, () => {
      app.setSoloResult({ matchId: rec.matchId, result, setup, rounds: historyRef.current.slice(), aborted: false });
      recentHero.set(setup.student.id, setup.heroId);
      app.go({ name: 'soloResult' });
    });
  };

  const retrySave = async () => {
    const rec = recRef.current;
    const eng = engineRef.current;
    const completion = completionRef.current;
    if (!rec || !eng || !completion || completion.inactive || retryingRef.current) return;
    retryingRef.current = true;
    setSaveBusy(true);
    const ok = await rec.retry();
    retryingRef.current = false;
    if (completion.inactive) return;
    setSaveBusy(false);
    if (ok) {
      saveBlockedRef.current = false;
      setSaveError('');
      if (eng.finished) finish(eng, rec);
      else if (!document.hidden) eng.resume(performance.now());
    }
  };

  const quit = async () => {
    const eng = engineRef.current;
    const rec = recRef.current;
    const completion = completionRef.current;
    if (!completion || completion.inactive) return;
    completion.cancel();
    setSaveBusy(true);
    if (eng && !eng.finished) eng.abort(performance.now());
    if (rec) await Promise.race([rec.flushed(), new Promise((r) => setTimeout(r, 1500))]);
    app.go(app.reviewReturn ?? { name: 'lobby' });
  };

  const pick = useCallback((_side: 'A' | 'B', index: number, ts?: number) => {
    const eng = engineRef.current;
    const r = roundRef.current;
    if (!eng || eng.paused || eng.finished || saveBlockedRef.current || completionRef.current?.inactive || !r || r.closed) return;
    const opt = r.q.options[index];
    if (opt) eng.submit(opt.id, ts ?? performance.now());
  }, []);

  useEffect(() => {
    if (boot !== 'running') return;
    const onKey = (ev: KeyboardEvent) => {
      const eng = engineRef.current;
      if (!eng || eng.finished || saveBlockedRef.current || completionRef.current?.inactive) return;
      if (ev.key === 'Escape') {
        if (ev.repeat || ev.defaultPrevented) return;
        ev.preventDefault();
        if (eng.paused) eng.resume(performance.now());
        else eng.pause(performance.now());
        return;
      }
      if (eng.paused) return;
      if ((ev.key === ' ' || ev.key === 'Enter') && !ev.repeat) {
        if (ev.target instanceof HTMLElement && ev.target.closest('button')) return;
        ev.preventDefault();
        eng.skipResolution(performance.now());
        return;
      }
      const r = roundRef.current;
      const act = mapKey({ A: keymap.A, B: keymap.B }, ev.key, ev.repeat, { A: r?.q.options.length ?? 0, B: r?.q.options.length ?? 0 });
      if (act) {
        ev.preventDefault();
        pick(act.side, act.index, ev.timeStamp);
      }
    };
    const onVis = () => document.hidden && engineRef.current?.pause(performance.now());
    let raf = 0;
    const loop = () => {
      engineRef.current?.tick(performance.now());
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    window.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [boot, keymap, pick]);

  if (!ok || !hero) return null;
  const eng = engineRef.current;
  if (boot === 'creating') return <div className="center-note">准备训练…</div>;
  if (boot === 'error')
    return (
      <div className="center-note">
        <p>{bootError}</p>
        <button className="btn" onClick={() => app.go(app.reviewReturn ?? { name: 'soloSetup' })}>
          返回
        </button>
      </div>
    );
  if (!eng) return null;

  const campaign = mode === 'campaign';
  const total = eng.totalRemainingMs();
  const phase = eng.phase;
  const qLeft = eng.questionRemainingMs();
  const qTotal = eng.config.questionTimeMs;
  const ratio = qLeft !== null && qTotal ? Math.min(qLeft / qTotal, 1) : phase === 'QUESTION_OPEN' ? 1 : 0;
  const panel: PanelView | null = round
    ? { q: round.q, locked: round.locked, closed: round.closed, chosen: round.chosen, followupMs: null }
    : null;
  const f = eng.fighter;
  const maxQ = eng.config.maxQuestions;

  return (
    <main className={`battle solo-battle mode-${mode}`} aria-label={TRAINING_LABELS[mode]}>
      <div className="battle-top">
        <BattleHud side="A" name={setup.student.name} hero={hero.name} subject={subjectMeta(setup.subject).name}
          charge={{ value: f.charge, ready: f.ultimateReady, needed: eng.config.chargeNeeded }} streak={f.streak} />
        <div className="clock">
          <button className="icon-btn" onClick={() => eng.pause(performance.now())} aria-label="暂停" disabled={eng.finished || saveBusy}>
            <Icon name="pause" />
          </button>
          {total !== null ? <div className="clock-time">{mmss(total)}</div> : <div className="clock-time">{maxQ ? `${Math.min(eng.roundCount, maxQ)}/${maxQ}` : ''}</div>}
          <div className="clock-round">{round ? `第 ${round.no} 题` : ''}</div>
        </div>
        {campaign && eng.enemyHp !== null ? (
          <BattleHud side="B" name={ENEMY.name} subject={TRAINING_LABELS[mode]} health={{ hp: eng.enemyHp, maxHp: eng.config.enemyHp ?? 100 }} />
        ) : <div className="score-plate">
          <div className="sp-ok">
            <span>答对</span><b>{eng.stats.correct}</b>
          </div>
          <div className="sp-bad"><span>答错</span><b>{eng.stats.wrong}</b></div>
          <div className="sp-unanswered"><span>未作答</span><b>{eng.stats.unanswered}</b></div>
        </div>}
      </div>

      <div className="arena">
        <div className="hero-col left">
          <HeroFigure hero={hero} side="A" motion={combat.motions.A} />
        </div>
        {campaign ? <div className="hero-col right enemy">
          <HeroFigure hero={ENEMY} side="B" motion={combat.motions.B} defeated={combat.defeated.B} />
        </div> : mode === 'review' && round?.closed ? (
          <div className="review-feedback" key={round.no}>
            <strong>{round.status === 'correct' ? '回答正确' : '再想一想'}</strong>
            <p>{round.q.explanation}</p>
          </div>
        ) : <div className="arena-mode">{TRAINING_LABELS[mode]}</div>}
        <CombatEffects items={combat.effects} />
        {phase === 'READY' && <div className="countdown">{Math.max(1, Math.ceil(eng.readyRemainingMs() / 1000))}</div>}
      </div>

      <div className={`battle-bottom single ${mode === 'review' ? 'manual-review' : ''}`}>
        <QuestionPanel
          side="A"
          view={panel}
          keepStem={mode === 'review'}
          keys={keymap.A}
          color="#3aa7ff"
          disabled={eng.paused || phase !== 'QUESTION_OPEN' || !!saveError || saveBusy}
          onPick={pick}
          timerRatio={phase === 'QUESTION_OPEN' ? ratio : 0}
          remainingMs={phase === 'QUESTION_OPEN' ? qLeft : null}
        />
        {round?.closed && phase === 'ROUND_RESOLUTION' && !eng.paused && !saveError && (
          <button className="btn next-q" onClick={() => eng.skipResolution(performance.now())} aria-label={mode === 'review' && eng.roundCount === maxQ ? '查看结算' : '下一题'}>
            <Icon name="play" size={30} />
            {mode === 'review' && <span>{eng.roundCount === maxQ ? '查看结算' : '下一题'}</span>}
          </button>
        )}
      </div>

      {eng.paused && !saveError && !ending && <PauseOverlay onResume={() => eng.resume(performance.now())} onQuit={quit} busy={saveBusy} />}
      {saveError && <SaveErrorOverlay message={saveError} onRetry={retrySave} onQuit={quit} busy={saveBusy} />}
    </main>
  );
}
