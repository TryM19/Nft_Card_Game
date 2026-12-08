/**
 * 读卡牌合约的全部数据（链改造阶段 D）：管理员、继任者、转让开关、属性、技能、玩家、卡种（含已发行数量）。
 * 对战改造（10-26）起读卡牌合约 v2：卡种多了对战数值（额外出牌消耗、回复公式、每个技能的次数 / 每回合上限 /
 * Mana 消耗 / 回 Mana 点数），还顺着读对战合约（规则合约地址、超时上限、对局数、最新 50 局、每个玩家所在的对局）
 * 和规则合约（配置版本、三张表、进行中对局的 HP / Mana）。
 * 五行玩法第 2 步（11-02）起还读规则合约 v2 新加的规则设置、克制表、相生表、属性组合；v2 的 HP 按万分之一记，这里换算回来。
 * 三项调整第 4 步（11-03）起还读卡池合约（配置了卡池地址时）：领取上限、每个卡种的库存和一共被领走几张。
 * 直接连读链 RPC，不需要钱包；发完交易调 refresh() 重新读。
 */
import { useCallback, useEffect, useState } from 'react';

import { battleContractAt, cardsContract, poolContract, publicClient, rulesContractAt } from './config';
import { sameAddress, ZERO_ADDRESS } from './format';

const MATCH_PAGE = 50; // 对局列表只读最新的 50 局
const ZERO_HASH = `0x${'0'.repeat(64)}`;
const VALUE_SCALE = 10_000; // 规则合约 v2 的 HP 按万分之一记（链上的 10000 = 1）

/** 读合约的一个只读函数（默认是卡牌合约） */
const read = (functionName, args = [], contract = cardsContract) => (
  publicClient.readContract({ ...contract, functionName, args })
);

/** 规则合约的版本：v2 起有 RULES_VERSION()，v1 没有这个函数（调用失败）就是 1 */
const rulesVersionOf = (address) => read('RULES_VERSION', [], rulesContractAt(address)).then(Number, () => 1);

/** 链上秒数 → Date；0 → null */
const toDate = (seconds) => (Number(seconds) ? new Date(Number(seconds) * 1000) : null);

/** 对战合约的一局 → 页面用的样子（status / endReason 的含义见 chain/matches.js） */
const toMatch = (match, id) => ({
  id,
  name: match.name,
  players: [match.players[0], match.players[1]],
  decks: match.decks.map((deck) => deck.map(Number)),
  status: Number(match.status),
  rules: match.rules,
  round: Number(match.round),
  commitDeadline: toDate(match.commitDeadline),
  revealDeadline: toDate(match.revealDeadline),
  committed: match.commits.map((commit) => commit !== ZERO_HASH),
  revealed: [...match.revealed],
  timeouts: match.timeouts.map(Number),
  winner: match.winner,
  endReason: Number(match.endReason),
  createdAt: toDate(match.createdAt),
  endedAt: toDate(match.endedAt),
  state: null, // 进行中的对局，下面再从规则合约读 HP / Mana
});

/** 规则合约里一局的状态 → 双方的 HP、Mana、还没失效的牌数、身上的效果。scale：HP 的记数单位（v1 是 1，v2 是 10000） */
const toMatchState = (state, scale = 1) => ({
  round: Number(state.round),
  configVersion: Number(state.configVersion),
  players: state.players.map((player) => ({
    hp: Number(player.hp) / scale,
    mana: Number(player.mana),
    cardsLeft: player.slots.filter((slot) => Number(slot.pointsLeft) > 0).length,
    effects: player.effects.map((effect) => ({
      kind: Number(effect.kind),
      value: Number(effect.value),
      firstRound: Number(effect.firstRound),
      lastRound: Number(effect.lastRound),
    })),
  })),
});

/**
 * 读对局（对战改造第 3 步补充）：最新的 50 局（新的在前），进行中的对局顺带读规则合约里的 HP / Mana；
 * 每个玩家当前所在的对局（activeMatchOf），列表里没有的单独读，用来算锁住的卡
 */
const loadMatches = async (battle, matchCount, playerAccounts) => {
  const from = Math.max(1, matchCount - MATCH_PAGE + 1);

  const [raw, activeIds] = await Promise.all([
    matchCount > 0 ? read('getMatches', [BigInt(from), BigInt(MATCH_PAGE)], battle) : [],
    Promise.all(playerAccounts.map((account) => read('activeMatchOf', [account], battle))),
  ]);

  const matches = raw.map((match, i) => toMatch(match, from + i)).reverse();

  const missing = [...new Set(activeIds.map(Number).filter((id) => id !== 0 && id < from))];
  const extra = await Promise.all(missing.map(async (id) => toMatch(await read('getMatch', [BigInt(id)], battle), id)));
  const all = [...matches, ...extra];

  await Promise.all(all.filter((match) => match.status === 2).map(async (match) => {
    const [state, version] = await Promise.all([
      read('getMatchState', [BigInt(match.id)], rulesContractAt(match.rules)),
      rulesVersionOf(match.rules),
    ]);

    match.state = toMatchState(state, version >= 2 ? VALUE_SCALE : 1);
  }));

  return {
    matches,
    activeMatchByPlayer: Object.fromEntries(playerAccounts.map((account, i) => {
      const id = Number(activeIds[i]);
      return [account, id === 0 ? null : all.find((match) => match.id === id)];
    })),
  };
};

