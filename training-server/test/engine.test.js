/**
 * JS 结算的单元测试（训练场第 2 步，11-06）：每个用例的数都是照规则合约 v3 手算的。
 * 和真合约逐回合对拍在第 3 步（web3/test/ 里的 Hardhat 测试）。
 * 运行：npm test
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { checkPlays, cloneState, EFFECT, OUTCOME, resolveRound, startMatch } from '../src/rules/engine.js';
import { decodeMove, encodeMove, toClientPlays } from '../src/rules/move.js';
import { CARD_TYPES, play, tablesWith } from './rulesFixture.js';

const HP = 10_000; // 1 点 HP（按万分之一记）
const DECK = [1, 2, 3, 4, 5, 6, 1, 2];

/** 开一局（双方都带 DECK），tables 不传就用真链的数值 */
const newMatch = (tables = tablesWith()) => ({
  tables,
  state: startMatch({ deck0: DECK, deck1: DECK, cardTypes: CARD_TYPES, tables }),
});

/** 结算一回合：plays0、plays1 是双方的出牌 */
const round = ({ state, tables }, plays0, plays1) => (
  resolveRound({ state, plays: [plays0, plays1], cardTypes: CARD_TYPES, tables })
);

describe('结算：开局', () => {
  it('HP 100、Mana 15，每张牌的原生值和技能次数按卡种满值，从第 1 回合开始', () => {
    const { state } = newMatch();
    assert.equal(state.round, 1);
    assert.equal(state.configVersion, 8);
    assert.equal(state.players[0].hp, 100 * HP);
    assert.equal(state.players[0].mana, 15);
    assert.deepEqual(state.players[1].slots.map((slot) => slot.pointsLeft), [5, 5, 5, 3, 5, 1, 5, 5]);
    assert.deepEqual(state.players[1].slots[3], { cardId: 4, pointsLeft: 3, usesLeft: [2] });
    assert.deepEqual(state.players[0].effects, []);
  });
});

describe('结算：攻防、克制、相生', () => {
  it('火人攻击 5 打金牌防御 5：火克金，攻击 × 1.2 = 6，防御 × 0.85 = 4.25，对方扣 1.75；防御的回 3 Mana', () => {
    const match = newMatch();
    const result = round(match, [play(0, { attack: 5 })], [play(1, { defense: 5 })]);

    assert.deepEqual(result.acted, [true, true]);
    assert.deepEqual(result.damageTaken, [0, 1.75 * HP]);
    assert.deepEqual(result.hp, [100 * HP, 98.25 * HP]);
    assert.deepEqual(result.mana, [12, 15]);
    assert.equal(result.outcome, OUTCOME.ONGOING);

    assert.deepEqual(result.details[0], {
      seat: 0,
      attack: [
        6 * HP,
      ],
      defense: [0],
      multiplier: [100],
      counter: [120],
      countered: [100],
      totalAttack: 6 * HP,
      totalDefense: 0,
    });

    assert.deepEqual(result.details[1], {
      seat: 1,
      attack: [0],
      defense: [
        4.25 * HP,
      ],
      multiplier: [100],
      counter: [100],
      countered: [85],
      totalAttack: 0,
      totalDefense: 4.25 * HP,
    });

    assert.equal(match.state.round, 2);
    assert.equal(match.state.players[0].slots[0].pointsLeft, 0);
    assert.equal(match.state.players[1].slots[1].pointsLeft, 0);
  });

  it('木生火：枝叶剑辅助 2 点给火人攻击 3 → (3 + 2) × 1.2 = 6；辅助牌的明细是 0', () => {
    const match = newMatch();
    const result = round(match, [play(0, { attack: 3 }), play(2, { attack: 2, support: 1 })], []);

    assert.deepEqual(result.acted, [true, false]);
    assert.deepEqual(result.damageTaken, [0, 6 * HP]);
    assert.deepEqual(result.details[0].attack, [6 * HP, 0]);
    assert.deepEqual(result.details[0].multiplier, [120, 0]);
    assert.deepEqual(result.mana, [9, 16]); // 出两张扣 6；对方没行动 +1
  });

  it('防御的主牌有辅助：防御 × 增益倍率，辅助点数不加到防御上', () => {
    const match = newMatch();

    // 黄土（土）辅助熔炼金水（金）防御：土生金，辅助 1 点 → 倍率 1.1；金牌防御 4 × 1.1 = 4.4
    const result = round(
      match,
      [play(1, { defense: 4 }), play(5, { defense: 1, support: 1 })],
      [play(3, { attack: 3 })],
    );

    assert.deepEqual(result.details[0].defense, [4.4 * HP, 0]);
    // 水牢（水）攻击 3 打金牌：不克制，扣 3 − 4.4 → 0
    assert.deepEqual(result.damageTaken, [0, 0]);
    // 出两张扣 6，防御的主牌回 3，辅助牌不回
    assert.deepEqual(result.mana, [12, 12]);
  });
});

