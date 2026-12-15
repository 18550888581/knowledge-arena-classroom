import { BattleEngine, type BattleEvent } from '../src/core/battleEngine';
import { battleConfig, heroes, heroSnapshot } from '../src/domain/heroes';
import type { Question, Side } from '../src/domain/types';
import { mulberry32, PkSampler } from '../src/services/questionSampler';

// Offline example only. Simulate key presses so the normal engine determines
// the leader, damage, charge, number of rounds, and final result.
export function sampleDuel(questions: Question[]) {
  const [a, b] = heroes.filter(h => h.typeId === 'attack');
  const pair = { A: heroSnapshot(a), B: heroSnapshot(b) };
  const provider = new PkSampler(questions, { A: 'all', B: 'all' }, mulberry32(202764));
  const config = battleConfig.pk;
  const game = new BattleEngine({ config, heroes: pair, provider });
  const events: BattleEvent[] = [];
  game.on(event => events.push(event));
  game.start(0);
  let now = config.readyMs;
  game.tick(now);
  const turns: [Side, boolean, boolean][] = [
    ['B', true, false], ['B', true, true], ['A', false, false],
    ['A', true, false], ['A', true, true], ['B', true, true], ['A', true, false]
  ];
  for (const [first, fast, slow] of turns) {
    if (!game.round || game.finished) break;
    const q = game.round.questions.A;
    const option = (ok: boolean) => q.options.find(o => (o.id === q.correctOptionId) === ok)!.id;
    game.submit(first, option(fast), now += 2400 + game.roundCount * 130);
    game.submit(first === 'A' ? 'B' : 'A', option(slow), now += 950);
    game.tick(now += config.resolutionMs);
  }
  if (!game.finished) game.tick(config.readyMs + config.matchTimeMs + 1);
  return { pair, events, result: game.result! };
}
