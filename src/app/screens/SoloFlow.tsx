import { useEffect, useMemo, useState } from 'react';
import { api, type WrongEntry } from '../../api';
import { battleConfig, heroById, heroType } from '../../domain/heroes';
import type { Question, SubjectChoice } from '../../domain/types';
import { audio } from '../../services/audio';
import { recentHero } from '../../services/storage';
import { HeroArt } from '../components/HeroArt';
import { Icon } from '../components/Icon';
import { HeroPicker, SubjectPicker } from '../components/Pickers';
import { StudentGrid, randomStudent } from '../components/StudentGrid';
import { Sky, Sigil, gemStyle } from '../components/Sky';
import { useApp } from '../store';

export function SoloMode() {
  const { go, setSolo } = useApp();
  const pick = (mode: 'campaign' | 'timed' | 'review') => {
    audio.sfx('ready');
    setSolo({ mode });
    go({ name: 'soloPick' });
  };
  return (
    <main className="screen mode" aria-labelledby="mode-title">
      <Sky />
      <h1 id="mode-title" className="page-title">单人训练</h1>
      <div className="mode-choices">
      <button className="mcard campaign" style={gemStyle('#9fe7ff','#4781de')} onClick={() => pick('campaign')}>
        <Sigil mark="solo" />
        <b>单人闯关</b><span>在 180 秒内击败训练守卫</span>
      </button>
      <button className="mcard timed" style={gemStyle('#ffda8e','#b97030')} onClick={() => pick('timed')}>
        <Sigil mark="timed" />
        <b>60 秒挑战</b><span>按答对题数计分，挑战个人纪录</span>
      </button>
      <button className="mcard review" style={gemStyle('#8af4cd','#288477')} onClick={() => pick('review')}>
        <Sigil mark="profile" />
        <b>错题试炼</b><span>不限时，每组最多 10 题</span>
      </button>
      </div>
    </main>
  );
}

export function SoloPick() {
  const { students, solo, setSolo, go } = useApp();
  const choose = (s: (typeof students)[number]) => {
    setSolo({ ...solo, student: s, subject: undefined });
    go({ name: 'soloSetup' });
  };
  return (
    <main className="screen pick one" aria-labelledby="solo-pick-title">
      <h1 id="solo-pick-title" className="page-title">选择训练学生</h1>
      <StudentGrid students={students} onPick={choose} onRandom={() => { const s = randomStudent(students, []); if (s) choose(s); }} />
    </main>
  );
}

export function SoloSetup() {
  const { solo, setSolo, go, questions, setReviewPool } = useApp();
  const student = solo.student;
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const [wrong, setWrong] = useState<WrongEntry[] | null>(null);
  useEffect(() => {
    if (solo.mode !== 'review' || !student) return;
    let alive = true;
    api
      .wrong(student.id)
      .then((r) => alive && setWrong(r.wrong.filter((w) => w.pending && w.available)))
      .catch(() => alive && setLoadError(true));
    return () => {
      alive = false;
    };
  }, [solo.mode, student, attempt]);

  const byId = useMemo(() => new Map(questions.map((q) => [q.id, q])), [questions]);
  const playable = useMemo(() => (wrong ?? []).map((w) => byId.get(w.questionId)).filter(Boolean) as Question[], [wrong, byId]);
  const count = (s: SubjectChoice) => (s === 'all' ? playable.length : playable.filter((q) => q.subjectId === s).length);

  if (!student) return null;
  const review = solo.mode === 'review';
  const heroId = solo.heroId;
  const hero = heroId ? heroById(heroId) : null;
  const subject = solo.subject;
  const poolCount = subject ? count(subject) : 0;
  const ready = !!(subject && heroId) && (!review || poolCount > 0);

  const start = () => {
    if (review) {
      const list = playable.filter((q) => subject === 'all' || q.subjectId === subject);
      const order = new Map((wrong ?? []).map((w, i) => [w.questionId, i]));
      list.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
      setReviewPool(list);
    } else setReviewPool(null);
    recentHero.set(student.id, heroId!);
    go({ name: 'soloBattle' });
  };

  return (
    <main className="screen setup solo" aria-labelledby="solo-setup-title">
      <h1 id="solo-setup-title" className="page-title">选择学科与英雄</h1>
      <section className="half side-A wide">
        <header className="setup-player">
          <div className="who">
            <h2>{student.name}</h2>
            {hero && <small>{hero.name} · {heroType(hero).name}</small>}
            {review && wrong !== null && <span>{subject ? `本组 ${Math.min(poolCount, battleConfig.solo.review.maxQuestions)} 题` : `待复习 ${playable.length} 题`}</span>}
          </div>
          <div className="preview">{hero ? <HeroArt hero={hero} /> : <Icon name="swords" size={44} />}</div>
        </header>
        <SubjectPicker value={subject} onChange={(v) => setSolo((c) => ({ ...c, subject: v }))} side="A" />
        <HeroPicker value={heroId} onChange={(v) => setSolo((c) => ({ ...c, heroId: v }))} recentId={recentHero.get(student.id)} side="A" />
      </section>
      <footer className="screen-actions">
        {review && loadError && <button className="btn" onClick={() => { setLoadError(false); setAttempt(attempt+1); }}>
          <Icon name="refresh" />错题读取失败，重新加载
        </button>}
        {review && wrong !== null && playable.length === 0 && <span className="muted">暂无待复习的错题</span>}
        <button className="btn primary big" disabled={!ready} onClick={start}>
          <Icon name="play" size={24} /> 开始训练
        </button>
      </footer>
    </main>
  );
}
