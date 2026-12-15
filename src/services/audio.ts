import manifest from '../../config/audio-manifest.json';
import { sitePath } from '../sitePath';
import type { Settings } from './storage';

type SfxId = 'click' | 'attack' | 'ultimate' | 'hit' | 'correct' | 'wrong' | 'tick' | 'ready' | 'lowhp' | 'combo' | 'win' | 'lose' | 'draw';
export type VoiceEvent = 'select' | 'attack' | 'ultimate' | 'hit' | 'ko' | 'win' | 'lose';
export type BgmId = 'lobby' | 'battle';

const VOICE_PRIORITY: Record<VoiceEvent, number> = { ultimate: 4, ko: 4, win: 4, lose: 3, select: 3, hit: 1, attack: 1 };
const VOICE_GAP_MS = 900;
const VOICE_MAX_AGE_MS = 2500;

interface VoiceJob {
  heroId: string;
  event: VoiceEvent;
  at: number;
  priority: number;
}

/**
 * 音频调度：背景音乐 / 音效 / 英雄语音三路独立音量，支持一键静音。
 * manifest 中 file 为 null 时使用内置合成占位音；文件缺失或播放失败只会静默降级，不影响战斗。
 */
export class AudioManager {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private buses!: { bgm: GainNode; sfx: GainNode; voice: GainNode };
  private settings: Settings = { bgm: 0.5, sfx: 0.8, voice: 0.7, muted: false };
  private buffers = new Map<string, AudioBuffer | null>();
  private voiceQueue: VoiceJob[] = [];
  private voiceBusyUntil = 0;
  private voiceTimer: number | null = null;
  private bgmTimer: number | null = null;
  private bgmId: BgmId | null = null;
  private bgmStep = 0;
  private bgmNext = 0;
  private noiseBuf: AudioBuffer | null = null;

