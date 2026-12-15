import { retryPool, type Attempt } from '../../core/debrief';
import { battleConfig, heroes } from '../../domain/heroes';
import type { Student } from '../../domain/types';
import { useApp } from '../store';
import { Icon } from './Icon';

export function RetryMistakes({ student, heroId, attempts }: {student: Student; heroId: string; attempts: Attempt[]}) {
  const app = useApp();
  const eligible = retryPool(app.questions, attempts);
  if (!eligible.length) return null;
  const pool = eligible.slice(0, battleConfig.solo.review.maxQuestions);
  const start = () => {
    const subject = pool.every(q => q.subjectId === pool[0].subjectId) ? pool[0].subjectId : 'all';
    if (app.screen.name === 'pkResult' || app.screen.name === 'profile') app.setReviewReturn(app.screen);
    if (app.screen.name === 'lobby') app.setReviewReturn({ name: 'profile', studentId: student.id });
    app.setReviewPool(pool);
    app.setSoloResult(null);
    app.setSolo({ mode: 'review', student, subject, heroId: heroes.some(h => h.id === heroId) ? heroId : heroes[0].id });
    app.go({ name: 'soloBattle' });
  };
  return <button className="btn retry-mistakes" onClick={start}>
    <Icon name="target" size={21} />重练错题 · {eligible.length > pool.length ? '前 ' : ''}{pool.length} 题
  </button>;
}
