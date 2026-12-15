import { useMemo, useState } from 'react';
import type { Student } from '../../domain/types';
import { audio } from '../../services/audio';
import { Icon } from './Icon';

export function StudentGrid({
  students,
  disabledIds = [],
  selectedIds = [],
  onPick,
  onRandom
}: {
  students: Student[];
  disabledIds?: string[];
  selectedIds?: string[];
  onPick: (s: Student) => void;
  onRandom?: () => void;
}) {
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? students.filter((s) => s.no.toLowerCase().includes(t) || s.name.toLowerCase().includes(t)) : students;
  }, [students, q]);
  return (
    <div className="sgrid">
      <div className="sgrid-bar">
        <label className="search">
          <Icon name="search" size={22} />
          <input value={q} onChange={(e) => setQ(e.target.value)} inputMode="search" enterKeyHint="search" placeholder="搜索姓名或学号" aria-label="搜索姓名或学号" />
          {q && (
            <button className="icon-btn tiny" onClick={() => setQ('')} aria-label="清除">
              <Icon name="close" size={18} />
            </button>
          )}
        </label>
        {onRandom && (
          <button className="btn" onClick={onRandom}>
            <Icon name="dice" size={22} /> 随机抽人
          </button>
        )}
      </div>
      <div className="sgrid-list">
        {list.map((s) => {
          const disabled = disabledIds.includes(s.id);
          return (
            <button
              key={s.id}
              className={`scard ${selectedIds.includes(s.id) ? 'sel' : ''}`}
              disabled={disabled}
              onClick={() => {
                audio.sfx('click');
                onPick(s);
              }}
            >
              <i>{s.no}</i>
              <b>{s.name}</b>
            </button>
          );
        })}
        {!list.length && <div className="empty">没有匹配的学生</div>}
      </div>
    </div>
  );
}

export function randomStudent(students: Student[], exclude: string[]) {
  const pool = students.filter((s) => !exclude.includes(s.id));
  return pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
}
