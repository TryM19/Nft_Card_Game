/**
 * 读链（对战改造第 4 步）：卡牌合约的目录、当前玩家、一局对局（含规则合约里的数值状态）、大厅、出牌和结算记录。
 * 直接连读链 RPC（chain/config.js 的 publicClient），不需要钱包。链上的数字都不大，统一转成 Number。
 * 五行玩法第 3 步（11-02）：一局用的规则合约是 v2 时，HP、伤害按万分之一记（这里换算回来，可能有小数），
 * 出牌内容多一个 support，规则配置多了规则设置、克制表、相生表、属性组合，结算记录多了每张牌的明细和触发的组合。
 * 三项调整第 5 步（11-03）：加读卡池（loadPool）。
 */
import { battleContractAt, CARDS_ADDRESS, cardsContract, poolContract, publicClient, rulesContractAt } from './config';
import { ZERO_ADDRESS, ZERO_HASH } from './format';
import { MATCH_STATUS } from './matches';
import { decodeMove } from './move';

const LOBBY_PAGE = 50; // 大厅只看最新的 50 局
const LOG_BLOCKS = 2000n; // 出牌和结算记录往前看多少个块（我们的链块很少；以后块多了再改成按开局的块号查）
const VALUE_SCALE = 10_000; // 规则合约 v2 的 HP、攻击、防御、伤害按万分之一记
const rulesVersions = new Map(); // 规则合约地址 → 版本（合约部署后版本不会变，读一次就记住）

/** 读合约的一个只读函数（默认是卡牌合约） */
const read = (functionName, args = [], contract = cardsContract) => (
  publicClient.readContract({ ...contract, functionName, args })
);

/** 规则合约的版本：v2 起有 RULES_VERSION()，v1 没有这个函数（调用失败）就是 1。按地址记住，不用每个块都问 */
const rulesVersionOf = async (address) => {
  if (!rulesVersions.has(address)) {
    const version = await read('RULES_VERSION', [], rulesContractAt(address)).then(Number, () => 1);
    rulesVersions.set(address, version);
  }

  return rulesVersions.get(address);
};

/** 链上按万分之一记的数（bigint）→ 页面上的数；v1 的不用换算 */
const scaled = (value, version) => Number(value) / (version >= 2 ? VALUE_SCALE : 1);

/** 卡牌合约的卡种 → 页面用的样子（编号从 1 开始） */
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
 * 读卡牌合约的目录：对战合约地址（没登记是 null）、全部卡种（cardTypes 按编号查，cardTypeList 按编号排）、技能、属性，
 * 和管理员地址 owner（11-05 加：和后台一样，卡牌合约的 owner 就是管理员；顶栏的「管理后台」按钮只给它看）。
 * 没配置卡牌合约地址时抛错
 */
export const loadCatalog = async () => {
  if (!CARDS_ADDRESS) throw new Error('游戏还没配置卡牌合约地址（VITE_CARDS_ADDRESS），要等对战改造第 5 步部署');

  const [battleContract, cardTypes, skills, elements, owner] = await Promise.all([
    read('battleContract'),
    read('getAllCardTypes'),
    read('getAllSkills'),
    read('getAllElements'),
    read('owner'),
  ]);

  const cardTypeList = cardTypes.map(toCardType);

  return {
    owner,
    battle: battleContract === ZERO_ADDRESS ? null : battleContract,
    cardTypeList,
    cardTypes: Object.fromEntries(cardTypeList.map((card) => [card.id, card])),
    skills: Object.fromEntries(
      skills.map((skill, i) => [i + 1, { id: i + 1, name: skill.name, description: skill.description }]),
    ),
    elements: Object.fromEntries(elements.map((name, i) => [i + 1, name])),
  };
};

/**
 * 读一个玩家：注册没有、昵称、02 余额（wei）、每个卡种持有几张（ERC-1155 的 balanceOfBatch 一次读完）、
 * 所在对局编号（0 = 不在对局里）
 */
