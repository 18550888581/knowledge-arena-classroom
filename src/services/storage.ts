const get = <T>(k: string, d: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : d;
  } catch {
    return d;
  }
};
const set = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* 非关键设置，忽略 */
  }
};

export const recentHero = {
  get: (studentId: string) => get<string | null>(`arena.recent.${studentId}`, null),
  set: (studentId: string, heroId: string) => set(`arena.recent.${studentId}`, heroId)
};

export interface Settings {
  bgm: number;
  sfx: number;
  voice: number;
  muted: boolean;
  keymap?: { A: string[]; B: string[] } | null;
}
export const DEFAULT_SETTINGS: Settings = { bgm: 0.5, sfx: 0.8, voice: 0.7, muted: false };
export const settingsCache = {
  get: () => ({ ...DEFAULT_SETTINGS, ...get<Partial<Settings>>('arena.settings', {}) }) as Settings,
  set: (s: Settings) => set('arena.settings', s)
};