describe('结算：技能效果', () => {
  it('点火：对方本回合和下回合各掉 2；水牢：对方下一回合不能行动', () => {
    const match = newMatch();
    const r1 = round(match, [play(0, { attack: 1, skillUses: [1] })], [play(3, { attack: 1, skillUses: [1] })]);
    assert.deepEqual(r1.damageTaken, [1 * HP, 3 * HP]); // 我被打 1；对方被打 1 + 点火 2
    assert.deepEqual(r1.mana, [10, 7]); // 出牌 3 + 点火 2 / 出牌 3 + 水牢 5
    assert.deepEqual(match.state.players[0].effects, [{ kind: EFFECT.STUN, value: 0, firstRound: 2, lastRound: 2 }]);

    // 第 2 回合：我被「不能行动」，出牌不算；对方再掉 2
    const r2 = round(match, [play(1, { attack: 5 })], []);
    assert.deepEqual(r2.acted, [false, false]);
    assert.deepEqual(r2.damageTaken, [0, 2 * HP]);
    assert.deepEqual(r2.mana, [11, 8]);
    assert.equal(match.state.players[0].slots[1].pointsLeft, 5); // 没行动，不扣原生值
    assert.deepEqual(match.state.players[0].effects, []);
    assert.deepEqual(match.state.players[1].effects, []);
  });

  it('熔炼金水：直接扣对方 3，不看防御', () => {
    const match = newMatch();
    const result = round(match, [play(1, { attack: 1, skillUses: [1] })], [play(0, { defense: 5 })]);
    // 金攻击 1 打火牌防御 5（不克制）扣 0；直接扣血 3
    assert.deepEqual(result.damageTaken, [0, 3 * HP]);
  });

  it('黄土：第 1 回合用，第 3 回合回 5 HP、5 Mana（那回合没出牌也加）', () => {
    const match = newMatch();
    const r1 = round(match, [play(5, { defense: 1, skillUses: [1] })], [play(0, { attack: 5 })]);
    assert.deepEqual(r1.damageTaken, [4 * HP, 0]); // 火人攻击 5 − 黄土防御 1
    assert.deepEqual(r1.mana, [15, 12]); // 黄土出牌 3、技能 0，防御回 3

    round(match, [], []);
    const r3 = round(match, [], []);
    assert.deepEqual(r3.hp, [101 * HP, 100 * HP]); // 96 + 5
    assert.deepEqual(r3.mana, [15 + 1 + 5 + 1, 12 + 1 + 1]);
    assert.deepEqual(match.state.players[0].effects, []);
  });
});

