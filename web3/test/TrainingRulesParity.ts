import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { network } from 'hardhat';
import { parseEventLogs } from 'viem';

// 训练服务（training-server/）的读链和 JS 结算：这个测试就是拿它们和真合约对拍
import { createChainReader } from '../../training-server/src/chain/reader.js';
import { createRuleTables, resolveRound, startMatch } from '../../training-server/src/rules/engine.js';
import { encodeMove } from '../../training-server/src/rules/move.js';

//* 训练场第 3 步（11-06）：训练服务照规则合约 v3 用 JS 写的结算，和真的 BattleRulesV3 随机对拍。
//  部署真的卡牌合约 v2、对战合约、规则合约 v3；规则合约的「对战合约」设成测试账户 battleSigner，由它直接调 startMatch / resolveRound。
//  配置比真链丰富：15 个技能覆盖全部 13 种效果，有出牌加成、技能组合、属性组合、非默认的开局 HP 和辅助上限。
//  训练服务的读链（createChainReader）读这些配置，JS 结算按读到的算；每回合比较合约的事件（RoundResolved、RoundDetail、
//  ComboTriggered）和 getMatchState，跟 JS 的结果、状态逐个字段一样才算过。出牌随机：大部分像样，一部分故意乱出（不合法）。

const SEED = 20261106; // 随机数种子：失败时能原样重现
const MATCHES = 200;

type Effect = { kind: number; value: number; duration: number };
type Play = { slot: number; attack: number; defense: number; support: number; skillUses: number[] };
type Deck = readonly [bigint, bigint, bigint, bigint, bigint, bigint, bigint, bigint];

const ELEMENTS = ['火', '金', '木', '水', '土'];

/** 一个效果（kind 见 BattleRulesV3 的 EffectKind） */
const fx = (kind: number, value: number, duration: number): Effect => ({ kind, value, duration });

// 技能：前 6 个和真链一样，后面 9 个补齐其余效果（编号 = 下标 + 1）
const SKILLS: [string, Effect[]][] = [
  ['点火', [fx(2, 2, 2)]],
  ['熔炼金水', [fx(11, 3, 0)]],
  ['枝叶剑', [fx(11, 2, 0)]],
  ['水牢', [fx(6, 0, 1)]],
  ['星火', [fx(2, 3, 2)]],
  ['黄土', [fx(12, 5, 2), fx(13, 5, 2)]],
  ['治疗', [fx(1, 3, 0)]],
  ['重伤', [fx(3, 0, 2)]],
  ['削攻', [fx(4, 2, 2)]],
  ['削防', [fx(5, 2, 1)]],
  ['扣魔', [fx(7, 2, 2)]],
  ['加攻', [fx(8, 2, 2)]],
  ['加防', [fx(9, 3, 1)]],
  ['回魔', [fx(10, 2, 0)]],
  ['混合', [fx(2, 1, 3), fx(1, 1, 0), fx(11, 1, 0)]],
];

/** 卡种的一个技能：编号、一局几次、每回合上限（0 = 不限）、每次 Mana、回 Mana 点数 */
const skill = (skillId: number, uses: number, perRoundLimit: number, manaCost: number, manaRestore: number) => (
  { skillId, uses, perRoundLimit, manaCost, manaRestore }
);

// 卡种：前 6 个和真链一样，后面 5 个带两个技能、额外出牌消耗、回 Mana 技能
const CARD_TYPES = [
  { name: '火人', elementId: 1, nativePoints: 5, extraPlayCost: 0, skills: [skill(1, 3, 0, 2, 0)] },
  { name: '熔炼金水', elementId: 2, nativePoints: 5, extraPlayCost: 0, skills: [skill(2, 3, 1, 2, 0)] },
  { name: '枝叶剑', elementId: 3, nativePoints: 5, extraPlayCost: 0, skills: [skill(3, 5, 1, 1, 0)] },
  { name: '水牢', elementId: 4, nativePoints: 3, extraPlayCost: 0, skills: [skill(4, 2, 1, 5, 0)] },
  { name: '星火', elementId: 1, nativePoints: 5, extraPlayCost: 0, skills: [skill(5, 3, 1, 3, 0)] },
  { name: '黄土', elementId: 5, nativePoints: 1, extraPlayCost: 0, skills: [skill(6, 1, 1, 0, 0)] },
  {
    name: '药师',
    elementId: 3,
    nativePoints: 4,
    extraPlayCost: 1,
    skills: [skill(7, 2, 1, 2, 0), skill(14, 3, 0, 0, 2)],
  },
  {
    name: '毒蛛',
    elementId: 4,
    nativePoints: 6,
    extraPlayCost: 0,
    skills: [skill(8, 2, 1, 3, 0), skill(11, 3, 2, 1, 0)],
  },
  {
    name: '盾卫',
    elementId: 2,
    nativePoints: 7,
    extraPlayCost: 0,
    skills: [skill(13, 3, 1, 1, 1), skill(10, 2, 1, 2, 0)],
  },
  {
    name: '狂战',
    elementId: 1,
    nativePoints: 8,
    extraPlayCost: 2,
    skills: [skill(12, 2, 0, 2, 0), skill(9, 2, 1, 2, 0)],
  },
  {
    name: '巫灵',
    elementId: 5,
    nativePoints: 4,
    extraPlayCost: 0,
    skills: [skill(15, 3, 0, 1, 1), skill(6, 1, 1, 0, 0)],
  },
];

