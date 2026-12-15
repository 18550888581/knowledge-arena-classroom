import type { HeroSnapshot } from '../domain/types';

export interface CombatRules {
  chargeNeeded: number;
  ultimateMultiplier: number;
}

export interface Fighter {
  hp: number;
  maxHp: number;
  damage: number;
  streak: number;
  maxStreak: number;
  charge: number;
  ultimateReady: boolean;
}

export const createFighter = (hero: Pick<HeroSnapshot, 'maxHp' | 'attackDamage'>): Fighter => ({
  hp: hero.maxHp,
  maxHp: hero.maxHp,
  damage: hero.attackDamage,
  streak: 0,
  maxStreak: 0,
  charge: 0,
  ultimateReady: false
});

export interface CorrectOutcome {
  ultimate: boolean;
  damage: number;
  becameReady: boolean;
}

/**
 * 一次正确作答。大招是否释放只看提交之前的充能状态；
 * 释放大招的这一题计作下一轮充能的第 1 次，连击不中断。
 */
export function applyCorrect(f: Fighter, rules: CombatRules, gotAttack: boolean): CorrectOutcome {
  const wasReady = f.ultimateReady;
  f.streak += 1;
  f.maxStreak = Math.max(f.maxStreak, f.streak);
  let becameReady = false;
  let ultimate = false;
  if (gotAttack && wasReady) {
    ultimate = true;
    f.charge = 1;
    f.ultimateReady = false;
  } else if (!wasReady) {
    f.charge = Math.min(f.charge + 1, rules.chargeNeeded);
    if (f.charge >= rules.chargeNeeded) {
      f.ultimateReady = true;
      becameReady = true;
    }
  }
  const damage = gotAttack ? f.damage * (ultimate ? rules.ultimateMultiplier : 1) : 0;
  return { ultimate, damage, becameReady };
}

/** 答错或未作答：清空连击与充能，保留历史最大连击。 */
export function applyMiss(f: Fighter): void {
  f.streak = 0;
  f.charge = 0;
  f.ultimateReady = false;
}

export function applyDamage(f: Fighter, damage: number): number {
  f.hp = Math.max(0, f.hp - damage);
  return f.hp;
}

/** 剩余生命值比例比较（整数交叉相乘）。>0 表示 a 占优，<0 表示 b 占优，0 为平局。 */
export function compareHpRatio(a: Pick<Fighter, 'hp' | 'maxHp'>, b: Pick<Fighter, 'hp' | 'maxHp'>): number {
  return a.hp * b.maxHp - b.hp * a.maxHp;
}

export const isLowHp = (f: Pick<Fighter, 'hp' | 'maxHp'>) => f.hp > 0 && f.hp * 4 <= f.maxHp;
