import type { Side } from '../domain/types';

export type Keymap = Record<Side, string[]>;

export const DEFAULT_KEYMAP: Keymap = { A: ['q', 'w', 'a', 's'], B: ['u', 'i', 'j', 'k'] };

export interface KeyAction {
  side: Side;
  index: number;
}

/** 键位 → 选项序号。长按重复事件直接忽略；判断题只有前两个键有效。 */
export function mapKey(keymap: Keymap, key: string, repeat: boolean, optionCount: Record<Side, number>): KeyAction | null {
  if (repeat) return null;
  const k = key.toLowerCase();
  for (const side of ['A', 'B'] as Side[]) {
    const index = keymap[side].findIndex((x) => x.toLowerCase() === k);
    if (index >= 0 && index < optionCount[side]) return { side, index };
  }
  return null;
}

/** 同一回合内同一方的重复触发去重（引擎也会兜底）。 */
export class SubmitGate {
  private fired = new Set<string>();
  reset() {
    this.fired.clear();
  }
  take(key: string): boolean {
    if (this.fired.has(key)) return false;
    this.fired.add(key);
    return true;
  }
}
