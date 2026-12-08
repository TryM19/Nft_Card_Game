/**
 * 测试用的规则数值（训练场第 2 步，11-06）：照 11-06 真链上的样子（规则合约 v3、配置版本 8，读链结果见第 1 步的记录）。
 * 6 个卡种：#1 火人（火）、#2 熔炼金水（金）、#3 枝叶剑（木）、#4 水牢（水）、#5 星火（火）、#6 黄土（土）；
 * 属性 1 火、2 金、3 木、4 水、5 土；克制、相生各 5 格（攻击 +20%、防御 −15%；相生每点 10%）。
 */
import { createRuleTables } from '../src/rules/engine.js';

/** 一个卡种（只填结算要用的字段） */
const card = (id, name, elementId, nativePoints, skill) => ({
  id,
  name,
  elementId,
  nativePoints,
  extraPlayCost: 0,
  manaFormulaId: 0,
  skills: [skill],
  playable: true,
});

export const CARD_TYPES = {
  1: card(1, '火人', 1, 5, { skillId: 1, uses: 3, perRoundLimit: 0, manaCost: 2, manaRestore: 0 }),
  2: card(2, '熔炼金水', 2, 5, { skillId: 2, uses: 3, perRoundLimit: 1, manaCost: 2, manaRestore: 0 }),
  3: card(3, '枝叶剑', 3, 5, { skillId: 3, uses: 5, perRoundLimit: 1, manaCost: 1, manaRestore: 0 }),
  4: card(4, '水牢', 4, 3, { skillId: 4, uses: 2, perRoundLimit: 1, manaCost: 5, manaRestore: 0 }),
  5: card(5, '星火', 1, 5, { skillId: 5, uses: 3, perRoundLimit: 1, manaCost: 3, manaRestore: 0 }),
  6: card(6, '黄土', 5, 1, { skillId: 6, uses: 1, perRoundLimit: 1, manaCost: 0, manaRestore: 0 }),
};

const COUNTER = { attackBonus: 20, defenseCut: 15 };

export const RULES = {
  rulesVersion: 3,
  configVersion: 8,
  settings: { startHp: 100, supportMax: 10, supportTotalMax: 13 },
  bonuses: {},
  skillEffects: {
    1: [{ kind: 2, value: 2, duration: 2 }],
    2: [{ kind: 11, value: 3, duration: 0 }],
    3: [{ kind: 11, value: 2, duration: 0 }],
    4: [{ kind: 6, value: 0, duration: 1 }],
    5: [{ kind: 2, value: 3, duration: 2 }],
    6: [{ kind: 12, value: 5, duration: 2 }, { kind: 13, value: 5, duration: 2 }],
  },
  skillCombos: {},
  counter: { '1-2': COUNTER, '2-3': COUNTER, '3-5': COUNTER, '4-1': COUNTER, '5-4': COUNTER },
  generation: { '1-5': 10, '2-4': 10, '3-1': 10, '4-3': 10, '5-2': 10 },
  elementCombos: {},
};

/** 按上面的数值建这局的规则查法；overrides 可以换掉 RULES 里的字段（测出牌加成、组合等） */
export const tablesWith = (overrides = {}) => createRuleTables({ ...RULES, ...overrides });

/** 一张合约格式的出牌：攻 / 防点数、辅助第几张（0 = 不是辅助）、技能次数 */
export const play = (
  slot,
  { attack = 0, defense = 0, support = 0, skillUses = [] } = {},
) => ({ slot, attack, defense, support, skillUses });