describe('结算：不合法的出牌按「没行动」算', () => {
  /** 只出这一手，看是不是算没行动（没扣 Mana、+1 Mana） */
  const rejected = (plays) => {
    const match = newMatch();
    const result = round(match, plays, []);
    return !result.acted[0] && result.mana[0] === 16;
  };

  it('一张牌同时分了攻击和防御', () => assert.ok(rejected([play(0, { attack: 2, defense: 2 })])));
  it('原生值不够', () => assert.ok(rejected([play(3, { attack: 4 })])));
  it('分了 0 点', () => assert.ok(rejected([play(0)])));
  it('同一张牌出两次', () => assert.ok(rejected([play(0, { attack: 1 }), play(0, { attack: 1 })])));
  it('没有这张牌', () => assert.ok(rejected([play(8, { attack: 1 })])));
  it('超过 3 张', () => assert.ok(rejected([0, 1, 2, 3].map((slot) => play(slot, { attack: 1 })))));
  it('技能一回合超过上限', () => assert.ok(rejected([play(1, { attack: 1, skillUses: [2] })])));
  it('技能比卡种的多', () => assert.ok(rejected([play(1, { attack: 1, skillUses: [0, 1] })])));

  it('Mana 不够（三张牌各用技能）', () => assert.ok(rejected([
    play(3, { attack: 1, skillUses: [1] }),
    play(4, { attack: 1, skillUses: [1] }),
    play(1, { attack: 1, skillUses: [1] }),
  ])));

  it('辅助的属性不相生（火不生木）', () => assert.ok(rejected([play(2, { attack: 3 }), play(0, { attack: 2, support: 1 })])));
  it('辅助点数和主牌不是同一个动作', () => assert.ok(rejected([play(0, { attack: 3 }), play(2, { defense: 2, support: 1 })])));
  it('辅助的是自己', () => assert.ok(rejected([play(0, { attack: 3, support: 1 })])));

  it('checkPlays 和结算的判断一样，合法时给出要扣的 Mana', () => {
    const { state, tables } = newMatch();

    assert.deepEqual(
      checkPlays({ state, seat: 0, plays: [play(3, { attack: 1, skillUses: [1] })], cardTypes: CARD_TYPES, tables }),
      { ok: true, cost: 8 },
    );

    assert.deepEqual(
      checkPlays({ state, seat: 0, plays: [play(0, { attack: 2, defense: 2 })], cardTypes: CARD_TYPES, tables }),
      { ok: false, cost: 0 },
    );
  });
});

describe('结算：出牌加成、组合', () => {
  it('出牌加成每张都加（辅助牌也加），重伤时加的 HP 不生效', () => {
    const tables = tablesWith({
      bonuses: { 1: { hp: 2, mana: 1, attack: 1, defense: 0 }, 3: { hp: 0, mana: 0, attack: 0, defense: 2 } },
    });

    const match = newMatch(tables);
    const result = round(match, [play(0, { attack: 3 }), play(2, { attack: 1, support: 1 })], []);
    // 火人：(3 + 1) × 1.1 = 4.4，加成攻击 +1 → 5.4；枝叶剑（辅助）加成防御 +2，但这回合没被打
    assert.equal(result.details[0].totalAttack, 5.4 * HP);
    assert.equal(result.details[0].totalDefense, 2 * HP);
    assert.deepEqual(result.hp, [102 * HP, 94.6 * HP]);
    assert.deepEqual(result.mana, [15 - 6 + 1, 16]);
  });

  it('技能组合、属性组合：同一回合用了两个技能 / 两个属性的牌用了技能，各触发一次', () => {
    const tables = tablesWith({
      skillCombos: { '1-2': [{ kind: EFFECT.HEAL, value: 1, duration: 0 }] },
      elementCombos: { '1-2': [{ kind: EFFECT.DRAIN_MANA, value: 2, duration: 1 }] },
    });

    const match = newMatch(tables);
    const result = round(match, [play(0, { attack: 1, skillUses: [1] }), play(1, { attack: 1, skillUses: [1] })], []);

    assert.deepEqual(result.combos, [
      { seat: 0, byElement: false, a: 1, b: 2 },
      { seat: 0, byElement: true, a: 1, b: 2 },
    ]);

    // 组合治疗 1；对方掉 Mana 2（16 − 1 + ... 对方没行动：15 − 2 + 1 = 14）
    assert.equal(result.hp[0], 101 * HP);
    assert.equal(result.mana[1], 14);
  });
});

