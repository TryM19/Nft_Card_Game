/**
 * 测试用的假链（训练场第 1 步，11-06）：实现 readContract，按函数名返回写死的数据，不需要真节点。
 * 数据照真链 11-06 的样子缩小：5 个属性（火金木水土）、3 个卡种、3 个技能、克制表和相生表各两格、一个技能组合。
 * 改 fake.data 里的字段可以模拟别的情况（规则合约版本、没登记对战合约等）；fake.calls 记下读了几次。
 */

export const CARDS = '0x00000000000000000000000000000000000000c1';
export const BATTLE = '0x00000000000000000000000000000000000000b1';
export const RULES = '0x00000000000000000000000000000000000000a1';

/** 合约里的一个卡种（字段和 getAllCardTypes 返回的一样，数字是 bigint / number 混着，和 viem 读出来的一样） */
const cardType = (name, elementId, nativePoints, skills, playable = true) => ({
  name,
  elementId,
  nativePoints,
  extraPlayCost: 0,
  manaFormulaId: 0,
  manaFormulaParams: [],
  skills,
  maxSupply: 10000n,
  metadataCID: `cid-${name}`,
  mintable: true,
  playable,
  createdAt: 1n,
});

/** 创建一条假链，返回 { readContract, data, calls } */
export const createFakeChain = () => {
  const n = 5;
  const table = () => new Array(n * n).fill(0);
  const attackBonus = table();
  const defenseCut = table();
  const generation = table();
  const elementCombos = new Array(n * n).fill(null).map(() => []);

  // 水(4)克火(1)：攻击 +20%、防御 −15%；火(1)克金(2)
  attackBonus[(4 - 1) * n + (1 - 1)] = 20;
  defenseCut[(4 - 1) * n + (1 - 1)] = 15;
  attackBonus[(1 - 1) * n + (2 - 1)] = 20;
  defenseCut[(1 - 1) * n + (2 - 1)] = 15;
  // 木(3)生火(1)、火(1)生土(5)：每点 10%
  generation[(3 - 1) * n + (1 - 1)] = 10;
  generation[(1 - 1) * n + (5 - 1)] = 10;
  // 火(1) + 木(3) 的属性组合：治疗 2
  elementCombos[(1 - 1) * n + (3 - 1)] = [{ kind: 1, value: 2, duration: 0 }];

  const data = {
    battleContract: BATTLE,
    cardTypes: [
      cardType('火人', 1, 5, [{ skillId: 1, uses: 3, perRoundLimit: 0, manaCost: 2, manaRestore: 0 }]),
      cardType('枝叶剑', 3, 5, [{ skillId: 2, uses: 5, perRoundLimit: 1, manaCost: 1, manaRestore: 0 }]),
      cardType('停用卡', 2, 3, [], false),
    ],
    skills: [
      { name: '点火', description: '持续掉血' },
      { name: '枝叶剑', description: '直接扣血' },
      { name: '没用的技能', description: '' },
    ],
    elements: ['火', '金', '木', '水', '土'],
    rules: RULES,
    timeoutLimit: 3,
    rulesVersion: 3, // null = 没有 RULES_VERSION 函数（v1）
    configVersion: 8n,
    settings: { startHp: 100, supportMax: 10, supportTotalMax: 13 },
    tables: [BigInt(n), attackBonus, defenseCut, generation],
    elementCombos: [BigInt(n), elementCombos],
    comboPairs: [{ skillA: 1, skillB: 2 }, { skillA: 1, skillB: 3 }],
    comboEffects: { '1-2': [{ kind: 7, value: 1, duration: 1 }], '1-3': [] },
    bonuses: { 1: { hp: 0, mana: 0, attack: 0, defense: 0 }, 2: { hp: 1, mana: -1, attack: 0, defense: 2 } },
    skillEffects: { 1: [{ kind: 2, value: 2, duration: 2 }], 2: [{ kind: 11, value: 2, duration: 0 }], 3: [] },
  };

  const calls = {};

  /** 记一次调用，按函数名返回 data 里的值 */
  const readContract = async ({ functionName, args = [], address }) => {
    calls[functionName] = (calls[functionName] ?? 0) + 1;

    switch (functionName) {
      case 'battleContract': return data.battleContract;
      case 'getAllCardTypes': return data.cardTypes;
      case 'getAllSkills': return data.skills;
      case 'getAllElements': return data.elements;
      case 'rules': return data.rules;
      case 'timeoutLimit': return data.timeoutLimit;
      case 'RULES_VERSION':
        if (data.rulesVersion === null) throw new Error('execution reverted（测试：v1 没有这个函数）');
        return data.rulesVersion;
      case 'configVersion': return data.configVersion;
      case 'getSettingsAt': return data.settings;
      case 'getElementTablesAt': return data.tables;
      case 'getElementCombosAt': return data.elementCombos;
      case 'getComboPairs': return data.comboPairs;
      case 'getComboEffectsAt': return data.comboEffects[`${args[0]}-${args[1]}`] ?? [];
      case 'getCardBonusAt': return data.bonuses[Number(args[0])] ?? { hp: 0, mana: 0, attack: 0, defense: 0 };
      case 'getSkillEffectsAt': return data.skillEffects[Number(args[0])] ?? [];
      default: throw new Error(`假链没有 ${functionName}（${address}）`);
    }
  };

  return { readContract, data, calls };
};