  /** 浏览器要求用户交互后才能出声，首次点击/按键时调用。 */
  unlock() {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.connect(this.ctx.destination);
        this.buses = { bgm: this.ctx.createGain(), sfx: this.ctx.createGain(), voice: this.ctx.createGain() };
        Object.values(this.buses).forEach((b) => b.connect(this.master));
        this.applySettings();
        void this.preload();
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      if (this.bgmId && this.bgmTimer === null) this.scheduleBgm();
    } catch {
      /* 音频失败不影响比赛 */
    }
  }

  set(s: Settings) {
    this.settings = s;
    this.applySettings();
  }

  private applySettings() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const m = this.settings.muted ? 0 : 1;
    this.master.gain.setTargetAtTime(m, t, 0.02);
    this.buses.bgm.gain.setTargetAtTime(this.settings.bgm * 0.5, t, 0.05);
    this.buses.sfx.gain.setTargetAtTime(this.settings.sfx, t, 0.05);
    this.buses.voice.gain.setTargetAtTime(this.settings.voice, t, 0.05);
  }

  private async preload() {
    const files = [...manifest.sfx, ...manifest.bgm].filter((x) => x.file);
    await Promise.all(files.map((f) => this.load(`${f.id}`, f.file as unknown as string)));
  }

  private loading = new Map<string, Promise<void>>();

  private load(key: string, file: string): Promise<void> {
    if (import.meta.env.MODE === 'demo') return Promise.resolve();
    const cur = this.loading.get(key);
    if (cur) return cur;
    const p = (async () => {
      if (!this.ctx) return;
      try {
        const res = await fetch(file.startsWith('/') ? sitePath(file) : file);
        if (!res.ok) return;
        this.buffers.set(key, await this.ctx.decodeAudioData(await res.arrayBuffer()));
      } catch {
        /* 缺失资源降级为合成音 */
      }
    })();
    this.loading.set(key, p);
    return p;
  }

  private playBuffer(buf: AudioBuffer, bus: GainNode, loop = false, gain = 1) {
    if (!this.ctx) return null;
    const src = this.ctx.createBufferSource();
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.buffer = buf;
    src.loop = loop;
    src.connect(g).connect(bus);
    src.start();
    return src;
  }

  // ---------- 合成工具 ----------
  private tone(freq: number, dur: number, opts: { type?: OscillatorType; gain?: number; at?: number; slideTo?: number; bus?: GainNode; attack?: number } = {}) {
    if (!this.ctx) return;
    const t0 = (opts.at ?? 0) + this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = opts.type ?? 'sine';
    o.frequency.setValueAtTime(freq, t0);
    if (opts.slideTo) o.frequency.exponentialRampToValueAtTime(opts.slideTo, t0 + dur);
    const peak = opts.gain ?? 0.3;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + (opts.attack ?? 0.008));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(opts.bus ?? this.buses.sfx);
    o.start(t0);
    o.stop(t0 + dur + 0.03);
  }

  private noise(dur: number, opts: { gain?: number; at?: number; freq?: number; q?: number; sweepTo?: number; bus?: GainNode } = {}) {
    if (!this.ctx) return;
    if (!this.noiseBuf) {
      this.noiseBuf = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const t0 = (opts.at ?? 0) + this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(opts.freq ?? 1800, t0);
    if (opts.sweepTo) f.frequency.exponentialRampToValueAtTime(opts.sweepTo, t0 + dur);
    f.Q.value = opts.q ?? 1;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(opts.gain ?? 0.3, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f).connect(g).connect(opts.bus ?? this.buses.sfx);
    src.start(t0);
    src.stop(t0 + dur + 0.05);
  }

  sfx(id: SfxId) {
    if (!this.ctx || this.settings.muted) return;
    const buf = this.buffers.get(id);
    if (buf) {
      this.playBuffer(buf, this.buses.sfx);
      return;
    }
    try {
      this.synthSfx(id);
    } catch {
      /* 忽略 */
    }
  }

  private synthSfx(id: SfxId) {
    switch (id) {
      case 'click':
        this.tone(660, 0.06, { type: 'triangle', gain: 0.18 });
        break;
      case 'tick':
        this.tone(1200, 0.04, { type: 'square', gain: 0.08 });
        break;
      case 'ready':
        this.tone(523, 0.12, { type: 'triangle', gain: 0.22 });
        this.tone(784, 0.18, { type: 'triangle', gain: 0.22, at: 0.12 });
        break;
      case 'correct':
        this.tone(784, 0.1, { type: 'triangle', gain: 0.22 });
        this.tone(1175, 0.16, { type: 'triangle', gain: 0.22, at: 0.07 });
        break;
      case 'wrong':
        this.tone(220, 0.22, { type: 'sawtooth', gain: 0.15, slideTo: 130 });
        break;
      case 'attack':
        this.noise(0.18, { gain: 0.35, freq: 3500, sweepTo: 600, q: 0.8 });
        this.tone(420, 0.14, { type: 'sawtooth', gain: 0.14, slideTo: 140 });
        break;
      case 'hit':
        this.noise(0.14, { gain: 0.4, freq: 500, sweepTo: 150, q: 0.6, at: 0.07 });
        this.tone(130, 0.18, { type: 'sine', gain: 0.4, slideTo: 55, at: 0.07 });
        break;
      case 'ultimate':
        this.tone(196, 0.9, { type: 'sawtooth', gain: 0.16, slideTo: 880, attack: 0.2 });
        this.noise(0.8, { gain: 0.3, freq: 300, sweepTo: 4500, q: 0.7 });
        this.tone(60, 0.5, { type: 'sine', gain: 0.5, slideTo: 40, at: 0.75 });
        this.noise(0.5, { gain: 0.5, freq: 400, sweepTo: 80, q: 0.5, at: 0.75 });
        break;
      case 'combo':
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.12, { type: 'triangle', gain: 0.18, at: i * 0.06 }));
        break;
      case 'lowhp':
        this.tone(180, 0.18, { type: 'square', gain: 0.1 });
        this.tone(180, 0.18, { type: 'square', gain: 0.1, at: 0.28 });
        break;
      case 'win':
        [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.28, { type: 'triangle', gain: 0.22, at: i * 0.11 }));
        this.tone(1568, 0.7, { type: 'sine', gain: 0.16, at: 0.6 });
        break;
      case 'lose':
        [392, 349, 311, 262].forEach((f, i) => this.tone(f, 0.34, { type: 'triangle', gain: 0.2, at: i * 0.2 }));
        break;
      case 'draw':
        [440, 440, 494].forEach((f, i) => this.tone(f, 0.22, { type: 'triangle', gain: 0.2, at: i * 0.18 }));
        break;
    }
  }

  // ---------- 英雄语音：优先级 + 节流 + 短队列 ----------
  voice(heroId: string, event: VoiceEvent) {
    if (!this.ctx || this.settings.muted) return;
    this.preloadHero(heroId);
    const job: VoiceJob = { heroId, event, at: performance.now(), priority: VOICE_PRIORITY[event] };
    const now = performance.now();
    const busy = now < this.voiceBusyUntil;
    if (busy && job.priority <= 1) return;
    this.voiceQueue.push(job);
    this.voiceQueue.sort((a, b) => b.priority - a.priority || a.at - b.at);
    if (this.voiceQueue.length > 2) this.voiceQueue.length = 2;
    this.drainVoice();
  }

  private drainVoice() {
    if (this.voiceTimer !== null) return;
    const now = performance.now();
    this.voiceQueue = this.voiceQueue.filter((j) => now - j.at < VOICE_MAX_AGE_MS);
    const job = this.voiceQueue.shift();
    if (!job) return;
    const wait = Math.max(0, this.voiceBusyUntil - now);
    this.voiceTimer = window.setTimeout(() => {
      this.voiceTimer = null;
      this.playVoice(job);
      this.drainVoice();
    }, wait);
  }

  private voiceFiles(heroId: string, event: VoiceEvent): string[] {
    const files = manifest.heroVoice.files as Record<string, string[] | string>;
    const v = files[`${heroId}.${event}`];
    return v ? (Array.isArray(v) ? v : [v]) : [];
  }

  private heroHasVoice(heroId: string) {
    const files = manifest.heroVoice.files as Record<string, unknown>;
    return Object.keys(files).some((k) => k.startsWith(`${heroId}.`));
  }

  /** 预加载某位英雄的全部语音（选定英雄、开战前调用）。 */
  preloadHero(heroId: string) {
    if (!this.ctx) return;
    for (const ev of Object.keys(VOICE_PRIORITY) as VoiceEvent[]) for (const f of this.voiceFiles(heroId, ev)) void this.load(f, f);
  }

  private playVoice(job: VoiceJob) {
    if (!this.ctx) return;
    const files = this.voiceFiles(job.heroId, job.event);
    if (files.length) {
      const ready = files.filter((f) => this.buffers.get(f));
      const file = (ready.length ? ready : files)[Math.floor(Math.random() * (ready.length || files.length))];
      const buf = this.buffers.get(file);
      if (buf) {
        this.playBuffer(buf, this.buses.voice);
        this.voiceBusyUntil = performance.now() + buf.duration * 1000 + 200;
      } else {
        this.voiceBusyUntil = performance.now() + 100;
        void this.load(file, file).then(() => {
          const b = this.buffers.get(file);
          if (b && performance.now() - job.at < 3000 && !this.settings.muted) {
            this.playBuffer(b, this.buses.voice);
            this.voiceBusyUntil = performance.now() + b.duration * 1000 + 200;
          }
        });
      }
      return;
    }
    if (this.heroHasVoice(job.heroId)) return;
    let h = 0;
    for (const c of job.heroId) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const base = 260 + (h % 7) * 38;
    const shape: Record<VoiceEvent, number[]> = { select: [1, 1.25], attack: [1.5], ultimate: [1, 1.5, 2], hit: [0.8], ko: [1, 0.75, 0.5], win: [1, 1.25, 1.5], lose: [1, 0.84] };
    shape[job.event].forEach((m, i) => this.tone(base * m, 0.13, { type: 'triangle', gain: 0.2, at: i * 0.1, bus: this.buses.voice }));
    this.voiceBusyUntil = performance.now() + shape[job.event].length * 100 + VOICE_GAP_MS * 0.4;
  }

  // ---------- 背景音乐（程序合成的五声音阶循环） ----------
  bgm(id: BgmId | null) {
    if (id === this.bgmId) return;
    this.stopBgm();
    this.bgmId = id;
    if (id && this.ctx) this.scheduleBgm();
  }

  private stopBgm() {
    if (this.bgmTimer !== null) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
    this.bgmId = null;
    this.bgmStep = 0;
  }

  private scheduleBgm() {
    if (!this.ctx || !this.bgmId || this.bgmTimer !== null) return;
    const id = this.bgmId;
    const penta = id === 'battle' ? [220, 261.6, 293.7, 329.6, 392, 440, 523.3, 587.3] : [261.6, 293.7, 329.6, 392, 440, 523.3, 587.3, 659.3];
    const bpm = id === 'battle' ? 132 : 78;
    const stepDur = 60 / bpm / 2;
    const melody = id === 'battle' ? [0, 2, 4, 2, 5, 4, 2, 1, 0, 2, 4, 6, 5, 4, 2, 3] : [0, 2, 4, 2, 3, 1, 2, 0, 4, 3, 2, 1, 2, 4, 3, 0];
    const bass = id === 'battle' ? [0, 0, 3, 3] : [0, 0, 2, 2];
    this.bgmNext = this.ctx.currentTime + 0.1;
    const tick = () => {
      if (!this.ctx || this.bgmId !== id) return;
      while (this.bgmNext < this.ctx.currentTime + 0.6) {
        const s = this.bgmStep % melody.length;
        const t = this.bgmNext - this.ctx.currentTime;
        const f = penta[melody[s]];
        this.tone(f, stepDur * (id === 'battle' ? 0.9 : 1.8), { type: id === 'battle' ? 'square' : 'triangle', gain: id === 'battle' ? 0.07 : 0.12, at: t, bus: this.buses.bgm, attack: 0.02 });
        if (s % 4 === 0) this.tone(penta[bass[(s / 4) % bass.length]] / 2, stepDur * 3.6, { type: 'sine', gain: 0.2, at: t, bus: this.buses.bgm, attack: 0.03 });
        if (id === 'battle' && s % 2 === 1) this.noise(0.04, { gain: 0.05, freq: 6000, at: t, bus: this.buses.bgm });
        this.bgmNext += stepDur;
        this.bgmStep += 1;
      }
    };
    tick();
    this.bgmTimer = window.setInterval(tick, 200);
  }

  /** 暂停/切屏时挂起整个音频上下文，避免跨局残留。 */
  suspend() {
    void this.ctx?.suspend();
  }
  resume() {
    if (this.ctx?.state === 'suspended') void this.ctx.resume();
  }
  stopAll() {
    this.stopBgm();
    this.voiceQueue = [];
    if (this.voiceTimer !== null) {
      clearTimeout(this.voiceTimer);
      this.voiceTimer = null;
    }
  }
}

export const audio = new AudioManager();