export const loadPlayer = async (account, catalog) => {
  const ids = catalog.cardTypeList.map((card) => BigInt(card.id));

  const [registered, balance02, balances, activeMatchId] = await Promise.all([
    read('isPlayer', [account]),
    publicClient.getBalance({ address: account }),
    ids.length ? read('balanceOfBatch', [ids.map(() => account), ids]) : [],
    catalog.battle ? read('activeMatchOf', [account], battleContractAt(catalog.battle)) : 0n,
  ]);

  const nickname = registered ? (await read('getPlayer', [account])).nickname : '';

  return {
    account,
    registered,
    nickname,
    balance02,
    owned: Object.fromEntries(ids.map((id, i) => [Number(id), Number(balances[i])])),
    activeMatchId: Number(activeMatchId),
  };
};

/**
 * 读卡池（三项调整第 5 步）：领取上限、卡牌合约的转让开关（关着时领不了）、
 * 每个卡种在卡池里还有几张、account 累计领了几张（没连钱包传 null，「领了几张」都是 0）。
 * 没配置卡池地址时返回 null
 */
export const loadPool = async (account) => {
  if (!poolContract) return null;

  const [claimLimit, transfersEnabled, entries] = await Promise.all([
    read('claimLimit', [], poolContract),
    read('transfersEnabled'),
    read('getPool', [account ?? ZERO_ADDRESS], poolContract),
  ]);

  return {
    claimLimit: Number(claimLimit),
    transfersEnabled,
    entries: Object.fromEntries(entries.map((entry) => [Number(entry.cardId), {
      available: Number(entry.available),
      claimed: Number(entry.claimed),
    }])),
  };
};

/** 对战合约的一局 → 页面用的样子（时间都是秒） */
const toMatch = (match, id) => ({
  id,
  name: match.name,
  players: [match.players[0], match.players[1]],
  decks: match.decks.map((deck) => deck.map(Number)),
  status: Number(match.status),
  rules: match.rules,
  round: Number(match.round),
  commitDeadline: Number(match.commitDeadline),
  revealDeadline: Number(match.revealDeadline),
  committed: match.commits.map((commit) => commit !== ZERO_HASH),
  revealed: [...match.revealed],
  timeouts: match.timeouts.map(Number),
  winner: match.winner,
  endReason: Number(match.endReason),
  createdAt: Number(match.createdAt),
  endedAt: Number(match.endedAt),
});

/** 规则合约里一局的状态 → 双方的 HP、Mana、8 张牌（卡种、剩下的原生值、技能剩余次数）、身上的效果。version：规则合约的版本 */
const toMatchState = (state, version) => ({
  configVersion: Number(state.configVersion),
  round: Number(state.round),
  players: state.players.map((player) => ({
    hp: scaled(player.hp, version),
    mana: Number(player.mana),
    slots: player.slots.map((slot) => ({
      cardId: Number(slot.cardId),
      pointsLeft: Number(slot.pointsLeft),
      usesLeft: slot.usesLeft.map(Number),
    })),
    effects: player.effects.map((effect) => ({
      kind: Number(effect.kind),
      value: Number(effect.value),
      firstRound: Number(effect.firstRound),
      lastRound: Number(effect.lastRound),
    })),
  })),
});

/**
 * 读一局：对战合约里的对局 + 规则合约里的数值状态（没开始过的对局 state 是 null）+ 双方昵称 + 超时上限
 * + 这局规则合约的版本 rulesVersion（1 或 2）
 */
export const loadMatch = async (battle, matchId) => {
  const match = toMatch(await read('getMatch', [BigInt(matchId)], battleContractAt(battle)), matchId);
  const started = match.status === MATCH_STATUS.ACTIVE || match.status === MATCH_STATUS.FINISHED;
  const rulesVersion = await rulesVersionOf(match.rules);

  const [state, nicknames, timeoutLimit] = await Promise.all([
    started
      ? read('getMatchState', [BigInt(matchId)], rulesContractAt(match.rules))
        .then((raw) => toMatchState(raw, rulesVersion))
      : null,
    Promise.all(
      match.players.map(
        (player) => (player === ZERO_ADDRESS ? '' : read('getPlayer', [player]).then((p) => p.nickname)),
      ),
    ),
    read('timeoutLimit', [], battleContractAt(battle)),
  ]);

  return { ...match, rulesVersion, state, nicknames, timeoutLimit: Number(timeoutLimit) };
};

