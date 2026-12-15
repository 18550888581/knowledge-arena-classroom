import { useEffect, useState } from 'react';
import { api } from '../../api';
import { heroById, subjectMeta } from '../../domain/heroes';
import { audio } from '../../services/audio';
import { mmss } from '../components/BattleParts';
import { HeroArt } from '../components/HeroArt';
import { Icon } from '../components/Icon';
import { RecordReview } from '../components/RecordReview';
import { RetryMistakes } from '../components/RetryMistakes';
import { ResultActions } from '../components/ResultActions';
import { useApp } from '../store';

export function SoloResult() {
  const { soloResult: r, go, setSoloResult, reviewReturn } = useApp();
  const [bestMatch, setBestMatch] = useState<string | null>(null);
  const [review, setReview] = useState(false);
  useEffect(() => audio.bgm('lobby'), []);
  useEffect(() => {
    const mode = r?.result?.mode;
    if (!r || (mode !== 'timed' && mode !== 'campaign')) return;
    let alive = true;
    api.stats(r.setup.student.id).then((stats) => {
      if (alive) setBestMatch(stats.solo.best[mode][r.setup.subject]?.matchId ?? null);
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [r]);
  if (!r?.result) return null;

  const res = r.result;
  const hero = heroById(r.setup.heroId);
  const subject = subjectMeta(r.setup.subject).name;
  const submissions = res.correct + res.wrong;
  const accuracy = submissions ? `${Math.round(res.correct / submissions * 100)}%` : '—';
  const cleared = res.mode === 'campaign' && res.cleared;
  const title = res.mode === 'campaign' ? cleared ? '闯关成功' : '未通关' : res.mode === 'timed' ? '限时挑战结束' : '错题试炼结束';
  const retry = () => {
    setSoloResult(null);
    go({ name: res.mode === 'review' ? 'soloSetup' : 'soloBattle' });
  };

  return (
    <main className="screen result solo-result" aria-label="单人训练结算">
      <header className="result-banner">
        <div className="result-title">
          <span className="result-outcome"><Icon name={res.mode === 'campaign' ? 'flag' : res.mode === 'timed' ? 'timer' : 'target'} />{r.setup.student.name}</span>
          <h1>{title}</h1>
          <div className="result-meta"><span>{hero.name} · {subject}</span><span><Icon name="timer" size={19} />{mmss(res.durationMs)}</span>
            {bestMatch === r.matchId && <span>个人纪录</span>}
          </div>
        </div>
        <div className="result-portraits"><HeroArt hero={hero} /></div>
      </header>
      <section className="solo-summary" aria-label="作答统计">
        <dl className="result-metrics">
          <div><dt>答对</dt><dd>{res.correct}</dd></div>
          <div><dt>答错</dt><dd>{res.wrong}</dd></div>
          <div><dt>未作答</dt><dd>{res.unanswered}</dd></div>
          <div><dt>最高连击</dt><dd>{res.maxStreak}</dd></div>
          <div><dt>正确率</dt><dd>{accuracy}</dd></div>
        </dl>
      </section>
      <ResultActions primary={reviewReturn ? {
          label: reviewReturn.name === 'pkResult' ? '返回对战结算' : '返回个人战绩', icon: 'back',
          run: () => { setSoloResult(null); go(reviewReturn); }
        } : { label: cleared ? '下一关' : res.mode === 'review' ? '继续选题' : '再来一次', icon: 'refresh', run: retry }}
        onReview={() => setReview(true)}>
        <RetryMistakes student={r.setup.student} heroId={r.setup.heroId} attempts={r.rounds} />
      </ResultActions>
      {review && <RecordReview matchId={r.matchId} students={[r.setup.student]} onClose={() => setReview(false)} />}
    </main>
  );
}
