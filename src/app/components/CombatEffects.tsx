import { memo, useEffect, useRef, useState, type CSSProperties } from 'react';
import type { HeroConfig, Side } from '../../domain/types';
import { audio } from '../../services/audio';
import { HeroArt } from './HeroArt';
import { Icon } from './Icon';

interface Attack {
  side: Side;
  hero: HeroConfig;
  damage: number;
  ultimate: boolean;
  defender?: HeroConfig;
  defeated?: boolean;
  scoreOnly?: boolean;
}

type Effect =
  | ({ kind: 'attack' } & Attack)
  | { kind: 'charge'; side: Side }
  | { kind: 'combo'; side: Side; streak: number };

type Motion = { kind: 'lunge' | 'surge' | 'recoil' | 'heavy-recoil' };
type EffectEntry = Effect & { id: number };

const STRIKE = { launch: 48, impact: 220, lifetime: 980 };
const ULTIMATE = { launch: 260, impact: 535, lifetime: 1390 };
const sparks = Array.from({ length: 12 }, (_, i) => ({
  '--angle': `${i * 30 + (i % 2) * 6}deg`,
  '--distance': `${3.2 + (i % 3) * .9}rem`
} as CSSProperties));

export function useCombatEffects() {
  const [effects, setEffects] = useState<EffectEntry[]>([]);
  const [motions, setMotions] = useState<Partial<Record<Side, Motion>>>({});
  const [defeated, setDefeated] = useState<Partial<Record<Side, boolean>>>({});
  const effectId = useRef(0);
  const lastAttackEnd = useRef(0);
  const timers = useRef(new Set<number>());

  useEffect(() => {
    const pending = timers.current;
    return () => {
      pending.forEach((timer) => window.clearTimeout(timer));
      pending.clear();
    };
  }, []);

  function schedule(run: () => void, delay: number) {
    const timer = window.setTimeout(() => {
      timers.current.delete(timer);
      run();
    }, delay);
    timers.current.add(timer);
  }

  function show(effect: Effect, lifetime: number) {
    const id = ++effectId.current;
    setEffects((current) => [...current.slice(-7), { ...effect, id }]);
    schedule(() => setEffects((current) => current.filter((item) => item.id !== id)), lifetime);
  }

  function knockOut(side: Side) {
    setDefeated((current) => ({ ...current, [side]: true }));
  }

  function attack(data: Attack) {
    const { side, hero, ultimate, defender } = data;
    const target: Side = side === 'A' ? 'B' : 'A';
    const timing = ultimate ? ULTIMATE : STRIKE;
    lastAttackEnd.current = performance.now() + timing.lifetime;
    show({ ...data, kind: 'attack' }, timing.lifetime);
    setMotions((current) => ({ ...current, [side]: { kind: ultimate ? 'surge' : 'lunge' } }));
    const sound = ultimate ? 'ultimate' : 'attack';
    audio.sfx(sound);
    audio.voice(hero.id, sound);
    schedule(() => {
      setMotions((current) => ({ ...current, [target]: { kind: ultimate ? 'heavy-recoil' : 'recoil' } }));
      if (data.defeated) knockOut(target);
      audio.sfx('hit');
      if (defender) audio.voice(defender.id, 'hit');
    }, timing.impact);
  }

  return {
    effects,
    motions,
    defeated,
    attack,
    knockOut,
    charge: (side: Side) => show({ kind: 'charge', side }, 960),
    combo: (side: Side, streak: number) => show({ kind: 'combo', side, streak }, 900),
    resultDelay: (minimum: number) => Math.max(minimum, lastAttackEnd.current - performance.now())
  };
}

export const CombatEffects = memo(function CombatEffects({ items }: { items: EffectEntry[] }) {
  return (
    <div className="combat-effects" aria-hidden="true">
      {items.map((item) => {
        if (item.kind === 'attack') return <Strike key={item.id} attack={item} />;
        return item.kind === 'charge'
          ? <div key={item.id} className={`charge-halo on-${item.side}`} />
          : <div key={item.id} className={`combo-float on-${item.side}`}>连击 ×{item.streak}</div>;
      })}
    </div>
  );
});

