import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../api';
import { BattleEngine, type BattleEvent, type RoundSummary } from '../../core/battleEngine';
import { DEFAULT_KEYMAP, mapKey } from '../../core/inputController';
import type { Side } from '../../domain/types';
import { battleConfig, heroById, heroSnapshot, subjectMeta } from '../../domain/heroes';
import { audio } from '../../services/audio';
import { PkSampler } from '../../services/questionSampler';
import { MatchCompletion, MatchRecorder, pkEventToRecord } from '../../services/recorder';
import { recentHero } from '../../services/storage';
import { BattleHud, QuestionPanel, mmss, useFrame, type PanelView } from '../components/BattleParts';
import { CombatEffects, HeroFigure, useCombatEffects } from '../components/CombatEffects';
import { Icon } from '../components/Icon';
import { PauseOverlay, SaveErrorOverlay } from '../components/Overlays';
import { newId, useApp, type PkSetup } from '../store';

interface RoundView {
  no: number;
  q: Record<Side, import('../../domain/types').QuestionSnapshot>;
  locked: Record<Side, boolean>;
  chosen: Record<Side, string | null>;
  closed: boolean;
}

const SIDE_COLOR: Record<Side, string> = { A: '#3aa7ff', B: '#ff5d6c' };

export function PkBattle() {
  const app = useApp();
  const setup = app.pk as Required<PkSetup>;
  const ready = !!(setup.A && setup.B && setup.subjectA && setup.subjectB && setup.heroA && setup.heroB);
  const heroes = ready ? { A: heroById(setup.heroA), B: heroById(setup.heroB) } : null;
  const keymap = app.settings.keymap ?? DEFAULT_KEYMAP;

  const [boot, setBoot] = useState<'creating' | 'running' | 'error'>('creating');
  const [bootError, setBootError] = useState('');
  const [round, setRound] = useState<RoundView | null>(null);
  const [saveError, setSaveError] = useState('');
  const [saveBusy, setSaveBusy] = useState(false);
  const [ending, setEnding] = useState(false);
  const engineRef = useRef<BattleEngine | null>(null);
  const recorderRef = useRef<MatchRecorder | null>(null);
  const completionRef = useRef<MatchCompletion | null>(null);
  const saveBlockedRef = useRef(false);
  const retryingRef = useRef(false);
  const roundsRef = useRef<RoundSummary[]>([]);
  const classRef = useRef<'same' | 'cross'>('same');
  const roundRef = useRef<RoundView | null>(null);

  useFrame(boot === 'running');
  const combat = useCombatEffects();

  const setRoundBoth = (r: RoundView | null) => {
    roundRef.current = r;
    setRound(r);
  };
  // ---------- 开局 ----------
  useEffect(() => {
    if (!ready || !heroes) {
      app.go({ name: 'lobby' });
      return;
    }
    let cancelled = false;
    const sampler = new PkSampler(app.questions, { A: setup.subjectA, B: setup.subjectB });
    classRef.current = sampler.classification;
    const matchId = newId();
    const completion = new MatchCompletion(matchId);
    completionRef.current = completion;
    const body = {
      id: matchId,
      mode: 'pk',
      classification: sampler.classification,
      arenaSessionId: app.arena.id,
      ruleVersion: battleConfig.ruleVersion,
      ruleConfig: battleConfig.pk,
      startedAt: Date.now(),
      participants: [
        { side: 'A', studentId: setup.A.id, subject: setup.subjectA, hero: heroSnapshot(heroes.A) },
        { side: 'B', studentId: setup.B.id, subject: setup.subjectB, hero: heroSnapshot(heroes.B) }
      ]
    };
    api
      .createMatch(body)
      .then(() => {
        if (cancelled) {
          void api.events(matchId, [{ type: 'abort', endedAt: Date.now() }]).catch(() => undefined);
          return;
        }
        const engine = new BattleEngine({
          config: battleConfig.pk,
          heroes: { A: heroSnapshot(heroes.A), B: heroSnapshot(heroes.B) },
          provider: sampler
        });
        const recorder = new MatchRecorder(matchId, (message) => {
          if (completion.inactive) return;
          saveBlockedRef.current = true;
          engine.pause(performance.now());
          setSaveError(message);
        });
        engineRef.current = engine;
        if (import.meta.env.DEV) (window as unknown as { __arena?: unknown }).__arena = { engine };
        recorderRef.current = recorder;
        recentHero.set(setup.A.id, setup.heroA);
        recentHero.set(setup.B.id, setup.heroB);
        engine.on((e) => handleEvent(e, engine, recorder));
        audio.preloadHero(heroes.A.id);
        audio.preloadHero(heroes.B.id);
        audio.bgm('battle');
        engine.start(performance.now());
        setBoot('running');
      })
      .catch((e) => {
        if (cancelled) return;
        setBootError(e instanceof Error ? e.message : '无法创建对局');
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

  // ---------- 引擎事件 → 记录 / 音频 / 特效 ----------
  const handleEvent = (e: BattleEvent, engine: BattleEngine, recorder: MatchRecorder) => {
    const rec = pkEventToRecord(e);
    if (rec) recorder.push(rec);
    if (!heroes) return;
    switch (e.type) {
      case 'ready':
        audio.sfx('ready');
        break;
      case 'round_open':
        setRoundBoth({
          no: e.roundNo,
          q: e.questions,
          locked: { A: false, B: false },
          chosen: { A: null, B: null },
          closed: false
        });
        break;
      case 'answer': {
        const r = roundRef.current;
        if (r) setRoundBoth({ ...r, locked: { ...r.locked, [e.side]: true }, chosen: { ...r.chosen, [e.side]: e.optionId } });
        audio.sfx('click');
        if (e.status === 'correct' && e.streak >= 3 && e.streak % 3 === 0) audio.sfx('combo');
        if (e.streak >= 2 && e.status === 'correct') combat.combo(e.side, e.streak);
        break;
      }
      case 'ultimate_ready':
        audio.sfx('combo');
        combat.charge(e.side);
        break;
      case 'attack':
        combat.attack({ side: e.attacker, hero: heroes[e.attacker], damage: e.damage, ultimate: e.ultimate,
          defender: heroes[e.defender], defeated: e.defenderHp === 0 });
        break;
      case 'low_hp':
        audio.sfx('lowhp');
        break;
      case 'round_closed': {
        const r = roundRef.current;
        if (r) setRoundBoth({ ...r, closed: true, chosen: { A: e.summary.answers.A.optionId, B: e.summary.answers.B.optionId } });
        if (!e.summary.interrupted) roundsRef.current.push(e.summary);
        const mine = e.summary.answers;
        if (mine.A.status === 'correct' || mine.B.status === 'correct') audio.sfx('correct');
        else if (mine.A.status === 'wrong' || mine.B.status === 'wrong') audio.sfx('wrong');
        break;
      }
      case 'finished': {
        const r = e.result;
        if (r.winner === 'draw') audio.sfx('draw');
        else {
          audio.sfx('win');
          audio.voice(heroes[r.winner].id, 'win');
          const loser: Side = r.winner === 'A' ? 'B' : 'A';
          if (r.reason !== 'ko') combat.knockOut(loser);
          audio.voice(heroes[loser].id, 'ko');
        }
        setEnding(true);
        completionRef.current?.waitForPresentation(combat.resultDelay(1450));
        finish(engine, recorder);
        break;
      }
      case 'aborted':
        break;
      default:
        break;
    }
  };

  const finish = (engine: BattleEngine, recorder: MatchRecorder) => {
    const result = engine.result;
    if (!result) return;
    void completionRef.current?.publish(recorder, () => {
      const arenaState = app.arena.record(setup.A.id, setup.B.id, result.winner);
      app.syncArena();
      app.setPkResult({ matchId: recorder.matchId, result, rounds: roundsRef.current.slice(), setup, classification: classRef.current, arena: arenaState, aborted: false });
      app.go({ name: 'pkResult' });
    });
  };

  // 保存失败后重试成功，若比赛已结束则继续结算
  const retrySave = async () => {
    const rec = recorderRef.current;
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
    const rec = recorderRef.current;
    const completion = completionRef.current;
    if (!completion || completion.inactive) return;
    completion.cancel();
    setSaveBusy(true);
    if (eng && !eng.finished) eng.abort(performance.now());
    if (rec) await Promise.race([rec.flushed(), new Promise((r) => setTimeout(r, 1500))]);
    app.go({ name: 'lobby' });
  };

  // ---------- 输入 ----------
  const pick = useCallback((side: Side, index: number, ts?: number) => {
    const eng = engineRef.current;
    const r = roundRef.current;
    if (!eng || eng.paused || eng.finished || saveBlockedRef.current || completionRef.current?.inactive || !r || r.closed) return;
    const opt = r.q[side].options[index];
    if (!opt) return;
    eng.submit(side, opt.id, ts ?? performance.now());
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
      const r = roundRef.current;
      const count = { A: r?.q.A.options.length ?? 0, B: r?.q.B.options.length ?? 0 };
      const act = mapKey(keymap, ev.key, ev.repeat, count);
      if (act) {
        ev.preventDefault();
        pick(act.side, act.index, ev.timeStamp);
      }
    };
    const onVis = () => {
      if (document.hidden) engineRef.current?.pause(performance.now());
    };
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

  if (!ready || !heroes) return null;
  const eng = engineRef.current;

  if (boot === 'creating') return <div className="center-note">准备对局…</div>;
  if (boot === 'error')
    return (
      <div className="center-note">
        <p>{bootError}</p>
        <button className="btn" onClick={() => app.go({ name: 'pkSetup' })}>
          返回
        </button>
      </div>
    );
  if (!eng) return null;

  const phase = eng.phase;
  const inReady = phase === 'READY';
  const inFollowup = phase === 'FOLLOWUP_WINDOW';
  const qLeft = eng.questionRemainingMs();
  const qRatio = qLeft / (inFollowup ? battleConfig.pk.followupMs : battleConfig.pk.questionTimeMs);
  const students = { A: setup.A, B: setup.B };
  const subjects = { A: setup.subjectA, B: setup.subjectB };
  const view = (side: Side): PanelView | null =>
    round
      ? {
          q: round.q[side],
          locked: round.locked[side],
          closed: round.closed,
          chosen: round.chosen[side],
          followupMs: inFollowup && !round.locked[side] ? qLeft : null
        }
      : null;
  const champion = app.arenaState.championId;

  return (
    <main className="battle pk-battle" aria-label="双人对战">
      <div className="battle-top">
        {(['A', 'B'] as Side[]).map((s) => {
          const f = eng.fighters[s];
          return <BattleHud key={s} side={s} name={students[s].name} hero={heroes[s].name} subject={subjectMeta(subjects[s]).name}
            health={f} charge={{ value: f.charge, ready: f.ultimateReady, needed: battleConfig.pk.chargeNeeded }}
            streak={f.streak} champion={champion === students[s].id ? app.arenaState.streak : undefined} />;
        })}
        <div className="clock">
          <button className="icon-btn" onClick={() => eng.pause(performance.now())} aria-label="暂停" disabled={eng.finished || saveBusy}>
            <Icon name="pause" />
          </button>
          <div className="clock-time">{mmss(eng.matchRemainingMs())}</div>
          <div className="clock-round">{round ? `第 ${round.no} 题` : ''}</div>
        </div>
      </div>

      <div className="arena">
        {!inReady && <div className="arena-vs" aria-hidden="true">VS</div>}
        {(['A', 'B'] as Side[]).map((s) => {
          const f = eng.fighters[s];
          return (
            <div key={s} className={`hero-col ${s === 'A' ? 'left' : 'right'}`}>
              <HeroFigure hero={heroes[s]} side={s} motion={combat.motions[s]} defeated={combat.defeated[s]} low={f.hp > 0 && f.hp * 4 <= f.maxHp} />
            </div>
          );
        })}
        <CombatEffects items={combat.effects} />
        {inReady && <div className="countdown">{Math.max(1, Math.ceil(eng.readyRemainingMs() / 1000))}</div>}
      </div>

      <div className="battle-bottom">
        {(['A', 'B'] as Side[]).map((s) => (
          <QuestionPanel
            key={s}
            side={s}
            view={view(s)}
            keys={keymap[s]}
            color={SIDE_COLOR[s]}
            disabled={eng.paused || inReady || !!saveError || saveBusy || eng.finished}
            onPick={pick}
            timerRatio={phase === 'QUESTION_OPEN' || (inFollowup && !round?.locked[s]) ? qRatio : 0}
            remainingMs={phase === 'QUESTION_OPEN' ? qLeft : null}
          />
        ))}
      </div>

      {eng.paused && !saveError && !ending && <PauseOverlay onResume={() => eng.resume(performance.now())} onQuit={quit} busy={saveBusy} />}
      {saveError && <SaveErrorOverlay message={saveError} onRetry={retrySave} onQuit={quit} busy={saveBusy} />}
    </main>
  );
}
