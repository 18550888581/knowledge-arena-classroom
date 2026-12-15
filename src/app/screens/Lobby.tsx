import { useEffect, useState } from 'react';
import { api } from '../../api';
import { audio } from '../../services/audio';
import { RecordReview } from '../components/RecordReview';
import { activeSubjects, battleConfig } from '../../domain/heroes';
import { Icon } from '../components/Icon';
import { Dialog } from '../components/Overlays';
import { gemStyle, Orrery, Sigil, Sky } from '../components/Sky';
import { useApp } from '../store';

function Rules({ close }: { close: () => void }) {
  const { settings } = useApp();
  const keys = settings.keymap ?? battleConfig.keymap;
  const cfg = battleConfig.pk;
  return <Dialog title="玩法说明" onClose={close} className="rules">
    <h3>双人 PK</h3>
    <div className="rule-keys">{(['A','B'] as const).map(side => <span key={side}>
      {side === 'A' ? '左方' : '右方'}{keys[side].map(k => <kbd key={k}>{k.toUpperCase()}</kbd>)}
    </span>)}</div>
    <p>也可以直接点选答案。判断题用前两个键。选同一科时，两人看到相同的题目和选项。</p>
    <p>每题 {cfg.questionTimeMs / 1000} 秒，先答对的一方发动攻击。对手最多还有 {cfg.followupMs / 1000} 秒补答，答对同样可以充能。连对 {cfg.chargeNeeded} 题后，下次抢先答对造成 {cfg.ultimateMultiplier} 倍伤害。答错或超时会清空充能。</p>
    <p>生命值归零即落败。{cfg.matchTimeMs / 1000} 秒结束时，剩余生命值占比更高的一方获胜。按 Esc 可暂停。</p>
    <h3>全班接力</h3>
    <p>全班讨论或随机轮答，答对三分之二就达标。用 A–D 或数字 1–4 作答，讲评后按空格继续。班级共答只在本局统计。</p>
    <h3>单人训练与复盘</h3>
    <p>通过闯关、限时挑战和错题试炼练习。结算后打开逐题复盘，可直接重练本局错题。</p>
  </Dialog>;
}

function DemoReplay() {
  const { students, questions } = useApp();
  const [match, setMatch] = useState('');
  const [failed, setFailed] = useState(false);
  const pair = students.slice(-2);
  const open = async () => {
    if (!('exampleReplay' in api && typeof api.exampleReplay === 'function')) return;
    try {
      setMatch(await api.exampleReplay(pair, questions));
      setFailed(false);
    } catch { setFailed(true); }
  };
  return <>
    <button className="btn rule-button example-replay" onClick={open}><Icon name="chart" size={21} />
      {failed ? '重试示例回放' : '反超示例回放'}
    </button>
    {match && <RecordReview matchId={match} students={pair} replay onClose={() => setMatch('')} />}
  </>;
}

export function Lobby() {
  const { go, resetPk, setSolo, setSoloResult, load, loadError, reload, questions, students } = useApp();
  const [rules, setRules] = useState(false);
  useEffect(() => { audio.bgm('lobby'); }, []);
  const ready = load === 'ready';
  const entries = [
    { mark: 'solo', label: '单人训练', hint: '闯关 · 限时 · 错题', color: '#92dcff', deep: '#3f82df', enabled: students.length && questions.length,
      open: () => { setSolo({ mode: 'campaign' }); setSoloResult(null); go({ name: 'soloMode' }); } },
    { mark: 'pk', label: '双人 PK', hint: '同屏抢答 · 胜者守擂', color: '#ffdc88', deep: '#ce772e', enabled: students.length >= 2 && questions.length,
      open: () => { resetPk(); go({ name: 'pkPick' }); } },
    { mark: 'relay', label: '全班接力', hint: '轮流作答 · 合力点星', color: '#d7b8ff', deep: '#8964de', enabled: questions.length,
      open: () => go({ name: 'relay' }) },
    { mark: 'profile', label: '个人战绩', hint: '对局记录 · 逐题复盘', color: '#86ebd5', deep: '#2c978c', enabled: students.length,
      open: () => go({ name: 'profilePick' }) }
  ] as const;
  return (
    <main className="lobby" aria-labelledby="lobby-title">
      <Sky />
      <div className="class-mark"><Icon name="crown" size={23} />{import.meta.env.MODE === 'demo' ? '离线试玩 · 虚拟名单 · 刷新清空战绩' : import.meta.env.VITE_CLASS_NAME || '我的班级'}</div>
      {import.meta.env.MODE === 'demo' && ready && <DemoReplay />}
      <button className="btn rule-button" onClick={() => setRules(true)}><Icon name="book" size={21} />玩法说明</button>
      <div className="lobby-title">
        <Orrery />
        <div className="zenith" aria-hidden="true" />
        <h1 id="lobby-title">知识峡谷</h1>
        <p>课间竞技场</p>
      </div>
      <div className="lobby-cards">
        {entries.map(e => (
          <button key={e.mark} className={`gate gate-${e.mark}`} style={gemStyle(e.color, e.deep)} disabled={!ready || !e.enabled}
            onClick={() => { audio.sfx('ready'); e.open(); }}>
            <Sigil mark={e.mark} />
            <b>{e.label}</b><span>{e.hint}</span>
            <i aria-hidden="true" />
          </button>
        ))}
      </div>
      <footer className="lobby-status" role="status">
        {load === 'loading' ? '正在载入题库…' : load === 'error' ? <>
          <span>{loadError}</span><button className="btn" onClick={reload}><Icon name="refresh" />重新连接</button>
        </> : !questions.length ? '题库为空，请先初始化题库' : <>
          {activeSubjects.filter(s => questions.some(q => q.subjectId === s.id)).map(s => <span key={s.id}><i style={{ background: s.color }} />{s.name}<b>{questions.filter(q => q.subjectId === s.id).length}</b></span>)}
          <span className="roster"><Icon name="users" size={22}/>{students.length ? `班级名单  ${students.length} 人` : '暂无名单，可使用全班接力'}</span>
        </>}
      </footer>
      {rules && <Rules close={() => setRules(false)} />}
    </main>
  );
}
