import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { DEFAULT_KEYMAP } from '../../core/inputController';
import { audio } from '../../services/audio';
import { useApp } from '../store';
import { Icon } from './Icon';

export function QuickToggles() {
  const { settings, updateSettings, fullscreen, toggleFullscreen } = useApp();
  return (
    <div className="quick-toggles">
      <button className="icon-btn" onClick={() => updateSettings({ muted: !settings.muted })} aria-label={settings.muted ? '取消静音' : '静音'}>
        <Icon name={settings.muted ? 'mute' : 'sound'} />
      </button>
      <button className="icon-btn" onClick={toggleFullscreen} aria-label={fullscreen ? '退出全屏' : '全屏'}>
        <Icon name={fullscreen ? 'exitfs' : 'fullscreen'} />
      </button>
    </div>
  );
}

export function Dialog({ title, className = '', onClose, onEscape = onClose, children }: {
  title: string;
  className?: string;
  onClose?: () => void;
  onEscape?: () => void;
  children: ReactNode;
}) {
  const headingId = useId();
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    ref.current?.focus();
    return () => { if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, []);
  return (
    <div className="overlay" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose?.(); }}>
      <section className={`overlay-card ${className}`} role="dialog" aria-modal="true" aria-labelledby={headingId}
        ref={ref} tabIndex={-1} onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            if (!event.repeat) onEscape?.();
          }
          if (event.key !== 'Tab') return;
          const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), summary, [href]'));
          const first = controls[0];
          const last = controls.at(-1);
          const active = document.activeElement;
          if (!first || !last || (event.shiftKey ? active === first || active === ref.current : active === last)) {
            event.preventDefault();
            (event.shiftKey ? last : first)?.focus();
          }
        }}>
        <header className="dialog-heading">
          <h2 id={headingId}>{title}</h2>
          {onClose && <button className="icon-btn" onClick={onClose} aria-label="关闭"><Icon name="close" /></button>}
        </header>
        {children}
      </section>
    </div>
  );
}

export function PauseOverlay({ onResume, onQuit, busy }: { onResume: () => void; onQuit: () => void; busy: boolean }) {
  const [confirm, setConfirm] = useState(false);
  return (
    <Dialog title={confirm ? '结束本局？' : '对局已暂停'} className="battle-dialog" onEscape={busy ? undefined : confirm ? () => setConfirm(false) : onResume}>
        {confirm && <p className="muted">已提交的答案会保留，本局计为未完成。</p>}
        <div className="row">
          {!confirm ? (
            <><button className="btn primary big" onClick={onResume} disabled={busy}><Icon name="play" />继续对局</button>
              <button className="btn big" onClick={() => setConfirm(true)} disabled={busy}><Icon name="flag" />结束本局</button></>
          ) : (
            <><button className="btn danger big" onClick={onQuit} disabled={busy}>{busy ? '正在退出…' : '确认结束'}</button>
              <button className="btn big" onClick={() => setConfirm(false)} disabled={busy}>返回暂停</button></>
          )}
        </div>
        <QuickToggles />
    </Dialog>
  );
}

export function SaveErrorOverlay({ message, onRetry, onQuit, busy }: { message: string; onRetry: () => void; onQuit: () => void; busy: boolean }) {
  const [confirm, setConfirm] = useState(false);
  return (
    <Dialog title={confirm ? '退出对局？' : '战绩保存失败'} className="battle-dialog" onEscape={confirm ? () => setConfirm(false) : undefined}>
        <p className="muted">{confirm ? '已落库的记录会保留，待保存的记录可能丢失。' : message}</p>
        <div className="row">
          {confirm ? <><button className="btn danger big" onClick={onQuit}>确认退出</button>
            <button className="btn big" onClick={() => setConfirm(false)}>返回</button></> :
            <><button className="btn primary big" onClick={onRetry} disabled={busy}><Icon name="refresh" />{busy ? '正在保存…' : '重试保存'}</button>
              <button className="btn big" onClick={() => setConfirm(true)}>退出对局</button></>}
        </div>
    </Dialog>
  );
}

function KeyCapture({ value, onChange }: { value: string; onChange: (k: string) => void }) {
  const [listening, setListening] = useState(false);
  useEffect(() => {
    if (!listening) return;
    const h = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key !== 'Escape' && e.key.length === 1) onChange(e.key.toLowerCase());
      setListening(false);
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, [listening, onChange]);
  return (
    <button className={`keycap ${listening ? 'listening' : ''}`} onClick={() => setListening(true)}>
      {listening ? '…' : value.toUpperCase()}
    </button>
  );
}

export function SettingsPanel({ onClose }: { onClose: () => void }) {
  const { settings, updateSettings } = useApp();
  const keymap = settings.keymap ?? DEFAULT_KEYMAP;
  const slider = (key: 'bgm' | 'sfx' | 'voice', label: string) => (
    <label className="vol">
      <span>{label}</span>
      <input
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={settings[key]}
        onChange={(e) => updateSettings({ [key]: Number(e.target.value) })}
        onPointerUp={() => audio.sfx('click')}
      />
      <span>{Math.round(settings[key] * 100)}</span>
    </label>
  );
  const setKey = (side: 'A' | 'B', i: number, k: string) => {
    const next = { A: keymap.A.slice(), B: keymap.B.slice() };
    next[side][i] = k;
    const all = [...next.A, ...next.B];
    if (new Set(all).size !== all.length) return;
    updateSettings({ keymap: next });
  };
  return (
    <Dialog title="设置" className="settings" onClose={onClose}>
        <div className="vols">
          <button className={`icon-btn mute ${settings.muted ? 'on' : ''}`} onClick={() => updateSettings({ muted: !settings.muted })} aria-label={settings.muted ? '取消静音' : '静音'}>
            <Icon name={settings.muted ? 'mute' : 'sound'} size={30} />
          </button>
          <div>
            {slider('bgm', '背景音乐')}
            {slider('sfx', '战斗音效')}
            {slider('voice', '英雄语音')}
          </div>
        </div>
        <div className="keymaps">
          {(['A', 'B'] as const).map((s) => (
            <div key={s} className={`keyrow side-${s}`}>
              <span>{s === 'A' ? '左方' : '右方'}</span>
              {keymap[s].map((k, i) => (
                <KeyCapture key={i} value={k} onChange={(nk) => setKey(s, i, nk)} />
              ))}
            </div>
          ))}
          <button className="btn small" onClick={() => updateSettings({ keymap: null })}>
            <Icon name="refresh" size={18} /> 默认键位
          </button>
        </div>
    </Dialog>
  );
}