const COUNTERS = [
  { attacker: 1, defender: 2, attackBonus: 20, defenseCut: 15 },
  { attacker: 2, defender: 3, attackBonus: 20, defenseCut: 15 },
  { attacker: 3, defender: 5, attackBonus: 20, defenseCut: 15 },
  { attacker: 4, defender: 1, attackBonus: 20, defenseCut: 15 },
  { attacker: 5, defender: 4, attackBonus: 20, defenseCut: 15 },
  { attacker: 2, defender: 1, attackBonus: 10, defenseCut: 5 },
  { attacker: 3, defender: 4, attackBonus: 35, defenseCut: 25 },
];

const GENERATIONS = [
  { supporter: 1, target: 5, perPoint: 10 },
  { supporter: 2, target: 4, perPoint: 10 },
  { supporter: 3, target: 1, perPoint: 10 },
  { supporter: 4, target: 3, perPoint: 10 },
  { supporter: 5, target: 2, perPoint: 10 },
  { supporter: 5, target: 1, perPoint: 7 },
];

const BONUSES: [number, { hp: number; mana: number; attack: number; defense: number }][] = [
  [7, { hp: 1, mana: 1, attack: 0, defense: 1 }],
  [9, { hp: 0, mana: 0, attack: 0, defense: 1 }],
  [10, { hp: -1, mana: -2, attack: 2, defense: 0 }],
];

const SKILL_COMBOS: [number, number, Effect[]][] = [
  [1, 7, [fx(1, 2, 0)]],
  [12, 9, [fx(7, 1, 1)]],
  [2, 3, [fx(11, 1, 0)]],
  [8, 11, [fx(4, 1, 1)]],
];

const ELEMENT_COMBOS: [number, number, Effect[]][] = [
  [1, 3, [fx(8, 1, 1)]],
  [2, 4, [fx(1, 1, 0)]],
  [4, 5, [fx(5, 1, 1)]],
  [1, 5, [fx(10, 1, 0)]],
];

/** 可复现的随机数（mulberry32），返回 [0, 1) */
const randomFrom = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const rand = randomFrom(SEED);

/** lo ~ hi 之间的随机整数（都含） */
const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));

/** 从列表里随机挑一个 */
const pick = <T>(list: T[]): T => list[Math.floor(rand() * list.length)];

/** 随机 8 张卡（卡种编号可以重复） */
const randomDeck = () => Array.from({ length: 8 }, () => int(1, CARD_TYPES.length));

/** 8 张卡 → 合约要的 uint256[8] */
const toDeck = (deck: number[]) => deck.map(BigInt) as unknown as Deck;

/**
 * 随机出一手牌（合约格式）。12% 不出；大部分「像样」（挑有原生值的牌、点数不超、辅助的点数跟主牌同一个动作）；
 * 两成「乱出」（可能越界、重复、0 点、攻防都分、技能次数超、辅助自己），用来测不合法的出牌两边都算「没行动」
 */