/** 读大厅：最新 50 局里等人加入的（新的在前），带开房人的昵称 */
export const loadWaitingMatches = async (battle) => {
  const contract = battleContractAt(battle);
  const count = Number(await read('matchCount', [], contract));
  if (count === 0) return [];
  const from = Math.max(1, count - LOBBY_PAGE + 1);
  const raw = await read('getMatches', [BigInt(from), BigInt(LOBBY_PAGE)], contract);

  const waiting = raw.map((match, i) => toMatch(match, from + i))
    .filter((match) => match.status === MATCH_STATUS.WAITING)
    .reverse();

  const nicknames = await Promise.all(
    waiting.map((match) => read('getPlayer', [match.players[0]]).then((p) => p.nickname)),
  );

  return waiting.map((match, i) => ({ ...match, creatorNickname: nicknames[i] }));
};

/** 规则合约的效果列表 → 页面用的样子 */
const toEffects = (effects) => effects.map((effect) => ({
  kind: Number(effect.kind),
  value: Number(effect.value),
  duration: Number(effect.duration),
}));

/**
 * 读规则合约 v2 新加的配置（五行玩法第 3 步，按这局开局时的配置版本）：
 *   settings：开局 HP、一张辅助最多几点、两张合计最多几点
 *   counter：「进攻属性-防御属性」→ { attackBonus, defenseCut }（百分比）；generation：「辅助属性-主牌属性」→ 每点加几成（百分比）
 *   elementCombos：「小属性-大属性」→ 效果列表。三张表只留有值的格子
 */
const loadRulesV2Config = async (contract, version) => {
  const [settings, tables, combos] = await Promise.all([
    read('getSettingsAt', [version], contract),
    read('getElementTablesAt', [version], contract),
    read('getElementCombosAt', [version], contract),
  ]);

  const [n, attackBonus, defenseCut, generationTable] = tables;
  const comboEffects = combos[1];
  const size = Number(n);
  const counter = {};
  const generation = {};
  const elementCombos = {};

  for (let a = 1; a <= size; a += 1) {
    for (let b = 1; b <= size; b += 1) {
      const index = (a - 1) * size + (b - 1);

      if (attackBonus[index] || defenseCut[index]) {
        counter[`${a}-${b}`] = { attackBonus: Number(attackBonus[index]), defenseCut: Number(defenseCut[index]) };
      }

      if (generationTable[index]) generation[`${a}-${b}`] = Number(generationTable[index]);
      if (a < b && comboEffects[index].length) elementCombos[`${a}-${b}`] = toEffects(comboEffects[index]);
    }
  }

  return {
    settings: {
      startHp: Number(settings.startHp),
      supportMax: Number(settings.supportMax),
      supportTotalMax: Number(settings.supportTotalMax),
    },
    counter,
    generation,
    elementCombos,
  };
};

/**
 * 读这局用的规则（按开局时记下的配置版本，管理员后来改了也不影响这局）：
 * 每个卡种的出牌加成、每个技能的效果，对战页显示说明用。
 * rulesVersion 是这局规则合约的版本：v2 再加上规则设置、克制表、相生表、属性组合（见 loadRulesV2Config）；
 * v1 的开局 HP 写死 100
 */