/** 规则合约的效果列表 → 页面用的样子（种类是数字，见 chain/effects.js） */
const toEffects = (effects) => effects.map((effect) => ({
  kind: Number(effect.kind),
  value: Number(effect.value),
  duration: Number(effect.duration),
}));

/**
 * 读规则合约 v2 新加的配置（五行玩法第 2 步），都按现在的配置版本：规则设置、克制表、相生表、属性组合。
 * 合约里这几张表排成 n × n（第 a 行第 b 列的下标是 (a − 1) × n + (b − 1)），这里只留有值的格子
 */
const loadRulesV2 = async (rules, configVersion) => {
  const [settings, tables, combos] = await Promise.all([
    read('getSettingsAt', [configVersion], rules),
    read('getElementTablesAt', [configVersion], rules),
    read('getElementCombosAt', [configVersion], rules),
  ]);

  const [n, attackBonus, defenseCut, generation] = tables;
  const comboEffects = combos[1];
  const size = Number(n);
  const counters = [];
  const generations = [];
  const elementCombos = [];

  for (let a = 1; a <= size; a += 1) {
    for (let b = 1; b <= size; b += 1) {
      const index = (a - 1) * size + (b - 1);

      if (attackBonus[index] || defenseCut[index]) {
        counters.push({
          attacker: a,
          defender: b,
          attackBonus: Number(attackBonus[index]),
          defenseCut: Number(defenseCut[index]),
        });
      }

      if (generation[index]) {
        generations.push({ supporter: a, target: b, perPoint: Number(generation[index]) });
      }

      if (a < b && comboEffects[index].length) {
        elementCombos.push({ elementA: a, elementB: b, effects: toEffects(comboEffects[index]) });
      }
    }
  }

  return {
    settings: {
      startHp: Number(settings.startHp),
      supportMax: Number(settings.supportMax),
      supportTotalMax: Number(settings.supportTotalMax),
    },
    counters,
    generations,
    elementCombos,
  };
};

/**
 * 读对战合约和规则合约（没登记对战合约、对战合约还没设规则合约时，对应部分是 null）。
 * 对战合约：规则合约地址、超时上限、对局数、对局列表、每个玩家所在的对局；
 * 规则合约的三张表：每个卡种的出牌加成、每个技能的效果、配置过的技能组合
 */
const loadBattleData = async (battleAddress, cardTypeCount, skillCount, playerAccounts) => {
  const none = { battle: null, rules: null, matches: [], activeMatchByPlayer: {} };
  if (battleAddress === ZERO_ADDRESS) return none;
  const battle = battleContractAt(battleAddress);

  const [rulesAddress, timeoutLimit, matchCount] = await Promise.all([
    read('rules', [], battle),
    read('timeoutLimit', [], battle),
    read('matchCount', [], battle),
  ]);

  const battleInfo = {
    address: battleAddress,
    rulesAddress,
    timeoutLimit: Number(timeoutLimit),
    matchCount: Number(matchCount),
  };

  const matchData = await loadMatches(battle, Number(matchCount), playerAccounts);
  if (rulesAddress === ZERO_ADDRESS) return { ...none, battle: battleInfo, ...matchData };

  const rules = rulesContractAt(rulesAddress);
  const cardIds = Array.from({ length: cardTypeCount }, (_, i) => i + 1);
  const skillIds = Array.from({ length: skillCount }, (_, i) => i + 1);

  const [configVersion, bonuses, skillEffects, pairs, version] = await Promise.all([
    read('configVersion', [], rules),
    Promise.all(cardIds.map((id) => read('getCardBonus', [BigInt(id)], rules))),
    Promise.all(skillIds.map((id) => read('getSkillEffects', [id], rules))),
    read('getComboPairs', [], rules),
    rulesVersionOf(rulesAddress),
  ]);

  const [comboEffects, v2] = await Promise.all([
    Promise.all(pairs.map((pair) => read('getComboEffects', [pair.skillA, pair.skillB], rules))),
    version >= 2 ? loadRulesV2(rules, configVersion) : null,
  ]);

  return {
    battle: battleInfo,
    ...matchData,
    rules: {
      address: rulesAddress,
      version,
      ...v2,
      configVersion: Number(configVersion),
      bonuses: Object.fromEntries(cardIds.map((id, i) => [id, {
        hp: Number(bonuses[i].hp),
        mana: Number(bonuses[i].mana),
        attack: Number(bonuses[i].attack),
        defense: Number(bonuses[i].defense),
      }])),
      skillEffects: Object.fromEntries(skillIds.map((id, i) => [id, toEffects(skillEffects[i])])),
      combos: pairs.map((pair, i) => ({
        skillA: Number(pair.skillA),
        skillB: Number(pair.skillB),
        effects: toEffects(comboEffects[i]),
      })),
    },
  };
};