const randomPlays = (state: any, seat: number, cardTypes: any): Play[] => {
  if (rand() < 0.12) return [];
  const player = state.players[seat];
  const chaotic = rand() < 0.2;
  const usable = player.slots.map((_: unknown, i: number) => i).filter((i: number) => player.slots[i].pointsLeft > 0);
  const count = chaotic ? int(1, 4) : int(1, 3);

  // 先挑牌
  const slots: number[] = [];

  for (let i = 0; i < count; i += 1) {
    if (chaotic) {
      slots.push(int(0, 8));
      continue;
    }

    const pool = usable.filter((slot: number) => !slots.includes(slot));
    if (pool.length === 0) break;
    slots.push(pick(pool));
  }

  if (slots.length === 0) return [];

  // 再分点数、选技能
  const plays = slots.map((slot) => {
    const cardSlot = player.slots[slot];
    const left = cardSlot ? cardSlot.pointsLeft : 3;
    const points = chaotic ? int(0, left + 1) : int(1, Math.max(1, left));
    const attack = rand() < 0.55;
    const both = chaotic && rand() < 0.2;
    const skillCount = cardSlot ? cardTypes[cardSlot.cardId].skills.length : 1;

    const skillUses = Array.from({ length: chaotic ? int(0, skillCount + 1) : skillCount }, () => {
      if (rand() >= (chaotic ? 0.5 : 0.35)) return 0;
      return chaotic ? int(1, 3) : 1;
    });

    return { slot, attack: attack || both ? points : 0, defense: !attack || both ? points : 0, support: 0, skillUses };
  });

  // 最后随机挑几张当辅助
  plays.forEach((play, j) => {
    if (plays.length < 2 || rand() >= (chaotic ? 0.4 : 0.3)) return;
    let target = int(0, plays.length - 1);
    if (!chaotic && target === j) target = (j + 1) % plays.length;
    play.support = target + 1;
    if (chaotic) return;
    const points = play.attack + play.defense;
    const mainAttacks = plays[target].attack > 0;
    play.attack = mainAttacks ? points : 0;
    play.defense = mainAttacks ? 0 : points;
  });

  return plays;
};

/** bigint 数组 → number 数组 */
const nums = (list: readonly (bigint | number)[]) => list.map(Number);

/** 合约的 getMatchState → 和 JS 状态一样的样子（数字都转成 number，去掉 started） */
const normalizeState = (raw: any) => ({
  configVersion: Number(raw.configVersion),
  round: Number(raw.round),
  players: raw.players.map((player: any) => ({
    hp: Number(player.hp),
    mana: Number(player.mana),
    slots: player.slots.map((slot: any) => ({
      cardId: Number(slot.cardId),
      pointsLeft: Number(slot.pointsLeft),
      usesLeft: nums(slot.usesLeft),
    })),
    effects: player.effects.map((effect: any) => ({
      kind: Number(effect.kind),
      value: Number(effect.value),
      firstRound: Number(effect.firstRound),
      lastRound: Number(effect.lastRound),
    })),
  })),
});

/** 合约一回合的事件 → 和 JS 结算结果一样的样子 */
const normalizeEvents = (events: any[]) => {
  const resolved = events.find((event) => event.eventName === 'RoundResolved').args;

  const details = events.filter((event) => event.eventName === 'RoundDetail').map(({ args: { detail } }) => ({
    seat: Number(detail.seat),
    attack: nums(detail.attack),
    defense: nums(detail.defense),
    multiplier: nums(detail.multiplier),
    counter: nums(detail.counter),
    countered: nums(detail.countered),
    totalAttack: Number(detail.totalAttack),
    totalDefense: Number(detail.totalDefense),
  }));

  const combos = events.filter((event) => event.eventName === 'ComboTriggered').map(({ args }) => ({
    seat: Number(args.seat),
    byElement: args.byElement,
    a: Number(args.a),
    b: Number(args.b),
  }));

  return {
    round: Number(resolved.round),
    acted: [...resolved.acted],
    damageTaken: nums(resolved.damageTaken),
    hp: nums(resolved.hp),
    mana: nums(resolved.mana),
    outcome: Number(resolved.outcome),
    details,
    combos,
  };
};

