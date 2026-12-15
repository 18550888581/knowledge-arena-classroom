import { useEffect, useState } from 'react';
import { api, type Agg, type RecordRow, type Stats, type WrongEntry } from '../../api';
import { heroById, heroType, subjectChoices, subjectMeta } from '../../domain/heroes';
import { HeroArt } from '../components/HeroArt';
import { Icon } from '../components/Icon';
import { mmss } from '../components/BattleParts';
import { StudentGrid } from '../components/StudentGrid';
import { RecordReview } from '../components/RecordReview';
import { useApp } from '../store';

export function ProfilePick() {
  const { students, go } = useApp();
  return (
    <main className="screen pick one" aria-labelledby="profile-pick-title">
      <h1 id="profile-pick-title" className="page-title">查询个人战绩</h1>
      <StudentGrid students={students} onPick={(s) => go({ name: 'profile', studentId: s.id })} />
    </main>
  );
}

const pct = (n: number | null) => (n === null ? null : Math.round(n * 100));

function Meter({ value, color, label }: { value: number | null; color: string; label: string }) {
  return (
    <div className="meter">
      <span className="m-label" style={{ color }}>
        {label}
      </span>
      <div className="m-bar">{value !== null && <i style={{ width: `${value}%`, background: color }} />}</div>
      <b>{value === null ? '—' : `${value}%`}</b>
    </div>
  );
}

const MODE_ICON: Record<string, string> = { pk: 'swords', solo_campaign: 'flag', solo_timed: 'timer', solo_review: 'target' };
const MODE_LABEL: Record<string, string> = { pk: '双人 PK', solo_campaign: '闯关', solo_timed: '限时', solo_review: '试炼' };
const TAB_LABELS = { pk: 'PK', campaign: '闯关', timed: '限时', review: '试炼' };
const fmtDate = (t: number) => {
  const d = new Date(t);
  return `${d.getMonth() + 1}/${d.getDate()}`;
};

type Tab = 'pk' | 'campaign' | 'timed' | 'review';

