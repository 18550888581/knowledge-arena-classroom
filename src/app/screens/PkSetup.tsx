import { heroById, heroType } from '../../domain/heroes';
import type { Side, SubjectChoice } from '../../domain/types';
import { recentHero } from '../../services/storage';
import { Icon } from '../components/Icon';
import { HeroArt } from '../components/HeroArt';
import { HeroPicker, SubjectPicker } from '../components/Pickers';
import { useApp } from '../store';

export function PkSetup() {
  const { pk, setPk, go, arenaState } = useApp();
  if (!pk.A || !pk.B) return null;
  const students = { A: pk.A, B: pk.B };
  const sub: Record<Side, SubjectChoice | undefined> = { A: pk.subjectA, B: pk.subjectB };
  const hero: Record<Side, string | undefined> = { A: pk.heroA, B: pk.heroB };
  const ok = sub.A && sub.B && hero.A && hero.B;
  const setSubject = (side: Side, v: SubjectChoice) => setPk((p) => ({ ...p, [side === 'A' ? 'subjectA' : 'subjectB']: v }));
  const setHero = (side: Side, v: string) => setPk((p) => ({ ...p, [side === 'A' ? 'heroA' : 'heroB']: v }));
  return (
    <main className="screen setup" aria-labelledby="pk-setup-title">
      <h1 id="pk-setup-title" className="page-title">选择学科与英雄</h1>
      {(['A', 'B'] as Side[]).map((s) => {
        const heroId = hero[s];
        const h = heroId ? heroById(heroId) : null;
        const subj = sub[s];
        const champ = arenaState.championId === students[s].id;
        return (
          <section key={s} className={`half side-${s}`}>
            <header className="setup-player">
              <div className="who">
                <span>{s === 'A' ? '左方' : '右方'}{champ && <Icon name="crown" size={19} className="slot-crown" />}</span>
                <h2>{students[s].name}</h2>
                {h && <small>{h.name} · {heroType(h).name}</small>}
              </div>
              <div className="preview">{h ? <HeroArt hero={h} flip={s === 'B'} /> : <Icon name="swords" size={44} />}</div>
            </header>
            <SubjectPicker value={subj} onChange={(v) => setSubject(s, v)} side={s} />
            <HeroPicker value={heroId} onChange={(v) => setHero(s, v)} recentId={recentHero.get(students[s].id)} side={s} />
          </section>
        );
      })}
      <footer className="screen-actions">
        <button className="btn primary big" disabled={!ok} onClick={() => go({ name: 'pkBattle' })}>
          <Icon name="swords" size={24} /> 开始对战
        </button>
      </footer>
    </main>
  );
}
