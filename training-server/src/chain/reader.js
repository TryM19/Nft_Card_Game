/**
 * 读链（训练场第 1 步，11-06）：训练局要用的卡种、技能、属性（卡牌合约 v2），和规则数值（对战合约现在用的规则合约）。
 * 只读，不发交易、没有私钥。
 *
 * 读出来的东西叫「快照」：按规则合约现在的配置版本（configVersion）读全部表，整理成训练服务自己用的样子（数字都转成 Number）：
 *   catalog：cardTypes（编号 → 卡种）、cardTypeList（按编号排）、skills（编号 → 名字和说明）、elements（编号 → 名字）
 *   rules：  address、rulesVersion、configVersion、settings（开局 HP、辅助上限）、bonuses（卡种 → 出牌加成）、
 *            skillEffects（技能 → 效果）、skillCombos / elementCombos（「小编号-大编号」→ 效果，只留有效果的）、
 *            counter（「进攻属性-防御属性」→ { attackBonus, defenseCut }）、generation（「辅助属性-主牌属性」→ 每点加几成），
 *            两张表只留有值的格子
 *   battleAddress、timeoutLimit（连续超时几回合判负）、loadedAt（读的时间，毫秒）
 *
 * 训练局开局时记下当时的快照，整局都按它算（和真对局一样：改数值只影响之后新开的局）。
 * 快照缓存 cacheMs 毫秒（默认 1 分钟），读失败的不缓存，下次重读。
 * 只认规则合约 v2、v3（v3 在 v2 上只加了三种效果，JS 结算照 v3 写，对 v2 的配置算出来也一样）；
 * 别的版本不让开局（docs/训练场-进度.md 第 2 节第 1 条）。
 */
import { readFileSync } from 'node:fs';

import { createPublicClient, defineChain, getAddress, http } from 'viem';

import { TrainingError } from '../errors.js';

// 训练服务认得的规则合约版本
export const SUPPORTED_RULES_VERSIONS = [2, 3];

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

/** 读 abi/ 下的一个 ABI 文件（从 web3/artifacts 复制出来的，只留 abi） */
const loadAbi = (name) => JSON.parse(readFileSync(new URL(`./abi/${name}`, import.meta.url), 'utf8'));

const cardsAbi = loadAbi('AvaxGodsCardsV2.abi.json');
const battleAbi = loadAbi('CardBattle.abi.json');
const rulesAbi = loadAbi('BattleRulesV3.abi.json');

/** 合约里的一个效果 → { kind, value, duration }（都是 Number） */
const toEffect = (effect) => ({
  kind: Number(effect.kind),
  value: Number(effect.value),
  duration: Number(effect.duration),
});

/** 卡牌合约的卡种 → 训练服务用的样子（编号从 1 开始；和游戏前端 chain/data.js 的 toCardType 一样的字段） */
const toCardType = (card, index) => ({
  id: index + 1,
  name: card.name,
  elementId: Number(card.elementId),
  nativePoints: Number(card.nativePoints),
  extraPlayCost: Number(card.extraPlayCost),
  manaFormulaId: Number(card.manaFormulaId),
  skills: card.skills.map((skill) => ({
    skillId: Number(skill.skillId),
    uses: Number(skill.uses),
    perRoundLimit: Number(skill.perRoundLimit),
    manaCost: Number(skill.manaCost),
    manaRestore: Number(skill.manaRestore),
  })),
  metadataCID: card.metadataCID,
  mintable: card.mintable,
  playable: card.playable,
});

/**
 * 克制表、相生表（合约按 n × n 排成一维数组，第 a 行第 b 列的下标是 (a − 1) × n + (b − 1)）→ 两张只留有值格子的表：
 * counter[「a-b」] = { attackBonus, defenseCut }，generation[「a-b」] = 每点加几成
 */
const toElementTables = ([n, attackBonus, defenseCut, generationTable]) => {
  const size = Number(n);
  const counter = {};
  const generation = {};

  for (let a = 1; a <= size; a += 1) {
    for (let b = 1; b <= size; b += 1) {
      const index = (a - 1) * size + (b - 1);

      if (attackBonus[index] || defenseCut[index]) {
        counter[`${a}-${b}`] = { attackBonus: Number(attackBonus[index]), defenseCut: Number(defenseCut[index]) };
      }

      if (generationTable[index]) generation[`${a}-${b}`] = Number(generationTable[index]);
    }
  }

  return { counter, generation };
};

/** 属性组合（合约按 n × n 排，只填 a < b 的格子）→ elementCombos[「a-b」] = 效果列表，只留有效果的 */
const toElementCombos = ([n, effects]) => {
  const size = Number(n);
  const combos = {};

  for (let a = 1; a <= size; a += 1) {
    for (let b = a + 1; b <= size; b += 1) {
      const list = effects[(a - 1) * size + (b - 1)];
      if (list.length) combos[`${a}-${b}`] = list.map(toEffect);
    }
  }

  return combos;
};

/**
 * 创建读链的对象，返回 { getSnapshot, loadSnapshot }。
 *   rpcUrl、chainId：读哪条链；cardsAddress：卡牌合约地址；cacheMs：快照缓存多久；
 *   client：测试时传假的（只要有 readContract），不传就按 rpcUrl 连真的
 */