function Strike({ attack: { side, hero, damage, ultimate, scoreOnly } }: { attack: Attack }) {
  const { launch, impact } = ultimate ? ULTIMATE : STRIKE;
  const style = {
    '--fx': hero.palette[0],
    '--launch': `${launch}ms`,
    '--travel': `${impact - launch}ms`,
    '--impact': `${impact}ms`
  } as CSSProperties;
  return (
    <div className={`strike from-${side} ${ultimate ? 'ultimate' : ''}`} data-hero-type={hero.typeId} style={style}>
      {ultimate && <div className="ultimate-light" />}
      <div className="strike-direction">
        <div className="strike-path">
          <div className="strike-trail" />
          <div className="strike-tracer"><span className="strike-head" /></div>
        </div>
      </div>
      <div className="strike-impact">
        <span className="impact-ring" />
        <span className="impact-ring second" />
        <span className="impact-core" />
        {(ultimate ? sparks : sparks.slice(0, 8)).map((spark, i) => (
          <span key={i} className="impact-spark" style={spark} />
        ))}
      </div>
      <div className="strike-value"><b>{scoreOnly ? '+1' : `−${damage}`}</b></div>
      {ultimate && (
        <div className="ultimate-card">
          <HeroArt hero={hero} flip={side === 'B'} />
          <div className="ultimate-caption"><span><Icon name="bolt" size={21} />大招</span><b>{hero.name}</b></div>
        </div>
      )}
    </div>
  );
}

export function HeroFigure({ hero, side, motion, defeated, low }: {
  hero: HeroConfig;
  side: Side;
  motion?: Motion;
  defeated?: boolean;
  low?: boolean;
}) {
  const figure = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!figure.current || !motion || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const direction = side === 'A' ? 1 : -1;
    const move = (x: number, y: number, scale: number, tilt: number) =>
      `translate(${x * direction}%, ${y}%) rotate(${tilt * direction}deg) scale(${scale})`;

    let frames: Keyframe[];
    let duration: number;
    if (motion.kind === 'lunge' || motion.kind === 'surge') {
      const ultimate = motion.kind === 'surge';
      duration = ultimate ? 860 : 460;
      frames = [
        { transform: 'none', filter: 'none', offset: 0 },
        { transform: move(ultimate ? -6 : -3, 0, .98, -1), filter: 'brightness(1.12)', offset: ultimate ? .30 : .16, easing: 'cubic-bezier(.17,.85,.2,1)' },
        { transform: move(ultimate ? 18 : 12, ultimate ? -3 : -1, ultimate ? 1.14 : 1.07, 2), filter: 'brightness(1.25)', offset: (ultimate ? ULTIMATE.impact : STRIKE.impact) / duration, easing: 'ease-out' },
        { transform: 'none', filter: 'none', offset: 1 }
      ];
    } else {
      const heavy = motion.kind === 'heavy-recoil';
      duration = heavy ? 500 : 325;
      frames = [
        { transform: 'none', filter: 'none', offset: 0 },
        { transform: move(heavy ? -10 : -6, heavy ? 2 : 0, .97, heavy ? -5 : -2), filter: 'brightness(1.4) saturate(1.3)', offset: .17, easing: 'ease-out' },
        { transform: move(heavy ? 2 : 1, 0, 1, 1), filter: 'none', offset: .56 },
        { transform: 'none', filter: 'none', offset: 1 }
      ];
    }
    const animation = figure.current.animate(frames, { duration });
    return () => animation.cancel();
  }, [motion, side]);

  return (
    <div ref={figure} className={`figure ${defeated ? 'ko' : ''} ${low ? 'low' : ''}`}>
      <HeroArt hero={hero} flip={side === 'B'} />
      <div className="figure-shadow" />
    </div>
  );
}
