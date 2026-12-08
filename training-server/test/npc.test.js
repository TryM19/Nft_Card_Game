/**
 * NPC 出牌测试（训练场第 4 步，11-06）：用真链 11-06 的数值（rulesFixture.js），固定随机数种子。
 *   - NPC 对 NPC：每回合的出牌都合法、每局都能打完、能出牌的回合不会老是不出
 *   - NPC 对「随便出合法牌的人」：NPC 赢得多（不会犯傻）
 *   - 每次想多久、不会改到真的状态
 * 运行：npm test
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { candidateMoves, chooseMove } from '../src/npc/strategy.js';
import {
  BASE_PLAY_COST,
  checkPlays,
  cloneState,
  EFFECT,
  OUTCOME,
  resolveRound,
  startMatch,
} from '../src/rules/engine.js';
import { CARD_TYPES, tablesWith } from './rulesFixture.js';

const tables = tablesWith();
const CARD_IDS = Object.keys(CARD_TYPES).map(Number);

/** 可复现的随机数（mulberry32），返回 [0, 1) */
const randomFrom = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** 随机 8 张卡 */
const randomDeck = (rand) => Array.from({ length: 8 }, () => CARD_IDS[Math.floor(rand() * CARD_IDS.length)]);

/** 这回合 seat 这一方能不能出牌：没被「不能行动」、还有原生值、Mana 至少够出一张 */
const canAct = (state, seat) => {
  const player = state.players[seat];
  const stunned = player.effects.some((effect) => effect.kind === EFFECT.STUN && effect.firstRound <= state.round);
  return !stunned && player.mana >= BASE_PLAY_COST && player.slots.some((slot) => slot.pointsLeft > 0);
};

/**
 * 打一局：players[seat] 是出牌的函数（state, seat）→ 出牌。返回 { outcome, rounds, idle（能出却不出的回合数）, chances（能出的回合数）, times（NPC 每次想了几毫秒）}
 */
const playMatch = (players, rand) => {
  const state = startMatch({ deck0: randomDeck(rand), deck1: randomDeck(rand), cardTypes: CARD_TYPES, tables });
  const stats = { rounds: 0, idle: 0, chances: 0, times: [] };

  for (;;) {
    const plays = [0, 1].map((seat) => {
      const before = JSON.stringify(state);
      const started = performance.now();
      const move = players[seat](state, seat);

      if (players[seat].isNpc) {
        stats.times.push(performance.now() - started);
        assert.equal(JSON.stringify(state), before, 'NPC 想的时候改到了真的状态');

        assert.ok(
          move.length === 0 || checkPlays({ state, seat, plays: move, cardTypes: CARD_TYPES, tables }).ok,
          `NPC 出了不合法的牌：${JSON.stringify(move)}`,
        );

        if (canAct(state, seat)) {
          stats.chances += 1;
          if (move.length === 0) stats.idle += 1;
        }
      }

      return move;
    });

    const { outcome } = resolveRound({ state, plays, cardTypes: CARD_TYPES, tables });
    stats.rounds += 1;
    if (outcome !== OUTCOME.ONGOING) return { ...stats, outcome };
  }
};

/** NPC：用固定种子的随机数 */
const npc = (rand) => (
  Object.assign((state, seat) => chooseMove({ state, seat, cardTypes: CARD_TYPES, tables, rand }), { isNpc: true })
);

/** 随便出牌的人：从合法的出法（含不出）里随机挑一个 */
const randomPlayer = (rand) => (state, seat) => {
  const list = candidateMoves({ state, seat, cardTypes: CARD_TYPES, tables, rand, limit: 60 });
  return list[Math.floor(rand() * list.length)];
};

describe('NPC 出牌', () => {
  it('NPC 对 NPC 打 40 局：每回合都合法、每局都打完、能出牌的回合很少不出', () => {
    const rand = randomFrom(1106);
    let idle = 0;
    let chances = 0;
    let rounds = 0;
    const times = [];

    for (let m = 0; m < 40; m += 1) {
      const result = playMatch([npc(rand), npc(rand)], rand);
      assert.ok(result.rounds <= 30);
      idle += result.idle;
      chances += result.chances;
      rounds += result.rounds;
      times.push(...result.times);
    }

    const average = times.reduce((sum, t) => sum + t, 0) / times.length;
    console.log(`    NPC 对 NPC：40 局 ${rounds} 回合；能出牌的 ${chances} 次里不出 ${idle} 次；每次想 平均 ${average.toFixed(1)} 毫秒、最长 ${Math.max(...times).toFixed(1)} 毫秒`);
    assert.ok(idle / chances < 0.2, '能出牌的回合不出的太多');
    assert.ok(average < 500, '想得太慢');
  });

  it('NPC 对随便出牌的人打 40 局（座位轮流）：NPC 赢的多', () => {
    const rand = randomFrom(20261106);
    const tally = { win: 0, lose: 0, draw: 0 };

    for (let m = 0; m < 40; m += 1) {
      const npcSeat = m % 2;
      const players = npcSeat === 0 ? [npc(rand), randomPlayer(rand)] : [randomPlayer(rand), npc(rand)];
      const { outcome } = playMatch(players, rand);

      if (outcome === OUTCOME.DRAW) tally.draw += 1;
      else if (outcome === (npcSeat === 0 ? OUTCOME.PLAYER0_WINS : OUTCOME.PLAYER1_WINS)) tally.win += 1;
      else tally.lose += 1;
    }

    console.log(`    NPC 对随便出牌的人：赢 ${tally.win}、输 ${tally.lose}、平 ${tally.draw}`);
    assert.ok(tally.win >= 30, `NPC 赢得太少（${tally.win} / 40）`);
  });

  it('被「不能行动」的回合 NPC 不出牌（出了也是白出）', () => {
    const state = startMatch({
      deck0: [1, 2, 3, 4, 5, 6, 1, 2],
      deck1: [1, 2, 3, 4, 5, 6, 1, 2],
      cardTypes: CARD_TYPES,
      tables,
    });

    state.players[1].effects.push({ kind: EFFECT.STUN, value: 0, firstRound: 1, lastRound: 1 });

    assert.deepEqual(
      chooseMove({ state: cloneState(state), seat: 1, cardTypes: CARD_TYPES, tables, rand: randomFrom(1) }),
      [],
    );
  });

  it('对方只剩 1 点 HP、自己能打出伤害时，NPC 直接进攻拿下', () => {
    const rand = randomFrom(7);

    for (let i = 0; i < 10; i += 1) {
      const state = startMatch({
        deck0: [1, 2, 3, 4, 5, 6, 1, 2],
        deck1: [1, 2, 3, 4, 5, 6, 1, 2],
        cardTypes: CARD_TYPES,
        tables,
      });

      state.players[0].hp = 10_000;
      const move = chooseMove({ state, seat: 1, cardTypes: CARD_TYPES, tables, rand });
      const { outcome } = resolveRound({ state, plays: [[], move], cardTypes: CARD_TYPES, tables });
      assert.equal(outcome, OUTCOME.PLAYER1_WINS);
    }
  });
});