export const createChainReader = ({ rpcUrl, chainId, cardsAddress, cacheMs = 60_000, client } = {}) => {
  const publicClient = client ?? createPublicClient({
    chain: defineChain({
      id: chainId,
      name: `chain-${chainId}`,
      nativeCurrency: { name: '02', symbol: '02', decimals: 18 },
      rpcUrls: { default: { http: [rpcUrl] } },
    }),
    transport: http(rpcUrl),
  });

  let cache = null; // { at（毫秒）, promise }

  /** 读合约的一个只读函数 */
  const read = (address, abi, functionName, args = []) => (
    publicClient.readContract({ address, abi, functionName, args })
  );

  /** 读卡牌合约的目录：对战合约地址、全部卡种、技能、属性 */
  const loadCatalog = async (cards) => {
    const [battleAddress, cardTypes, skills, elements] = await Promise.all([
      read(cards, cardsAbi, 'battleContract'),
      read(cards, cardsAbi, 'getAllCardTypes'),
      read(cards, cardsAbi, 'getAllSkills'),
      read(cards, cardsAbi, 'getAllElements'),
    ]);

    const cardTypeList = cardTypes.map(toCardType);

    return {
      battleAddress,
      catalog: {
        cardTypeList,
        cardTypes: Object.fromEntries(cardTypeList.map((card) => [card.id, card])),
        skills: Object.fromEntries(
          skills.map((skill, i) => [i + 1, { id: i + 1, name: skill.name, description: skill.description }]),
        ),
        elements: Object.fromEntries(elements.map((name, i) => [i + 1, name])),
      },
    };
  };

  /** 规则合约的版本：v2 起有 RULES_VERSION()，v1 没有这个函数（调用失败）就是 1 */
  const rulesVersionOf = (rules) => read(rules, rulesAbi, 'RULES_VERSION').then(Number, () => 1);

  /**
   * 读规则合约在配置版本 version 时的全部表：规则设置、每个卡种的出牌加成、每个技能的效果、技能组合、克制表、相生表、属性组合。
   * cardIds、skillIds 是要读的卡种、技能编号
   */
  const loadRulesTables = async (rules, version, cardIds, skillIds) => {
    const [settings, tables, elementCombos, comboPairs, bonuses, skillEffects] = await Promise.all([
      read(rules, rulesAbi, 'getSettingsAt', [version]),
      read(rules, rulesAbi, 'getElementTablesAt', [version]),
      read(rules, rulesAbi, 'getElementCombosAt', [version]),
      read(rules, rulesAbi, 'getComboPairs'),
      Promise.all(cardIds.map((id) => read(rules, rulesAbi, 'getCardBonusAt', [BigInt(id), version]))),
      Promise.all(skillIds.map((id) => read(rules, rulesAbi, 'getSkillEffectsAt', [id, version]))),
    ]);

    const comboEffects = await Promise.all(
      comboPairs.map((pair) => read(rules, rulesAbi, 'getComboEffectsAt', [pair.skillA, pair.skillB, version])),
    );

    // 技能组合：getComboPairs 里较小的编号在前；取消了的组合效果是空的，不留
    const skillCombos = {};

    comboPairs.forEach((pair, i) => {
      if (comboEffects[i].length) {
        skillCombos[`${Number(pair.skillA)}-${Number(pair.skillB)}`] = comboEffects[i].map(toEffect);
      }
    });

    return {
      settings: {
        startHp: Number(settings.startHp),
        supportMax: Number(settings.supportMax),
        supportTotalMax: Number(settings.supportTotalMax),
      },
      bonuses: Object.fromEntries(cardIds.map((id, i) => [id, {
        hp: Number(bonuses[i].hp),
        mana: Number(bonuses[i].mana),
        attack: Number(bonuses[i].attack),
        defense: Number(bonuses[i].defense),
      }])),
      skillEffects: Object.fromEntries(skillIds.map((id, i) => [id, skillEffects[i].map(toEffect)])),
      skillCombos,
      ...toElementTables(tables),
      elementCombos: toElementCombos(elementCombos),
    };
  };

  /** 读一次完整的快照（不看缓存）。卡牌合约没登记对战合约、对战合约没设规则合约、规则合约版本不认识时抛 503 */
  const loadSnapshot = async () => {
    const cards = getAddress(cardsAddress);
    const { battleAddress, catalog } = await loadCatalog(cards);
    if (battleAddress === ZERO_ADDRESS) throw new TrainingError('卡牌合约还没登记对战合约，训练场开不了', 503);

    const [rulesAddress, timeoutLimit] = await Promise.all([
      read(battleAddress, battleAbi, 'rules'),
      read(battleAddress, battleAbi, 'timeoutLimit'),
    ]);

    if (rulesAddress === ZERO_ADDRESS) throw new TrainingError('对战合约还没设置规则合约，训练场开不了', 503);

    const rulesVersion = await rulesVersionOf(rulesAddress);

    if (!SUPPORTED_RULES_VERSIONS.includes(rulesVersion)) {
      throw new TrainingError(`训练场只认规则合约 v2、v3，链上现在用的是 v${rulesVersion}，要先更新训练服务`, 503);
    }

    const configVersion = await read(rulesAddress, rulesAbi, 'configVersion');
    const cardIds = catalog.cardTypeList.map((card) => card.id);
    const skillIds = Object.keys(catalog.skills).map(Number);
    const tables = await loadRulesTables(rulesAddress, configVersion, cardIds, skillIds);

    return {
      loadedAt: Date.now(),
      cardsAddress: cards,
      battleAddress,
      timeoutLimit: Number(timeoutLimit),
      catalog,
      rules: {
        address: rulesAddress,
        rulesVersion,
        configVersion: Number(configVersion),
        ...tables,
      },
    };
  };

  /** 取快照：cacheMs 毫秒内读过的直接用（同时来的请求共用一次读）；读失败的不缓存 */
  const getSnapshot = () => {
    if (cache && Date.now() - cache.at < cacheMs) return cache.promise;
    const entry = { at: Date.now(), promise: loadSnapshot() };
    cache = entry;

    entry.promise.catch(() => {
      if (cache === entry) cache = null;
    });

    return entry.promise;
  };

  return { getSnapshot, loadSnapshot };
};
