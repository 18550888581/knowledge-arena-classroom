import { useState } from 'react';
import { Icon } from './components/Icon';
import { QuickToggles, SettingsPanel } from './components/Overlays';
import { Lobby } from './screens/Lobby';
import { Relay } from './screens/Relay';
import { PkBattle } from './screens/PkBattle';
import { PkPick } from './screens/PkPick';
import { PkResult } from './screens/PkResult';
import { PkSetup } from './screens/PkSetup';
import { Profile, ProfilePick } from './screens/Profile';
import { SoloBattle } from './screens/SoloBattle';
import { SoloMode, SoloPick, SoloSetup } from './screens/SoloFlow';
import { SoloResult } from './screens/SoloResult';
import { AppProvider, useApp, type Screen } from './store';

const BACK: Partial<Record<Screen['name'], Screen>> = {
  pkPick: { name: 'lobby' },
  pkSetup: { name: 'pkPick' },
  soloMode: { name: 'lobby' },
  soloPick: { name: 'soloMode' },
  soloSetup: { name: 'soloPick' },
  profilePick: { name: 'lobby' },
  profile: { name: 'profilePick' }
};
const IN_BATTLE = new Set<Screen['name']>(['pkBattle', 'soloBattle', 'relay']);

function Router() {
  const { screen } = useApp();
  switch (screen.name) {
    case 'lobby':
      return <Lobby />;
    case 'relay':
      return <Relay />;
    case 'pkPick':
      return <PkPick />;
    case 'pkSetup':
      return <PkSetup />;
    case 'pkBattle':
      return <PkBattle />;
    case 'pkResult':
      return <PkResult />;
    case 'soloMode':
      return <SoloMode />;
    case 'soloPick':
      return <SoloPick />;
    case 'soloSetup':
      return <SoloSetup />;
    case 'soloBattle':
      return <SoloBattle />;
    case 'soloResult':
      return <SoloResult />;
    case 'profilePick':
      return <ProfilePick />;
    case 'profile':
      return <Profile studentId={screen.studentId} />;
  }
}

function Chrome() {
  const { screen, go, resetPk, setPkResult, setSoloResult, reviewReturn } = useApp();
  const [settings, setSettings] = useState(false);
  const back = BACK[screen.name];
  const hide = IN_BATTLE.has(screen.name);
  const resultSettings = screen.name === 'pkResult'
    ? { name: 'pkSetup', label: '调整学科或英雄' } as const
    : screen.name === 'soloResult' ? { name: 'soloSetup', label: '修改训练设置' } as const : null;
  const settingsLabel = resultSettings?.label ?? '设置';

  const leaveResult = (destination: 'lobby' | 'pkSetup' | 'soloSetup') => {
    if (screen.name === 'pkResult') {
      if (destination === 'lobby') resetPk();
      else setPkResult(null);
    } else {
      if (reviewReturn?.name === 'pkResult') resetPk();
      setSoloResult(null);
    }
    go({ name: destination });
  };

  return (
    <>
      {!hide && (
        <div className={`chrome ${resultSettings ? 'result-chrome' : ''}`}>
          {resultSettings ? (
            <button className="icon-btn" onClick={() => leaveResult('lobby')} aria-label="返回大厅" title="返回大厅">
              <Icon name="home" />
            </button>
          ) : back ? (
            <button className="icon-btn" onClick={() => go(back)} aria-label="返回">
              <Icon name="back" />
            </button>
          ) : (
            <span />
          )}
          <div className="chrome-right">
            <button className="icon-btn" onClick={() => resultSettings ? leaveResult(resultSettings.name) : setSettings(true)}
              aria-label={settingsLabel} title={settingsLabel}>
              <Icon name="gear" />
            </button>
            <QuickToggles />
          </div>
        </div>
      )}
      {settings && <SettingsPanel onClose={() => setSettings(false)} />}
    </>
  );
}

export function App() {
  return (
    <AppProvider>
      <div className="viewport">
        <div className="stage">
          <Router />
          <Chrome />
        </div>
      </div>
    </AppProvider>
  );
}
