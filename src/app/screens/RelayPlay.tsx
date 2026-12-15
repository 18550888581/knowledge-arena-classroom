import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { move, points, type RelayGame } from '../../core/relay';
import { subjectMeta } from '../../domain/heroes';
import type { Student } from '../../domain/types';
import { audio } from '../../services/audio';
import { Icon } from '../components/Icon';
import { Dialog, QuickToggles } from '../components/Overlays';
import { Orrery, Sky } from '../components/Sky';

function Countdown({ deadline, seconds, index, expire }: {
  deadline: number; seconds: number; index: number; expire: Dispatch<SetStateAction<RelayGame | null>>;
}) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    const timer = window.setInterval(() => {
      const t = performance.now();
      setNow(t);
      if (t > deadline) expire(g => g && move(g, { type: 'tick', index, now: t }));
    }, 60);
    return () => window.clearInterval(timer);
  }, [deadline, index, expire]);
  const left = Math.max(0, deadline - now);
  return <div className={'relay-time' + (left <= 3000 ? ' low' : '')}>
    <span>{Math.ceil(left / 1000)} 秒</span><div><i style={{ transform: `scaleX(${left / (1000 * seconds)})` }} /></div>
  </div>;
}

export function RelayPlay({ game, setGame, players, quit }: {
  game: RelayGame; setGame: Dispatch<SetStateAction<RelayGame | null>>; players: Map<string, Student>; quit: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const { index, answers, deck, deadline, pausedAt, queue, plan } = game;
  const q = deck[index];
  const answer = answers[index];
  const { correct, target, streak } = points(game);
  const player = players.get(queue[0]);
  const paused = pausedAt !== null;
  const last = index === deck.length - 1;
  const right = q.options.findIndex(o => o.id === q.correctOptionId);
  const send = (type: 'pause' | 'resume' | 'next' | 'swap' | 'pick', option: string | null = null) => {
    const now = performance.now();
    setGame(g => g && move(g, { type, now, index, option }));
  };

  useEffect(() => {
    if (answer) audio.sfx(answer.status === 'correct' ? streak >= 3 ? 'combo' : 'correct' : answer.status === 'shown' ? 'click' : 'wrong');
  }, [answer, streak]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.isComposing || paused) return;
      if (e.key === 'Escape') { e.preventDefault(); send('pause'); return; }
      if (answer) {
        if (e.key === ' ' || (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement))) {
          e.preventDefault(); send('next');
        }
        return;
      }
      const pos = 'abcd'.indexOf(e.key.toLowerCase());
      const option = q.options[pos >= 0 ? pos : '1234'.indexOf(e.key)];
      if (option) { e.preventDefault(); send('pick', option.id); }
    };
    const visibility = () => { if (document.hidden) send('pause'); };
    window.addEventListener('keydown', key);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.removeEventListener('keydown', key);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [index, q, answer, paused, setGame]);

  return <main className="relay relay-play" aria-label="全班接力">
    <Sky />
    <header className="relay-bar">
      <button className="icon-btn" onClick={() => send('pause')} aria-label="暂停"><Icon name="pause" /></button>
      <h1>全班接力</h1>
      <div className="relay-steps" aria-label={`第 ${index+1} 题，共 ${deck.length} 题`}>
        {deck.map((_, i) => <i key={i} className={answers[i]?.status ?? (index === i ? 'current' : '')}>
          {answers[i] ? <Icon size={19} name={answers[i].status === 'correct' ? 'check' : answers[i].status === 'wrong' ? 'close' : answers[i].status === 'timeout' ? 'timer' : 'book'} /> : i + 1}
        </i>)}
      </div>
      <QuickToggles />
    </header>
    <section className="relay-board">
      <aside className="relay-score">
        <div className="star-meter"><Orrery total={deck.length} count={correct} />
          <b key={correct}>{correct}<small> / {deck.length}</small></b>
          <span>{correct >= target ? '目标达成' : `目标 ${target} 颗星`}</span>
        </div>
        <div className="relay-player">
          <span>{player ? `本题接力 · ${player.no} 号` : '参与方式'}</span>
          <h2>{player?.name ?? '全班讨论'}</h2>
          {player && !answer && queue.length > 1 ?
            <button className="btn" onClick={() => send('swap')}><Icon name="refresh" size={19}/>换人</button>
            : <p>{streak >= 2 ? `连续答对 ${streak} 题` : player ? '本局只计班级成绩' : '共同商量后选出答案'}</p>}
        </div>
      </aside>
      <section className="relay-question" key={index}>
        <header>
          <b style={{color:subjectMeta(q.subjectId).color}}>{subjectMeta(q.subjectId).name} · {q.type === 'true_false' ? '判断题' : '单选题'}</b>
          <span>第 {index + 1} / {deck.length} 题</span>
          {!paused && !answer && deadline !== null && <Countdown deadline={deadline} seconds={plan.seconds} index={index} expire={setGame} />}
        </header>
        <div className={'relay-stem' + (q.stem.length > 60 ? ' long' : '')}>{q.stem}</div>
        <div className="relay-options">
          {q.options.map((o,i) => <button key={o.id} disabled={!!answer || paused}
            className={answer ? i === right ? 'correct' : o.id === answer.option ? 'wrong' : 'other' : ''}
            onClick={() => send('pick', o.id)}>
            <kbd>{'ABCD'[i]}</kbd><span>{o.text}</span>
            {answer && (i === right || answer.option === o.id) && <Icon name={i === right ? 'check' : 'close'} size={30} />}
          </button>)}
        </div>
        <div className="relay-feedback" aria-live="polite">
          {answer ? <>
            <p><strong className={answer.status}>{{correct:'答对了',wrong:'答错了',timeout:'时间到',shown:'已揭晓'}[answer.status]} · 正确答案 {'ABCD'[right]}</strong>　{q.explanation}</p>
            <button className="btn primary big" onClick={() => send('next')}>{last ? '查看战报' : '下一题'}<Icon name="next" /></button>
          </> : <>
            <p>点击选项或按 {q.options.length === 2 ? 'A、B 或 1、2' : 'A–D 或数字 1–4'} 作答</p>
            <button className="btn" onClick={() => send('pick')}>揭晓答案</button>
          </>}
        </div>
      </section>
    </section>
    {paused && <Dialog title={confirm ? '结束接力？' : '接力已暂停'} onEscape={() => confirm ? setConfirm(false) : send('resume')}>
      {confirm && <p>本局进度将清空，个人战绩不受影响。</p>}
      <div className="row">{confirm ? <><button className="btn danger" onClick={quit}>结束本局</button>
        <button className="btn" onClick={() => setConfirm(false)}>返回暂停</button></>
        : <><button className="btn primary big" onClick={() => send('resume')}>继续接力</button>
          <button className="btn big" onClick={() => setConfirm(true)}>退出接力</button></>}</div><QuickToggles />
    </Dialog>}
  </main>;
}
