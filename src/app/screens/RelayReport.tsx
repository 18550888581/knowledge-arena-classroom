import { useEffect, useState } from 'react';
import { points, type RelayGame } from '../../core/relay';
import { activeSubjects, subjectMeta } from '../../domain/heroes';
import { audio } from '../../services/audio';
import { Icon } from '../components/Icon';
import { Orrery, Sky } from '../components/Sky';

const label = { correct: '答对', wrong: '答错', shown: '已揭晓', timeout: '超时' };

function ReportItem({ game, index }: { game: RelayGame; index: number }) {
  const q = game.deck[index], answer = game.answers[index];
  const letter = (id: string) => 'ABCD'[q.options.findIndex(o => o.id === id)];
  return <details className="report-item">
    <summary>
      <span>{index + 1}</span><b>{q.stem}</b><em className={answer.status}>{label[answer.status]}</em>
      <Icon name="down" />
    </summary>
    <div>
      {q.options.map(o => <span key={o.id} className={o.id === q.correctOptionId ? 'correct' : answer.option === o.id ? 'wrong' : ''}>
        {letter(o.id)}. {o.text}{o.id === answer.option ? '（本局选择）' : ''}</span>)}
      <p><b>正确答案 {letter(q.correctOptionId)}</b>　{q.explanation}</p>
    </div>
  </details>;
}

// Separate print flow keeps the class list, hidden UI and answer key off the worksheet.
function Worksheet({ game, indices }: { game: RelayGame; indices: number[] }) {
  return <div className="relay-print">
    <h1>知识峡谷 · 接力练习</h1>
    <p>班级 ____________　姓名 ____________　日期 ____________</p>
    {indices.map((i,n) => {
      const q = game.deck[i];
      return <section key={i}><h3>{n+1}. 〔{subjectMeta(q.subjectId).name}〕{q.stem}　（　　）</h3>
        <div>{q.options.map((o,j)=><span key={o.id}>{'ABCD'[j]}. {o.text}</span>)}</div>
      </section>;
    })}
    <h1 className="answer-page">知识峡谷 · 参考答案与解析</h1>
    {indices.map((i,n) => {
      const q = game.deck[i];
      return <section key={i}><strong>{n+1}. {'ABCD'[q.options.findIndex(o => o.id === q.correctOptionId)]}</strong>　{q.explanation}</section>;
    })}
  </div>;
}

export function RelayReport({ game, home, retry, setup }: { game: RelayGame; home: () => void; retry: () => void; setup: () => void }) {
  const { correct, best, target } = points(game);
  const missed = game.deck.length - correct;
  const [onlyMissed, setOnlyMissed] = useState(missed > 0);
  const indices = game.answers.flatMap((a,i) => onlyMissed && a.status === 'correct' ? [] : [i]);
  const achieved = correct >= target;
  useEffect(() => { audio.sfx(achieved ? 'win' : 'draw'); }, [achieved]);
  return <main className="relay relay-report">
    <Sky />
    <header className="relay-bar">
      <button className="icon-btn" aria-label="返回大厅" onClick={home}><Icon name="home" /></button>
      <h1>接力战报</h1><span>仅统计本局共答</span>
    </header>
    <section className="relay-board">
      <aside className="relay-score">
        <div className="star-meter"><Orrery total={game.deck.length} count={correct} />
          <b>{correct}<small> / {game.deck.length}</small></b><span>答对 / 总题数</span>
        </div>
        <h2>{achieved ? '目标达成' : `还差 ${target - correct} 颗星`}</h2>
        <p>目标 {target} 颗星　·　最高连对 {best} 题</p>
        <div className="relay-breakdown">
          {activeSubjects.map(s => {
            const answers = game.answers.filter((_,i) => game.deck[i].subjectId === s.id);
            const score = answers.filter(a => a.status === 'correct').length;
            if (!answers.length) return null;
            return <div key={s.id}>{s.name}<span><i style={{ background:s.color, width:score/answers.length*100+'%' }} /></span>{score} / {answers.length}</div>;
          })}
        </div>
      </aside>
      <section className="report-list">
        <header>
          <button className="btn" aria-pressed={!onlyMissed} onClick={() => setOnlyMissed(false)}>全部 {game.deck.length}</button>
          <button className="btn" aria-pressed={onlyMissed} disabled={!missed} onClick={() => setOnlyMissed(true)}>待再练 {missed}</button>
          <button className="btn" onClick={() => window.print()}><Icon name="book" />打印练习与解析 · {indices.length} 题</button>
        </header>
        <div className="report-scroll" key={String(onlyMissed)}>
          {indices.map(i => <ReportItem game={game} index={i} key={i} />)}
        </div>
        <footer>
          <button className={`btn big ${missed ? '' : 'primary'}`} onClick={setup}>新一轮接力</button>
          {missed > 0 && <button className="btn big primary" onClick={retry}><Icon name="refresh" />重练这 {missed} 题</button>}
        </footer>
      </section>
    </section>
    <Worksheet game={game} indices={indices} />
  </main>;
}