describe('训练服务的 JS 结算和规则合约 v3 对拍', async function () {
  const { viem } = await network.create();
  const publicClient = await viem.getPublicClient();
  const [admin, battleSigner] = await viem.getWalletClients();

  // 部署三个合约，登记好（规则合约的「对战合约」是 battleSigner，测试直接用它结算）
  const cards = await viem.deployContract('AvaxGodsCardsV2', [admin.account.address]);
  const battle = await viem.deployContract('CardBattle', [cards.address]);
  const rules = await viem.deployContract('BattleRulesV3', [cards.address, battleSigner.account.address]);
  await cards.write.setBattleContract([battle.address]);
  await battle.write.setRules([rules.address]);

  // 卡牌合约：属性、技能、卡种
  for (const name of ELEMENTS) await cards.write.addElement([name]);
  for (const [name] of SKILLS) await cards.write.addSkill([name, `${name}的说明`]);

  for (const card of CARD_TYPES) {
    await cards.write.createCardType([{
      ...card,
      manaFormulaId: 0,
      manaFormulaParams: [],
      maxSupply: 1000n,
      metadataCID: `cid-${card.name}`,
    }]);
  }

  // 规则合约：规则设置、技能效果、克制表、相生表、出牌加成、技能组合、属性组合
  await rules.write.setSettings([{ startHp: 40, supportMax: 6, supportTotalMax: 9 }]);
  for (let i = 0; i < SKILLS.length; i += 1) await rules.write.setSkillEffects([i + 1, SKILLS[i][1]]);
  await rules.write.setCounters([COUNTERS]);
  await rules.write.setGenerations([GENERATIONS]);
  for (const [cardId, bonus] of BONUSES) await rules.write.setCardBonus([BigInt(cardId), bonus]);
  for (const [a, b, effects] of SKILL_COMBOS) await rules.write.setComboEffects([a, b, effects]);
  for (const [a, b, effects] of ELEMENT_COMBOS) await rules.write.setElementComboEffects([a, b, effects]);

  it('训练服务读到的配置和合约里的一样', async function () {
    const snapshot = await createChainReader({ cardsAddress: cards.address, client: publicClient, cacheMs: 0 })
      .loadSnapshot();

    assert.equal(snapshot.rules.rulesVersion, 3);
    assert.equal(snapshot.rules.configVersion, Number(await rules.read.configVersion()));
    assert.deepEqual(snapshot.rules.settings, { startHp: 40, supportMax: 6, supportTotalMax: 9 });
    assert.equal(snapshot.catalog.cardTypeList.length, CARD_TYPES.length);
    assert.equal(Object.keys(snapshot.rules.skillCombos).length, SKILL_COMBOS.length);
    assert.equal(Object.keys(snapshot.rules.elementCombos).length, ELEMENT_COMBOS.length);
  });

  it(`随机打 ${MATCHES} 局，每回合合约和 JS 算出来的结果、状态都一样`, async function () {
    const snapshot = await createChainReader({ cardsAddress: cards.address, client: publicClient, cacheMs: 0 })
      .loadSnapshot();

    const tables = createRuleTables(snapshot.rules);
    const cardTypes = snapshot.catalog.cardTypes;
    const stats = { rounds: 0, acted: 0, supports: 0, combos: 0, outcomes: [0, 0, 0, 0], skills: new Set<number>() };

    for (let m = 1; m <= MATCHES; m += 1) {
      const matchId = BigInt(m);
      const deck0 = randomDeck();
      const deck1 = randomDeck();
      await rules.write.startMatch([matchId, toDeck(deck0), toDeck(deck1)], { account: battleSigner.account });
      const state = startMatch({ deck0, deck1, cardTypes, tables });
      assert.deepEqual(normalizeState(await rules.read.getMatchState([matchId])), state, `第 ${m} 局开局的状态不一样`);

      for (;;) {
        const plays = [randomPlays(state, 0, cardTypes), randomPlays(state, 1, cardTypes)];
        const where = `第 ${m} 局第 ${state.round} 回合，出牌 ${JSON.stringify(plays)}`;

        const hash = await rules.write.resolveRound(
          [matchId, encodeMove(plays[0]), encodeMove(plays[1])],
          { account: battleSigner.account },
        );

        const receipt = await publicClient.waitForTransactionReceipt({ hash });
        const chain = normalizeEvents(parseEventLogs({ abi: rules.abi, logs: receipt.logs }));
        const js = resolveRound({ state, plays, cardTypes, tables });

        assert.deepEqual(chain, js, `${where}：结算结果不一样`);
        assert.deepEqual(normalizeState(await rules.read.getMatchState([matchId])), state, `${where}：结算后的状态不一样`);

        // 记一下覆盖到了什么（行动了的那方用了哪些技能、有没有辅助、触发了几个组合）
        stats.rounds += 1;
        stats.combos += js.combos.length;

        plays.forEach((list, seat) => {
          if (!js.acted[seat]) return;
          stats.acted += 1;

          list.forEach((play) => {
            if (play.support) stats.supports += 1;
            const cardType = cardTypes[state.players[seat].slots[play.slot].cardId];
            play.skillUses.forEach((uses, k) => uses && stats.skills.add(cardType.skills[k].skillId));
          });
        });

        if (js.outcome !== 0) {
          stats.outcomes[js.outcome] += 1;
          break;
        }
      }
    }

    console.log(`    对拍：${MATCHES} 局 ${stats.rounds} 回合，行动了 ${stats.acted} 次，辅助 ${stats.supports} 张，`
      + `组合 ${stats.combos} 次，用到的技能 ${stats.skills.size} / ${SKILLS.length}，`
      + `结果（玩家 0 胜 / 玩家 1 胜 / 平局）${stats.outcomes.slice(1).join(' / ')}`);

    // 覆盖面：每个技能（也就是全部 13 种效果）都在合法的出牌里用到过，辅助、组合都出现过
    assert.equal(stats.skills.size, SKILLS.length);
    assert.ok(stats.supports > 0);
    assert.ok(stats.combos > 0);
  });
});
