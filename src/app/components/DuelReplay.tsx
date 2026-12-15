import { useEffect, useState } from 'react';
import type { RecordDetail } from '../../api';
import { traceHp } from '../../core/debrief';
import type { Side } from '../../domain/types';
import { Icon } from './Icon';

export function replayData(detail: RecordDetail, name: string) {
  const { record, duel } = detail;
  const other = record.opponent;
  if (!duel || !other || !duel.rounds.length || !record.initialHp || !other.initialHp) return null;
  const left = duel.side === 'A';
  const names = left ? { A: name, B: other.name } : { A: other.name, B: name };
  const start = left ? { A: record.initialHp, B: other.initialHp } : { B: record.initialHp, A: other.initialHp };
  const frames = traceHp(start, duel.rounds);
  const end = frames.at(-1)!.hp;
  if (end[duel.side] !== record.finalHp || end[left ? 'B' : 'A'] !== other.finalHp) return null;
  return { names, start, frames };
}

export function DuelReplay({ data, index, select }: {
  data: NonNullable<ReturnType<typeof replayData>>; index: number; select: (index: number) => void;
}) {
  const { frames, names, start } = data;
  const [auto, setAuto] = useState(false);
  const end = frames.length - 1;
  const f = frames[index];
  const sides: Side[] = ['A', 'B'];
  const x = (i: number) => 12 + 976 * i / end;
  const y = (i: number, side: Side) => 12 + 138 * (1 - frames[i].hp[side] / start[side]);
  const seek = (i: number) => { setAuto(false); select(i); };
  useEffect(() => {
    if (!auto) return;
    if (index === end) { setAuto(false); return; }
    const t = window.setTimeout(() => select(index + 1), 2000);
    return () => window.clearTimeout(t);
  }, [index, end, auto, select]);

  return <section className="duel-trace">
    <header>
      {sides.map(side => <b key={side} className={'side-'+side}>{names[side]}　{f.hp[side]} / {start[side]}　{Math.round(f.hp[side]/start[side]*100)}%</b>)}
    </header>
    <div className="trace-area">
      <div aria-hidden="true"><span>100%</span><span>50%</span><span>0%</span></div>
      <svg viewBox="0 0 1000 162" preserveAspectRatio="none" role="img" aria-label="双方每回合结束时剩余生命值占比"
        onPointerDown={e => {
          const r = e.currentTarget.getBoundingClientRect();
          seek(Math.max(0, Math.min(end, Math.round(((e.clientX-r.left)/r.width*1000-12)/976*end))));
        }}>
        {[12,81,150].map(v => <path key={v} d={`M12 ${v}h976`} stroke="#61758d" strokeDasharray="6 6" />)}
        <rect x={x(index)} width={988-x(index)} height="162" fill="#111f30" />
        {sides.map(side => <g key={side} className={'side-'+side} stroke="var(--side)">
          <path d={'M12 12' + frames.slice(1).map((_,i) => `H${x(i+1)}V${y(i+1,side)}`).join('')}
            strokeWidth="3" fill="none" strokeDasharray={side === 'A' ? undefined : '8 4'} />
          {frames.map((v,i) => v.attacker === (side === 'A' ? 'B' : 'A') &&
            <circle key={i} cx={x(i)} cy={y(i,side)} r={v.ultimate ? 6.8 : 4.5} strokeWidth="2"
              fill={v.ultimate ? '#ffe7a5' : '#0f2135'} />)}
        </g>)}
        <path d={`M${x(index)} 2V160`} stroke="#f7d58d" strokeWidth="2" />
        {sides.map(s => <circle key={s} className={'side-'+s} cx={x(index)} cy={y(index,s)} r="6" fill="var(--side)" stroke="#fff"/>)}
      </svg>
    </div>
    <div className="trace-controls">
      <button className="icon-btn" onClick={() => { if (index === end) select(0); setAuto(!auto); }}
        aria-label={auto ? '暂停回放' : '自动回放'}><Icon name={auto ? 'pause' : 'play'} /></button>
      <button className="icon-btn" aria-label="上一回合" disabled={!index} onClick={() => seek(index-1)}><Icon name="back" /></button>
      <input type="range" aria-label="回放回合" min={0} max={end} value={index} onChange={e => seek(Number(e.target.value))} />
      <button className="icon-btn" aria-label="下一回合" disabled={index === end} onClick={() => seek(index+1)}><Icon name="next" /></button>
      <b>{index} / {end} 回合</b>
    </div>
    <div className="trace-event">
      <span>{!index ? '对战开始' : f.attacker ? `${names[f.attacker]} · ${f.ultimate ? '大招' : '普攻'} ${f.damage} 点` : '本回合无人抢答成功'}</span>
      <strong>{f.leader === 'draw' ? '双方生命值占比相同' : names[f.leader] + (f.turn ? ' 反超' : ' 领先')}</strong>
      {frames.map((v, i) => v.turn && <button className="btn small" key={i} onClick={() => seek(i)}>第 {i} 回合反超</button>)}
    </div>
  </section>;
}