describe('结算：胜负', () => {
  it('对方 HP 归零，我赢', () => {
    const match = newMatch();
    match.state.players[1].hp = 1 * HP;
    const result = round(match, [play(0, { attack: 5 })], []);
    assert.equal(result.outcome, OUTCOME.PLAYER0_WINS);
    assert.equal(match.state.round, 1); // 分出胜负后回合不加
  });

  it('双方同时归零，平局', () => {
    const match = newMatch();
    match.state.players[0].hp = 1 * HP;
    match.state.players[1].hp = 1 * HP;
    const result = round(match, [play(0, { attack: 5 })], [play(0, { attack: 5 })]);
    assert.equal(result.outcome, OUTCOME.DRAW);
  });

  it('打满 30 回合比剩余 HP', () => {
    const match = newMatch();
    match.state.round = 30;
    match.state.players[0].hp = 50 * HP;
    assert.equal(round(match, [], []).outcome, OUTCOME.PLAYER1_WINS);
  });

  it('双方的牌全部打完比剩余 HP，一样就平局', () => {
    const match = newMatch();
    match.state.players.forEach((player) => player.slots.forEach((slot) => { slot.pointsLeft = 0; }));
    assert.equal(round(match, [], []).outcome, OUTCOME.DRAW);
  });

  it('去掉到期效果时和合约一样用最后一个填空位（顺序也一样）', () => {
    const match = newMatch();
    const boost = (value, lastRound) => ({ kind: EFFECT.BOOST_DEFENSE, value, firstRound: 1, lastRound });
    match.state.players[0].effects = [boost(1, 1), boost(2, 5), boost(3, 1), boost(4, 5)];
    round(match, [], []);
    assert.deepEqual(match.state.players[0].effects.map((effect) => effect.value), [4, 2]);
  });

  it('cloneState 是深拷贝：模拟结算不改原来的状态', () => {
    const match = newMatch();
    const copy = cloneState(match.state);
    round({ state: copy, tables: match.tables }, [play(0, { attack: 5, skillUses: [1] })], []);
    assert.equal(match.state.players[0].slots[0].pointsLeft, 5);
    assert.equal(match.state.players[1].effects.length, 0);
    assert.equal(match.state.round, 1);
  });
});

describe('出牌编码', () => {
  it('编码再解开还是一样；不出牌是 0x', () => {
    const plays = [play(0, { attack: 3 }), play(2, { attack: 2, support: 1, skillUses: [1] })];
    assert.deepEqual(decodeMove(encodeMove(plays)), plays);
    assert.equal(encodeMove([]), '0x');
    assert.deepEqual(decodeMove('0x'), []);
  });

  it('格式不对的返回 null（解不开、超过 3 张、超过 5 个技能、不是 hex）', () => {
    assert.equal(decodeMove('0x1234'), null);
    assert.equal(decodeMove(encodeMove([0, 1, 2, 3].map((slot) => play(slot, { attack: 1 })))), null);
    assert.equal(decodeMove(encodeMove([play(0, { attack: 1, skillUses: [0, 0, 0, 0, 0, 1] })])), null);
    assert.equal(decodeMove('hello'), null);
  });

  it('前端格式：support 换成 supportSlot（辅助的是第几张携带的牌）', () => {
    const plays = [play(4, { attack: 3 }), play(2, { attack: 2, support: 1 })];

    assert.deepEqual(toClientPlays(plays), [
      { slot: 4, attack: 3, defense: 0, skillUses: [], supportSlot: null },
      { slot: 2, attack: 2, defense: 0, skillUses: [], supportSlot: 4 },
    ]);
  });
});
