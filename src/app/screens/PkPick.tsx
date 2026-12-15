import { useState } from 'react';
import type { Student } from '../../domain/types';
import { heroes, randomHero } from '../../domain/heroes';
import { Icon } from '../components/Icon';
import { StudentGrid, randomStudent } from '../components/StudentGrid';
import { useApp } from '../store';

export function PkPick() {
  const { students, pk, setPk, go, arenaState } = useApp();
  const [active, setActive] = useState<'A' | 'B'>(pk.A && !pk.B ? 'B' : 'A');
  const chosen = [pk.A?.id, pk.B?.id].filter(Boolean) as string[];
  const fill = (s: Student) => {
    const side = active;
    const other = side === 'A' ? 'B' : 'A';
    const next = { ...pk, [side]: s };
    setPk(next);
    if (!next[other]) setActive(other);
  };
  const quick = () => {
    const A = pk.A ?? randomStudent(students, chosen);
    const B = pk.B ?? (A && randomStudent(students, [A.id]));
    if (!A || !B) return;
    const defendingRight = B.id === arenaState.championId;
    const champion = defendingRight ? pk.heroB : A.id === arenaState.championId ? pk.heroA : undefined;
    const first = heroes.find(h => h.id === champion) ?? randomHero();
    const same = heroes.filter(h => h.typeId === first.typeId && h.id !== first.id);
    const second = same[Math.floor(Math.random() * same.length)] ?? first;
    const subject = (defendingRight ? pk.subjectB : pk.subjectA) ?? 'all';
    setPk({ A, B, subjectA: subject, subjectB: subject,
      heroA: defendingRight ? second.id : first.id, heroB: defendingRight ? first.id : second.id });
    go({ name: 'pkSetup' });
  };
  const slot = (side: 'A' | 'B') => {
    const s = pk[side];
    const champ = s && arenaState.championId === s.id;
    return (
      <button className={`slot side-${side} ${active === side ? 'active' : ''} ${s ? 'filled' : ''}`} onClick={() => setActive(side)} aria-pressed={active === side}>
        <span>{side === 'A' ? '左方' : '右方'}</span>
        {champ && <Icon name="crown" size={34} className="slot-crown" />}
        <b>{s ? s.name : '选择学生'}</b>
        {s && <i>{s.no}</i>}
        {champ && arenaState.streak > 0 && <em>{arenaState.streak}</em>}
      </button>
    );
  };
  return (
    <main className="screen pick" aria-labelledby="pk-pick-title">
      <h1 id="pk-pick-title" className="page-title">选择参赛学生</h1>
      <div className="slots">
        {slot('A')}
        <div className="vs">
          <Icon name="swords" size={64} />
        </div>
        {slot('B')}
      </div>
      <StudentGrid
        students={students}
        disabledIds={chosen.filter((id) => id !== pk[active]?.id)}
        selectedIds={chosen}
        onPick={fill}
        onRandom={() => {
          const s = randomStudent(students, chosen.filter((id) => id !== pk[active]?.id));
          if (s) fill(s);
        }}
      />
      <footer className="screen-actions">
        <span className="muted">快速配对会补齐空位，双方使用同一学科、同类型英雄。</span>
        <button className="btn big" disabled={students.length < 2} onClick={quick}><Icon name="dice" />快速配对</button>
        <button className="btn primary big" disabled={!pk.A || !pk.B} onClick={() => go({ name: 'pkSetup' })}>
          选学科与英雄 <Icon name="next" size={22} />
        </button>
      </footer>
    </main>
  );
}
