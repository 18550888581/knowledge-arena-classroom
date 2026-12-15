import { heroes, heroType, subjectChoices, typeById } from '../../domain/heroes';
import type { HeroConfig, SubjectChoice } from '../../domain/types';
import { audio } from '../../services/audio';
import { HeroArt } from './HeroArt';
import { Icon } from './Icon';
import { useApp } from '../store';

export function SubjectPicker({ value, onChange, side }: { value?: SubjectChoice; onChange: (s: SubjectChoice) => void; side?: 'A' | 'B' }) {
  const { questions } = useApp();
  const choices = subjectChoices.filter(s => s.id === 'all' || questions.some(q => q.subjectId === s.id));
  return (
    <div style={{ gridTemplateColumns: 'repeat(' + Math.min(4, choices.length) + ', minmax(0, 1fr))' }} className={`subjects ${side ? `side-${side}` : ''}`}>
      {choices.map((s) => (
        <button
          key={s.id}
          className={`subj ${value === s.id ? 'on' : ''}`}
          aria-pressed={value === s.id}
          style={{ ['--c' as string]: s.color }}
          onClick={() => {
            audio.sfx('click');
            onChange(s.id);
          }}
        >
          <span className="subject-accent" aria-hidden="true" />
          <b>{s.name}</b>
        </button>
      ))}
    </div>
  );
}

export function HeroStat({ hero, compact }: { hero: HeroConfig; compact?: boolean }) {
  const t = heroType(hero);
  return (
    <span className={`hstat ${compact ? 'compact' : ''}`} aria-label={`生命值 ${t.maxHp}，伤害 ${t.attackDamage}`}>
      <span title="生命值">
        <Icon name="heart" size={14} />
        {t.maxHp}
      </span>
      <span title="伤害">
        <Icon name="swords" size={14} />
        {t.attackDamage}
      </span>
    </span>
  );
}

export function HeroPicker({
  value,
  onChange,
  recentId,
  side
}: {
  value?: string;
  onChange: (id: string) => void;
  recentId?: string | null;
  side?: 'A' | 'B';
}) {
  const choose = (id: string) => {
    audio.sfx('click');
    onChange(id);
    audio.voice(id, 'select');
  };
  const rand = () => choose(heroes[Math.floor(Math.random() * heroes.length)].id);
  return (
    <div className={`hpicker ${side ? `side-${side}` : ''}`}>
      <header className="hpicker-heading">
        <h3>选择英雄</h3>
        <div className="hquick">
          <button className="btn small" onClick={rand}><Icon name="dice" size={18} />随机</button>
          {recentId && <button className="btn small" onClick={() => choose(recentId)}><Icon name="refresh" size={18} />最近使用</button>}
        </div>
      </header>
      <div className="hgrid">
        {heroes.map((h) => (
          <button key={h.id} className={`hcard ${value === h.id ? 'on' : ''}`} style={{ ['--t' as string]: typeById(h.typeId).color }} aria-label={h.name} aria-pressed={value === h.id} onClick={() => choose(h.id)}>
            <HeroArt hero={h} flip={side === 'B'} />
            <b>{h.name}</b>
            <HeroStat hero={h} compact />
            <i className="tbar" />
          </button>
        ))}
      </div>
    </div>
  );
}
