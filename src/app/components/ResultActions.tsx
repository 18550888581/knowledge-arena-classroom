import type { ReactNode } from 'react';
import { Icon } from './Icon';

interface Action {
  label: string;
  run: () => void;
  icon: string;
}

export function ResultActions({ primary, onReview, more, children }: { primary: Action; onReview: () => void; more?: Action[]; children?: ReactNode }) {
  return (
    <footer className="result-actions">
      {children}
      <button className="btn primary big" onClick={primary.run}><Icon name={primary.icon} />{primary.label}</button>
      <button className="btn big" onClick={onReview}><Icon name="book" />逐题复盘</button>
      {more?.length ? <details className="result-menu" onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.currentTarget.open = false;
          event.currentTarget.querySelector('summary')?.focus();
        }
      }}>
        <summary className="btn big">更多操作 <Icon name="down" size={18} /></summary>
        <div className="result-menu-items">
          {more.map((action) => <button key={action.label} className="btn" onClick={(event) => {
            const details = event.currentTarget.closest('details');
            if (details) details.open = false;
            action.run();
          }}><Icon name={action.icon} size={20} />{action.label}</button>)}
        </div>
      </details> : null}
    </footer>
  );
}