export const loadMatchConfig = async (rules, configVersion, cardIds, skillIds, rulesVersion = 1) => {
  const contract = rulesContractAt(rules);
  const version = BigInt(configVersion);

  const [bonuses, effects, v2] = await Promise.all([
    Promise.all(cardIds.map((id) => read('getCardBonusAt', [BigInt(id), version], contract))),
    Promise.all(skillIds.map((id) => read('getSkillEffectsAt', [id, version], contract))),
    rulesVersion >= 2 ? loadRulesV2Config(contract, version) : null,
  ]);

  return {
    version: rulesVersion,
    settings: { startHp: 100 },
    ...v2,
    bonuses: Object.fromEntries(cardIds.map((id, i) => [id, {
      hp: Number(bonuses[i].hp),
      mana: Number(bonuses[i].mana),
      attack: Number(bonuses[i].attack),
      defense: Number(bonuses[i].defense),
    }])),
    skillEffects: Object.fromEntries(skillIds.map((id, i) => [id, toEffects(effects[i])])),
  };
};

/**
 * 读一局的出牌和结算记录（往前最多 2000 个块）：每回合双方亮了什么（对战合约的 MoveRevealed）、
 * 各受多少伤害和结算后的 HP / Mana（规则合约的 RoundResolved）。返回按回合排好的 [{ round, moves[2], result, details[2], combos }]。
 * rulesVersion 是这局规则合约的版本：v2 的出牌内容按 v2 的格式解，HP、伤害换算回来，
 * 还读每张牌的明细（RoundDetail → details[seat]）和触发的组合（ComboTriggered → combos）；v1 的 details 是 null、combos 是空的
 */
export const loadMatchLog = async (battle, rules, matchId, rulesVersion = 1) => {
  const latest = await publicClient.getBlockNumber();
  const fromBlock = latest > LOG_BLOCKS ? latest - LOG_BLOCKS : 0n;
  const filter = { args: { matchId: BigInt(matchId) }, fromBlock };
  const v2 = rulesVersion >= 2;

  const [reveals, results, details, combos, match] = await Promise.all([
    publicClient.getContractEvents({ ...battleContractAt(battle), eventName: 'MoveRevealed', ...filter }),
    publicClient.getContractEvents({ ...rulesContractAt(rules), eventName: 'RoundResolved', ...filter }),
    v2 ? publicClient.getContractEvents({ ...rulesContractAt(rules), eventName: 'RoundDetail', ...filter }) : [],
    v2 ? publicClient.getContractEvents({ ...rulesContractAt(rules), eventName: 'ComboTriggered', ...filter }) : [],
    read('getMatch', [BigInt(matchId)], battleContractAt(battle)),
  ]);

  const rounds = new Map();

  // 取某一回合的记录，没有就新建
  const roundOf = (round) => {
    if (!rounds.has(round)) {
      rounds.set(round, { round, moves: [undefined, undefined], result: null, details: [null, null], combos: [] });
    }

    return rounds.get(round);
  };

  reveals.forEach(({ args }) => {
    const seat = args.player.toLowerCase() === match.players[0].toLowerCase() ? 0 : 1;
    roundOf(Number(args.round)).moves[seat] = args.wellFormed ? decodeMove(args.move, rulesVersion) : null;
  });

  results.forEach(({ args }) => {
    roundOf(Number(args.round)).result = {
      acted: [...args.acted],
      damageTaken: args.damageTaken.map((value) => scaled(value, rulesVersion)),
      hp: args.hp.map((value) => scaled(value, rulesVersion)),
      mana: args.mana.map(Number),
      outcome: Number(args.outcome),
    };
  });

  details.forEach(({ args }) => {
    const { detail } = args;

    roundOf(Number(args.round)).details[Number(detail.seat)] = {
      attack: detail.attack.map((value) => scaled(value, rulesVersion)),
      defense: detail.defense.map((value) => scaled(value, rulesVersion)),
      multiplier: detail.multiplier.map(Number),
      counter: detail.counter.map(Number),
      countered: detail.countered.map(Number),
      totalAttack: scaled(detail.totalAttack, rulesVersion),
      totalDefense: scaled(detail.totalDefense, rulesVersion),
    };
  });

  combos.forEach(({ args }) => {
    roundOf(Number(args.round)).combos.push({
      seat: Number(args.seat),
      byElement: args.byElement,
      a: Number(args.a),
      b: Number(args.b),
    });
  });

  return [...rounds.values()].sort((a, b) => a.round - b.round);
};
