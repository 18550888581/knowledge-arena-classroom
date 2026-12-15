import { useEffect, useState } from 'react';
import type { RoundSummary } from '../../core/battleEngine';
import { heroById, subjectMeta } from '../../domain/heroes';
import type { Side } from '../../domain/types';
import { audio } from '../../services/audio';
import { HpBar, mmss } from '../components/BattleParts';
import { HeroArt } from '../components/HeroArt';
import { Icon } from '../components/Icon';
import { RecordReview } from '../components/RecordReview';
import { RetryMistakes } from '../components/RetryMistakes';
import { ResultActions } from '../components/ResultActions';
import { useApp } from '../store';

const SIDES: Side[] = ['A', 'B'];

function tally(rounds: RoundSummary[], side: Side) {
  let correct = 0;
  let wrong = 0;
  let unanswered = 0;
  for (const round of rounds) {
    const answer = round.answers[side];
    if (answer.status === 'correct') correct++;
    else if (answer.status === 'wrong') wrong++;
    else if (answer.status === 'unanswered' && (answer.reason === 'timeout' || answer.reason === 'followup_expired')) unanswered++;
  }
  return { correct, wrong, unanswered };
}

export function PkResult() {
  const { pkResult: r, go, setPk, resetPk, setPkResult } = useApp();
  const [review, setReview] = useState<'list' | 'replay' | null>(null);
  useEffect(() => audio.bgm('lobby'), []);
  if (!r?.result) return null;

  const result = r.result;
  const players = { A: r.setup.A, B: r.setup.B };
  const heroes = { A: heroById(r.setup.heroA), B: heroById(r.setup.heroB) };
  const subjects = { A: r.setup.subjectA, B: r.setup.subjectB };
  const { winner } = result;
  const championSide = SIDES.find((side) => players[side].id === r.arena.championId);

  const rematch = () => { setPkResult(null); go({ name: 'pkBattle' }); };
  const defend = () => {
    if (!championSide) return;
    const side = championSide;
    setPk({
      [side]: players[side],
      [side === 'A' ? 'subjectA' : 'subjectB']: subjects[side],
      [side === 'A' ? 'heroA' : 'heroB']: heroes[side].id
    });
    setPkResult(null);
    go({ name: 'pkPick' });
  };
  const pickAgain = () => {
    resetPk();
    go({ name: 'pkPick' });
  };
  const again = { label: '再战一局', icon: 'refresh', run: rematch };

  return (
    <main className="screen result" aria-label="双人对战结算">
      <header className={`result-banner ${winner === 'draw' ? 'draw' : 'victory'}`}>
        <div className="result-title">
          <span className="result-outcome"><Icon name={winner === 'draw' ? 'swords' : 'crown'} size={24} />{winner === 'draw' ? '双人对战' : '胜利'}</span>
          <h1>{winner === 'draw' ? '平局' : players[winner].name}</h1>
          <div className="result-meta"><span>{r.classification === 'same' ? '同科对决' : '跨科对决'}</span>
            <span><Icon name="timer" size={19} />{mmss(result.durationMs)}</span>
            {championSide && r.arena.streak > 1 && <span>{r.arena.streak} 连胜</span>}
          </div>
        </div>
        <div className="result-portraits">
          {(winner === 'draw' ? SIDES : [winner]).map((side) => <HeroArt key={side} hero={heroes[side]} flip={side === 'B'} />)}
        </div>
      </header>

      <div className="result-cards">
        {SIDES.map((side) => {
          const { correct, wrong, unanswered } = tally(r.rounds, side);
          return (
            <section key={side} className={`rcard side-${side} ${winner === side ? 'win' : ''}`}>
              <header>
                <div><h2>{players[side].name}</h2><p>{heroes[side].name} · {subjectMeta(subjects[side]).name}</p></div>
                <RetryMistakes student={players[side]} heroId={heroes[side].id} attempts={r.rounds.map(round => round.answers[side])} />
                <span className="rcard-outcome">{winner === 'draw' ? '平局' : winner === side ? '胜' : '负'}</span>
              </header>
              <HpBar side={side} hp={result.hp[side]} maxHp={result.maxHp[side]} />
              <dl className="result-metrics">
                <div><dt>答对</dt><dd>{correct}</dd></div>
                <div><dt>答错</dt><dd>{wrong}</dd></div>
                <div><dt>未作答</dt><dd>{unanswered}</dd></div>
                <div><dt>最高连击</dt><dd>{result.maxStreak[side]}</dd></div>
              </dl>
            </section>
          );
        })}
      </div>

      <ResultActions primary={championSide ? { label: '继续守擂', icon: 'crown', run: defend } : again} onReview={() => setReview('list')} more={[
        ...(championSide ? [again] : []),
        { label: '重新选人', icon: 'users', run: pickAgain }
      ]}>
        {!!r.rounds.length && <button className="btn big" onClick={() => setReview('replay')}><Icon name="chart" />战局回放</button>}
      </ResultActions>
      {review && <RecordReview matchId={r.matchId} students={[players.A, players.B]} replay={review === 'replay'} onClose={() => setReview(null)} />}
    </main>
  );
}