export function Profile({ studentId }: { studentId: string }) {
  const { go, setSolo, students, questions } = useApp();
  const [stats, setStats] = useState<Stats | null>(null);
  const [records, setRecords] = useState<RecordRow[]>([]);
  const [wrong, setWrong] = useState<{ wrong: WrongEntry[]; pending: number } | null>(null);
  const [tab, setTab] = useState<Tab>('pk');
  const [err, setErr] = useState('');
  const [reviewMatch, setReviewMatch] = useState<string | null>(null);
  const student = students.find((s) => s.id === studentId);

  useEffect(() => {
    let alive = true;
    Promise.all([api.stats(studentId), api.records(studentId), api.wrong(studentId)])
      .then(([s, r, w]) => {
        if (!alive) return;
        setStats(s);
        setRecords(r);
        setWrong(w);
      })
      .catch((e) => alive && setErr(e instanceof Error ? e.message : '加载失败'));
    return () => {
      alive = false;
    };
  }, [studentId]);

  if (err) return <div className="center-note">{err}</div>;
  if (!stats || !student) return <div className="center-note">…</div>;
  const g = stats.answers[tab];
  const subjects = subjectChoices.filter(s => s.id === 'all' || questions.some(q => q.subjectId === s.id));
  const subjectOnly = subjects.filter((s) => s.id !== 'all');
  const winPct = pct(stats.pk.total.winRate);

  return (
    <main className="screen profile" aria-labelledby="profile-title">
      <header className="p-head">
        <div>
          <span>个人战绩</span>
          <h1 id="profile-title">{student.name} <small>{student.no}</small></h1>
        </div>
        <button
          className="btn primary big"
          disabled={!wrong || wrong.pending === 0}
          onClick={() => {
            setSolo({ mode: 'review', student });
            go({ name: 'soloSetup' });
          }}
        >
          <Icon name="target" /> 错题试炼 <span>{wrong?.pending ?? 0}</span>
        </button>
      </header>

      {!stats.hasData ? (
        <div className="p-empty">
          <Icon name="chart" size={96} />
          <b>暂无记录</b>
        </div>
      ) : (
        <div className="p-grid">
          <section className="pcard pk">
            <h3>
              <Icon name="swords" size={24} /> 对战胜率
            </h3>
            {stats.pk.total.games === 0 ? (
              <div className="empty">暂无记录</div>
            ) : (
              <>
                <div className="ring" style={{ ['--p' as string]: winPct ?? 0 }}>
                  <b>{winPct === null ? '—' : `${winPct}%`}</b>
                </div>
                <div className="wld">
                  <span className="w">{stats.pk.total.win} 胜</span>
                  <span className="d">{stats.pk.total.draw} 平</span>
                  <span className="l">{stats.pk.total.loss} 负</span>
                </div>
                <div className="meters">
                  {subjects.map((s) => (
                    <Meter key={s.id} label={s.short} color={s.color} value={pct(stats.pk.same[s.id]?.winRate ?? null)} />
                  ))}
                  <Meter label="跨" color="#ff8a65" value={pct(stats.pk.cross.winRate)} />
                </div>
                {stats.pk.maxStreak !== null && (
                  <div className="p-kv">
                    <Icon name="bolt" size={22} />
                    <b>{stats.pk.maxStreak}</b><span>全模式最高连击</span>
                  </div>
                )}
              </>
            )}
          </section>

          <section className="pcard acc">
            <h3>答题表现</h3>
            <div className="tabs">
              {(['pk', 'campaign', 'timed', 'review'] as Tab[]).map((t) => (
                <button key={t} className={tab === t ? 'on' : ''} aria-pressed={tab === t} onClick={() => setTab(t)}>
                  {TAB_LABELS[t]}
                </button>
              ))}
            </div>
            {g.total.submitted + g.total.unanswered === 0 ? (
              <div className="empty">暂无记录</div>
            ) : (
              <>
                <div className="acc-total">
                  <b>{pct(g.total.accuracy) ?? '—'}</b>
                  <span>%</span>
                </div>
                <AccLine agg={g.total} />
                <div className="meters">
                  {subjectOnly.map((s) => (
                    <Meter key={s.id} label={s.short} color={s.color} value={pct(g.bySubject[s.id]?.accuracy ?? null)} />
                  ))}
                </div>
              </>
            )}
          </section>

          <section className="pcard rec">
            <h3>
              <Icon name="crown" size={24} /> 训练纪录
            </h3>
            <div className="rec-rows">
              {subjects.map((s) => {
                const t = stats.solo.best.timed[s.id];
                const c = stats.solo.best.campaign[s.id];
                return (
                  <div key={s.id} className="rec-row">
                    <span className="chip sub" style={{ background: s.color }}>
                      {s.short}
                    </span>
                    <div>
                      <Icon name="timer" size={20} />
                      <b>{t ? t.correct : '—'}</b>
                    </div>
                    <div>
                      <Icon name="flag" size={20} />
                      <b>{c ? mmss(c.durationMs) : '—'}</b>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="fav">
              {stats.heroes.slice(0, 3).map((h) => {
                const hero = heroById(h.heroId);
                return (
                  <div key={h.heroId} className="fav-hero" style={{ ['--t' as string]: heroType(hero).color }}>
                    <HeroArt hero={hero} />
                    <span>{h.count}</span>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="pcard wrongs">
            <h3>
              <Icon name="target" size={24} /> 待复习错题 <b>{wrong?.pending ?? 0}</b>
            </h3>
            <ul>
              {(wrong?.wrong ?? []).slice(0, 12).map((w) => (
                <li key={w.questionId} className={w.pending && w.available ? 'pending' : 'fixed'}>
                  <span className="chip sub" style={{ background: subjectMeta(w.subjectId).color }}>
                    {subjectMeta(w.subjectId).short}
                  </span>
                  <span className="stem">{w.stem}</span>
                  <em>×{w.wrongCount}</em>
                  {!w.available ? <small>已下架</small> : !w.pending && <Icon name="check" size={20} />}
                </li>
              ))}
              {!wrong?.wrong.length && <li className="empty">—</li>}
            </ul>
          </section>

          <section className="pcard history">
            <h3><Icon name="book" size={24} /> 对局记录</h3>
            <ul>
              {records.map((r) => (
                <li key={r.matchId} className={`${r.result ?? ''} ${r.status !== 'finished' ? 'unfinished' : ''}`}>
                  <button className="history-row" onClick={() => setReviewMatch(r.matchId)}>
                    <Icon name={MODE_ICON[r.mode]} size={20} />
                    <div className="history-label"><b>{import.meta.env.MODE === 'demo' && r.matchId === 'demo-comeback' && '示例 · '}{r.opponent?.name ?? MODE_LABEL[r.mode]}</b>
                      <span>{fmtDate(r.startedAt)} · {subjectMeta(r.subject).name} · {heroById(r.heroId)?.name ?? r.heroId}</span></div>
                    <span className="history-time">{r.durationMs === null ? '—' : mmss(r.durationMs)}</span>
                    <strong className={`res ${r.result ?? ''}`}>
                      {r.status !== 'finished' ? '未完成' : r.result === 'win' ? '胜' : r.result === 'loss' ? '负' : r.result === 'draw' ? '平' : r.mode === 'solo_timed' ? `${r.solo?.correct ?? r.correct} 题` : r.mode === 'solo_campaign' ? (r.solo?.cleared ? '通关' : '未通关') : `${r.correct}/${r.correct + r.wrong}`}
                    </strong>
                    <Icon name="next" size={17} />
                  </button>
                </li>
              ))}
              {!records.length && <li className="empty">—</li>}
            </ul>
          </section>
        </div>
      )}
      {reviewMatch && <RecordReview matchId={reviewMatch} students={[student]} onClose={() => setReviewMatch(null)} />}
    </main>
  );
}

function AccLine({ agg }: { agg: Agg }) {
  return (
    <div className="rstats">
      <div className="ok">
        <Icon name="check" size={22} />
        <b>{agg.correct}</b>
      </div>
      <div className="bad">
        <Icon name="close" size={22} />
        <b>{agg.wrong}</b>
      </div>
      <div className="miss">
        <Icon name="timer" size={22} />
        <b>{agg.unanswered}</b>
      </div>
    </div>
  );
}
