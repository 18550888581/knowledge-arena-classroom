import { memo, useEffect, useRef, useState } from 'react';
import type { QuestionSnapshot, Side } from '../../domain/types';
import { subjectMeta } from '../../domain/heroes';
import { Icon } from './Icon';

export const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function HpBar({ hp, maxHp, side, low }: { hp: number; maxHp: number; side: Side; low?: boolean }) {
  const pct = (hp / maxHp) * 100;
  return (
    <div className={`hpbar ${side === 'B' ? 'right' : ''} ${low ? 'low' : ''}`} role="meter" aria-label="生命值" aria-valuenow={hp} aria-valuemin={0} aria-valuemax={maxHp}>
      <div className="hp-track" aria-hidden="true">
        <div className="hp-ghost" style={{ width: `${pct}%` }} />
        <div className="hp-fill" style={{ width: `${pct}%` }} />
      </div>
      <span className="hp-text" aria-hidden="true">{hp} / {maxHp}</span>
    </div>
  );
}

export function ChargePips({ charge, ready, needed = 3, side }: { charge: number; ready: boolean; needed?: number; side: Side }) {
  return (
    <div className={`pips ${ready ? 'ready' : ''} ${side === 'B' ? 'right' : ''}`}
      role="img" aria-label={ready ? '大招已就绪' : `大招充能 ${charge} / ${needed}`}>
      <span className="pips-label"><Icon name="bolt" size={20} />{ready ? '大招就绪' : '大招'}</span>
      <span className="pips-track" aria-hidden="true">
        {Array.from({ length: needed }, (_, i) => <span key={i} className={i < charge ? 'on' : ''} />)}
      </span>
      <span className="pips-value" aria-hidden="true">{charge}/{needed}</span>
    </div>
  );
}

export function BattleHud({ side, name, hero, subject, health, charge, streak, champion }: {
  side: Side;
  name: string;
  hero?: string;
  subject?: string;
  health?: { hp: number; maxHp: number };
  charge?: { value: number; ready: boolean; needed: number };
  streak?: number;
  champion?: number;
}) {
  return (
    <section className={`nameplate ${side === 'B' ? 'right' : 'left'}`} aria-label={side === 'A' ? '左方状态' : '右方状态'}>
      <div className="np-name">
        {champion !== undefined && <Icon name="crown" size={22} className="np-crown" />}
        <b>{name}</b>
        {champion !== undefined && champion > 0 && <em>{champion} 连胜</em>}
      </div>
      {(hero || subject) && <div className="np-sub">{hero && <span>{hero}</span>}{subject && <span>{subject}</span>}</div>}
      {health && <HpBar {...health} side={side} low={health.hp > 0 && health.hp * 4 <= health.maxHp} />}
      {charge && <div className="hero-meta">
        <ChargePips charge={charge.value} ready={charge.ready} needed={charge.needed} side={side} />
        {streak !== undefined && streak >= 2 && <span className="streak">×{streak}</span>}
      </div>}
    </section>
  );
}

const KEY_LABEL = (k: string) => k.toUpperCase();

export interface PanelView {
  q: QuestionSnapshot;
  locked: boolean;
  closed: boolean;
  chosen: string | null;
  followupMs: number | null;
}

/** 单侧答题面板。未结束前只显示“已锁定”，不显示对错，避免同屏泄露答案。 */
export const QuestionPanel = memo(function QuestionPanel({
  side,
  view,
  keys,
  color,
  disabled,
  onPick,
  keepStem,
  timerRatio,
  remainingMs
}: {
  side: Side;
  view: PanelView | null;
  keys: string[];
  color: string;
  disabled: boolean;
  onPick: (side: Side, index: number, timestamp: number) => void;
  keepStem?: boolean;
  timerRatio: number;
  remainingMs: number | null;
}) {
  if (!view) return <div className={`qpanel qwaiting side-${side}`} style={{ ['--side' as string]: color }}>准备答题</div>;
  const { q, locked, closed, chosen, followupMs } = view;
  const seconds = remainingMs === null || locked || closed ? null : Math.ceil(remainingMs / 1000);
  const subject = subjectMeta(q.subjectId);
  const long = q.stem.replace(/[\x00-\x7f]{2}/g, '_').length > 48;
  const longOptions = q.options.some(o => o.text.length > 22);
  return (
    <div className={`qpanel side-${side} ${long ? 'long-stem' : ''} ${longOptions ? 'long-options' : ''} ${locked && !closed ? 'locked' : ''} ${closed ? 'closed' : ''} ${seconds !== null && seconds <= 3 ? 'time-low' : ''}`} style={{ ['--side' as string]: color }}>
      <div className="qtimer">
        <i style={{ transform: `scaleX(${Math.max(0, Math.min(1, timerRatio))})` }} />
      </div>
      <div className="qsubject">
        <span className="qsubject-tag"><span className="dot" style={{ backgroundColor: subject.color }} />{subject.name}</span>
        {followupMs !== null && !locked && !closed ? (
          <span className="qfollow"><strong>补答 {(Math.ceil(followupMs / 100) / 10).toFixed(1)} 秒</strong><span>答对可积累连击与充能</span></span>
        ) : locked && !closed ? <span className="qlocked"><Icon name="check" size={17} />已锁定</span>
          : seconds !== null ? <span className="qseconds"><Icon name="timer" size={17} />{seconds} 秒</span> : null}
      </div>
      {closed && !keepStem ? <div className="qexplain"><b>解析</b> {q.explanation}</div> : <div className="qstem">{q.stem}</div>}
      <div className={`qopts ${q.type === 'true_false' ? 'tf' : ''}`}>
        {q.options.map((o, i) => {
          const isCorrect = o.id === q.correctOptionId;
          const cls = closed ? (isCorrect ? 'right' : o.id === chosen ? 'wrong' : 'dim') : '';
          return (
            <button
              key={o.id}
              className={`qopt ${cls}`}
              disabled={disabled || locked}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                onPick(side, i, e.timeStamp);
              }}
              onClick={(e) => { if (e.detail === 0) onPick(side, i, e.timeStamp); }}
            >
              <kbd>{KEY_LABEL(keys[i] ?? '')}</kbd>
              <span>{o.text}</span>
              {closed && isCorrect && <Icon name="check" size={26} className="mark" />}
              {closed && !isCorrect && o.id === chosen && <Icon name="close" size={26} className="mark" />}
            </button>
          );
        })}
      </div>
    </div>
  );
});

/** 每帧刷新（≈30fps）的小钩子，用于让基于 performance.now() 的计时在界面上流动。 */
export function useFrame(active: boolean) {
  const [, set] = useState(0);
  const last = useRef(0);
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    const loop = (t: number) => {
      if (t - last.current >= 33) {
        last.current = t;
        set((n) => (n + 1) % 1e9);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [active]);
}
