import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import './styles.css';
import './combat-effects.css';
import './sky.css';
import './relay.css';
import './debrief.css';

createRoot(document.getElementById('root')!).render(<App />);
