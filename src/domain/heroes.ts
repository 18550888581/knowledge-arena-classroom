import heroCfg from '../../config/heroes.json';
import subjectCfg from '../../config/subjects.json' with { type: 'json' };
import battleCfg from '../../config/battle.json';
import type { HeroConfig, HeroSnapshot, HeroType, SubjectChoice, SubjectId } from './types';

export const heroTypes = heroCfg.types as HeroType[];
export const heroes = (heroCfg.heroes as HeroConfig[]).filter((h) => h.enabled);
export const battleConfig = battleCfg;
export const CONFIG_VERSION = heroCfg.version;

export const typeById = (id: string) => heroTypes.find((t) => t.id === id)!;
export const heroById = (id: string) => heroes.find((h) => h.id === id) ?? (heroCfg.heroes as HeroConfig[]).find((h) => h.id === id)!;
export const heroType = (h: HeroConfig) => typeById(h.typeId);

export function heroSnapshot(h: HeroConfig): HeroSnapshot {
  const t = typeById(h.typeId);
  return { heroId: h.id, name: h.name, typeId: h.typeId, maxHp: t.maxHp, attackDamage: t.attackDamage, ultimateMultiplier: t.ultimateMultiplier, configVersion: CONFIG_VERSION };
}

export interface SubjectMeta {
  id: SubjectChoice;
  name: string;
  short: string;
  color: string;
}
export const activeSubjects = [...subjectCfg.subjects, ...subjectCfg.optional] as (SubjectMeta & { id: SubjectId })[];
const legacySubjects = subjectCfg.legacy as SubjectMeta[];
export const subjectChoices: SubjectMeta[] = [...activeSubjects, subjectCfg.all as SubjectMeta];
const subjectById = new Map([...subjectChoices, ...legacySubjects].map((subject) => [subject.id as string, subject]));
export const subjectMeta = (id: string): SubjectMeta => subjectById.get(id) ?? { id: id as SubjectChoice, name: id, short: '?', color: '#999' };

export const randomHero = (exclude?: string) => {
  const list = heroes.filter((h) => h.id !== exclude);
  return list[Math.floor(Math.random() * list.length)];
};