/**
 * 读卡池（三项调整第 4 步）：没配置卡池地址时返回 null。
 * 读卡池登记的卡牌合约（不是这个卡牌合约就是地址配错了）、领取上限、每个卡种的库存和一共被领走几张。
 * 读失败（地址配错、不是卡池合约）不影响别的面板，只把错误放进 error，卡池面板里显示
 */
const loadPool = async () => {
  if (!poolContract) return null;

  try {
    const [cards, claimLimit, entries] = await Promise.all([
      read('cards', [], poolContract),
      read('claimLimit', [], poolContract),
      read('getPool', [ZERO_ADDRESS], poolContract),
    ]);

    return {
      address: poolContract.address,
      cardsMatch: sameAddress(cards, cardsContract.address),
      claimLimit: Number(claimLimit),
      stock: Object.fromEntries(entries.map((entry) => [Number(entry.cardId), {
        available: Number(entry.available),
        totalClaimed: Number(entry.totalClaimed),
      }])),
      error: '',
    };
  } catch (err) {
    return { address: poolContract.address, error: `读卡池失败：${err.shortMessage || err.message}` };
  }
};

/** 读一遍全部数据，整理成页面好用的样子（编号从 1 开始；uint256 转成数字） */
export const loadCardsData = async () => {
  const [
    owner,
    pendingOwner,
    transfersEnabled,
    battleContract,
    elementNames,
    skills,
    players,
    cardTypes,
  ] = await Promise.all([
    read('owner'),
    read('pendingOwner'),
    read('transfersEnabled'),
    read('battleContract'),
    read('getAllElements'),
    read('getAllSkills'),
    read('getAllPlayers'),
    read('getAllCardTypes'),
  ]);

  // ERC1155Supply 的 totalSupply(编号)：每个卡种已经发出去多少张
  const [supplies, battleData, pool] = await Promise.all([
    Promise.all(cardTypes.map((_, i) => read('totalSupply', [BigInt(i + 1)]))),
    loadBattleData(battleContract, cardTypes.length, skills.length, players.map((player) => player.account)),
    loadPool(),
  ]);

  return {
    owner,
    pendingOwner,
    transfersEnabled,
    battleContract,
    ...battleData,
    pool,
    elements: elementNames.map((name, i) => ({ id: i + 1, name })),
    skills: skills.map((skill, i) => ({ id: i + 1, name: skill.name, description: skill.description })),
    players: players.map((player) => ({
      account: player.account,
      nickname: player.nickname,
      registeredAt: new Date(Number(player.registeredAt) * 1000),
    })),
    cardTypes: cardTypes.map((card, i) => ({
      id: i + 1,
      name: card.name,
      elementId: Number(card.elementId),
      nativePoints: Number(card.nativePoints),
      extraPlayCost: Number(card.extraPlayCost),
      manaFormulaId: Number(card.manaFormulaId),
      manaFormulaParams: card.manaFormulaParams.map(Number),
      skills: card.skills.map((skill) => ({
        skillId: Number(skill.skillId),
        uses: Number(skill.uses),
        perRoundLimit: Number(skill.perRoundLimit),
        manaCost: Number(skill.manaCost),
        manaRestore: Number(skill.manaRestore),
      })),
      skillIds: card.skills.map((skill) => Number(skill.skillId)),
      maxSupply: Number(card.maxSupply),
      totalSupply: Number(supplies[i]),
      metadataCID: card.metadataCID,
      mintable: card.mintable,
      playable: card.playable,
      createdAt: new Date(Number(card.createdAt) * 1000),
    })),
  };
};

/** 返回 { data, loading, error, refresh }。data 在第一次读完之前是 null */
export const useCardsData = () => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // 重新读一遍；失败时保留旧数据，只显示错误
  const refresh = useCallback(async () => {
    setLoading(true);

    try {
      setData(await loadCardsData());
      setError('');
    } catch (err) {
      setError(`读链失败：${err.shortMessage || err.message}`);
    } finally {
      setLoading(false);
    }
  }, []);

  // 页面打开时读一次
  useEffect(() => {
    refresh();
  }, [refresh]);

  return { data, loading, error, refresh };
};
