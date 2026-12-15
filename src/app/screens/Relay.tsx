import { useEffect, useMemo, useState } from 'react';
import { api } from '../../api';
import { createGame, focusBank, makeDeck, requeue, type Plan, type RelayGame } from '../../core/relay';
import type { Question, QuestionSnapshot } from '../../domain/types';
import { audio } from '../../services/audio';
import { Icon } from '../components/Icon';
import { QuickToggles } from '../components/Overlays';
import { SubjectPicker } from '../components/Pickers';
import { gemStyle, Orrery, Sigil, Sky } from '../components/Sky';
import { useApp } from '../store';
import { RelayPlay } from './RelayPlay';
import { RelayReport } from './RelayReport';

const initialPlan: Plan = { subject: 'all', count: 6, seconds: 0, roll: false, focus: false };

function RelaySetup({ plan, setPlan, start, home }: {
  plan: Plan; setPlan: (p: Plan) => void; start: (deck: QuestionSnapshot[]) => void; home: () => void;
}) {
  const { questions, students } = useApp();
  const [focus, setFocus] = useState<Question[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    api.focus(controller.signal).then(entries => {
      if (live) setFocus(focusBank(questions, entries));
    }).catch(() => { if (live) setFailed(true); }).finally(() => window.clearTimeout(timer));
    return () => { live = false; window.clearTimeout(timer); controller.abort(); };
  }, [attempt, questions]);

  const bank = plan.focus ? focus ?? [] : questions;
  const available = bank.filter(q => plan.subject === 'all' || q.subjectId === plan.subject).length;
  const count = Math.min(plan.count, available);
  const goal = Math.ceil(count * 2 / 3);
  const choice = (k: 'count' | 'seconds' | 'roll' | 'focus', value: number | boolean, label: string, disabled = false) => (
    <button className="btn" key={label} aria-pressed={plan[k] === value} disabled={disabled}
      onClick={() => { audio.sfx('click'); setPlan({ ...plan, [k]: value }); }}>{label}</button>
  );
  return <main className="relay relay-setup">
    <Sky />
    <header className="relay-bar">
      <button className="icon-btn" onClick={home} aria-label="返回大厅"><Icon name="back" /></button>
      <h1>全班接力</h1><QuickToggles />
    </header>
    <section className="launch-panel">
      <div className="launch-crest" style={gemStyle('#e2c8ff', '#9857df')}>
        <div><Orrery total={count} count={goal} /><Sigil mark="relay" /></div>
        <h2>{count ? `${count} 题 · 点亮 ${goal} 颗星` : '暂无可用题目'}</h2>
        <p>每答对一题点亮一颗星<br/>全班共同完成目标</p>
      </div>
      <div className="launch-choices">
        <h3>挑战学科</h3>
        <SubjectPicker value={plan.subject} onChange={subject => setPlan({ ...plan, subject })} />
        <div className="launch-pair"><h3>出题范围</h3>
          {choice('focus', false, '随机抽题')}{choice('focus', true, '班级易错', !focus?.length && !plan.focus)}
        </div>
        <p role="status">{failed ? <>易错题读取失败 <button className="text-action" onClick={() => { setFailed(false); setAttempt(attempt+1); }}>重新读取</button></>
          : !focus ? '正在读取班级易错题…' : plan.focus && !count ? '该科暂无易错题，请切换学科或选择随机抽题。'
          : `全班共 ${focus.length} 道易错题。每题至少两人最近一次答错，已订正的不计。`}</p>
        <div className="launch-pair"><h3>每局题数</h3>{[6, 9, 12].map(n => choice('count', n, n + ' 题'))}</div>
        <div className="launch-pair"><h3>单题用时</h3>{[0, 15, 30].map(n => choice('seconds', n, n ? n + ' 秒' : '不限时'))}</div>
        <div className="launch-pair"><h3>参与方式</h3>
          {choice('roll', false, '全班讨论')}{choice('roll', true, '随机轮答', !students.length)}
        </div>
        <p>{plan.roll ? '抽完一轮再重复，缺席可换人。' : '全班讨论，由一人提交答案。'}本局不计入个人战绩。</p>
        <button className="btn primary big" disabled={!count} onClick={() => start(makeDeck(bank, plan))}>
          <Icon name="play" />开始接力{count > 0 && count < plan.count ? ` · 实际 ${count} 题` : ''}
        </button>
      </div>
    </section>
  </main>;
}

export function Relay() {
  const { go, students } = useApp();
  const [plan, setPlan] = useState(initialPlan);
  const [game, setGame] = useState<RelayGame | null>(null);
  const players = useMemo(() => new Map(students.map(s => [s.id, s])), [students]);
  const home = () => go({ name: 'lobby' });
  const start = (deck: QuestionSnapshot[]) => {
    if (!deck.length) return;
    audio.sfx('ready');
    setGame(createGame(deck, plan, [...players.keys()], performance.now()));
  };
  const playing = !!game && !game.done;
  useEffect(() => {
    audio.bgm(playing ? 'battle' : 'lobby');
    return () => audio.stopAll();
  }, [playing]);
  if (!game) return <RelaySetup plan={plan} setPlan={setPlan} start={start} home={home} />;
  if (game.done) return <RelayReport game={game} home={home} retry={() => start(requeue(game))} setup={() => setGame(null)} />;
  return <RelayPlay game={game} setGame={setGame} players={players} quit={() => setGame(null)} />;
}
