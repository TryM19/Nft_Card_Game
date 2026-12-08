/**
 * 出牌内容（对战改造第 4 步）：和规则合约的 Move / Play 一一对应。负责
 *   - 编码 / 解码亮牌内容（abi.encode(Move)；空字节 = 本回合不出牌，盖了这个也不算超时）
 *   - 在本机算盖牌哈希（和 CardBattle.commitHash 一样），出牌内容在亮牌之前不发给任何人
 *   - 生成随机数，把「本回合出了什么 + 随机数」存进浏览器：亮牌时要用，换浏览器或清缓存就亮不了，会被判负
 *   - 按规则合约同样的规则预先检查出牌、算 Mana 消耗（不合法的出牌链上按「没行动」处理，白白浪费一回合）
 * 五行玩法第 3 步（11-02）：规则合约 v2 的 Play 多一个 support（0 = 普通出牌，1 ~ 3 = 辅助本回合第几张）。
 * 页面里的出牌草稿用 supportSlot 记「辅助的是第几张携带的牌」（草稿里的牌被拿走、顺序变了也不会指错），编码时再换成 support；
 * v2 还规定一张牌一回合只能攻或防、辅助点数跟主牌同一个动作（syncSupports 让辅助牌自动跟着主牌）。
 */
import { decodeAbiParameters, encodeAbiParameters, keccak256, toHex } from 'viem';

import { isStunned } from './effects';
import { generationOf } from './wuxing';

export const BASE_PLAY_COST = 3; // 出牌统一消耗（规则合约写死）
export const DEFENSE_RESTORE = 3; // 只分了防御的牌回的 Mana
export const MAX_PLAYS_PER_ROUND = 3;

// Play 的字段：v1 是 { slot, attack, defense, skillUses[] }，v2 在 defense 后面多一个 support，和合约的结构体一样
const PLAY_FIELDS_V1 = [
  { name: 'slot', type: 'uint8' },
  { name: 'attack', type: 'uint8' },
  { name: 'defense', type: 'uint8' },
  { name: 'skillUses', type: 'uint8[]' },
];

const PLAY_FIELDS_V2 = [
  { name: 'slot', type: 'uint8' },
  { name: 'attack', type: 'uint8' },
  { name: 'defense', type: 'uint8' },
  { name: 'support', type: 'uint8' },
  { name: 'skillUses', type: 'uint8[]' },
];

/** 某一版规则合约的 Move = { plays: Play[] } 的编码格式 */
const moveParams = (version) => [{
  type: 'tuple',
  components: [{
    name: 'plays',
    type: 'tuple[]',
    components: version >= 2 ? PLAY_FIELDS_V2 : PLAY_FIELDS_V1,
  }],
}];

/** 草稿里的一张牌是不是辅助 */
export const isSupport = (play) => play.supportSlot !== null && play.supportSlot !== undefined;

/** 草稿里的 supportSlot（辅助的是第几张携带的牌）→ 链上的 support（辅助本回合第几张，从 1 数；0 = 普通出牌） */
const supportIndexOf = (play, plays) => (
  isSupport(play)
    ? plays.findIndex((item) => item.slot === play.supportSlot) + 1
    : 0
);

// CardBattle.commitHash 里 abi.encode 的参数顺序
const COMMIT_PARAMS = [
  { type: 'address' }, // 对战合约
  { type: 'uint256' }, // chainId
  { type: 'uint256' }, // 对局编号
  { type: 'uint32' }, // 回合
  { type: 'address' }, // 玩家
  { type: 'bytes' }, // 出牌内容
  { type: 'bytes32' }, // 随机数
];

const STORAGE_PREFIX = 'avaxgods:move';

/**
 * 出牌列表 → 亮牌内容（hex），version 是这局规则合约的版本。不出牌是空字节 0x；
 * 技能次数末尾的 0 去掉（合约按缺的算 0），少占点手续费；v2 把 supportSlot 换成 support
 */
export const encodeMove = (plays, version = 1) => {
  if (plays.length === 0) return '0x';

  return encodeAbiParameters(moveParams(version), [{
    plays: plays.map((play) => {
      const uses = [...play.skillUses];
      while (uses.length && !uses[uses.length - 1]) uses.pop();
      const base = { slot: play.slot, attack: play.attack, defense: play.defense, skillUses: uses };
      return version >= 2 ? { ...base, support: supportIndexOf(play, plays) } : base;
    }),
  }]);
};

/**
 * 亮牌内容（hex）→ 出牌列表（version 是这局规则合约的版本）；空字节是 []，解不开（格式不对的内容）返回 null。
 * v2 的每张牌带上 supportSlot（辅助的是第几张携带的牌，和出牌草稿一样的写法；不是辅助是 null）
 */
export const decodeMove = (move, version = 1) => {
  if (!move || move === '0x') return [];

  try {
    const [decoded] = decodeAbiParameters(moveParams(version), move);

    const plays = decoded.plays.map((play) => ({
      slot: Number(play.slot),
      attack: Number(play.attack),
      defense: Number(play.defense),
      support: Number(play.support ?? 0),
      skillUses: play.skillUses.map(Number),
    }));

    return plays.map(({ support, ...play }) => ({
      ...play,
      supportSlot: support ? plays[support - 1]?.slot ?? null : null,
    }));
  } catch {
    return null;
  }
};

/**
 * v2：让辅助牌的点数跟着主牌的动作走（主牌攻击就填在攻击里、防御就填在防御里），点数不变。
 * 主牌不在草稿里了、或者主牌自己也是辅助，就取消这张牌的辅助（变回普通出牌，点数放在攻击里）
 */
export const syncSupports = (plays) => plays.map((play) => {
  if (!isSupport(play)) return play;
  const points = play.attack + play.defense;
  const main = plays.find((item) => item.slot === play.supportSlot);
  if (!main || main === play || isSupport(main)) return { ...play, supportSlot: null, attack: points, defense: 0 };
  return main.attack > 0 ? { ...play, attack: points, defense: 0 } : { ...play, attack: 0, defense: points };
});

/** 盖牌哈希，和 CardBattle.commitHash 一样：keccak256(abi.encode(对战合约, chainId, 对局, 回合, 玩家, 出牌内容, 随机数)) */
export const commitHashOf = ({ battle, chainId, matchId, round, player, move, salt }) => keccak256(
  encodeAbiParameters(COMMIT_PARAMS, [battle, BigInt(chainId), BigInt(matchId), round, player, move, salt]),
);

/** 32 字节的随机数（浏览器的安全随机数）：别人猜不到它，才没法从哈希反推出牌 */
export const randomSalt = () => toHex(crypto.getRandomValues(new Uint8Array(32)));

/** 存出牌记录用的键：链、对战合约、对局、回合、玩家都对得上才是同一份 */
const storageKey = ({ chainId, battle, matchId, round, player }) => (
  `${STORAGE_PREFIX}:${chainId}:${battle.toLowerCase()}:${matchId}:${round}:${player.toLowerCase()}`
);

/** 把本回合的出牌记录（{ move, salt, plays }）存进浏览器并读回来核对；存不进去（无痕模式等）返回 false */
export const saveMoveRecord = (where, record) => {
  try {
    const text = JSON.stringify(record);
    localStorage.setItem(storageKey(where), text);
    return localStorage.getItem(storageKey(where)) === text;
  } catch {
    return false;
  }
};

/** 读本回合的出牌记录，没有就是 null */
export const loadMoveRecord = (where) => {
  try {
    const text = localStorage.getItem(storageKey(where));
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
};

/** 对局结束后删掉这局所有回合的出牌记录（where 里不用 round） */
export const clearMoveRecords = ({ chainId, battle, matchId, player }) => {
  try {
    const prefix = `${STORAGE_PREFIX}:${chainId}:${battle.toLowerCase()}:${matchId}:`;
    const suffix = `:${player.toLowerCase()}`;

    Object.keys(localStorage)
      .filter((key) => key.startsWith(prefix) && key.endsWith(suffix))
      .forEach((key) => localStorage.removeItem(key));
  } catch {
    /* 拿不到 localStorage 就不清了 */
  }
};

/**
 * v2：检查辅助（和规则合约 v2 的 _validSupports 一样），返回第一个问题（没问题是空字符串）。
 * 辅助的牌要在这回合出的牌里、本身不是辅助；辅助点数要和主牌同一个动作；属性要相生；不超过一张 / 合计的上限
 */
const supportProblem = ({ plays, slots, cardTypes, elements, config }) => {
  const settings = config?.settings ?? {};
  const received = {};
  // 草稿里一张牌的卡种名
  const nameOf = (play) => cardTypes[slots[play.slot].cardId].name;
  // 属性编号 → 名字
  const elementName = (id) => elements[id] ?? `属性 #${id}`;

  for (const play of plays) {
    if (!isSupport(play)) continue;
    const main = plays.find((item) => item.slot === play.supportSlot);
    if (!main || main === play) return `「${nameOf(play)}」要辅助的牌不在这回合出的牌里`;
    if (isSupport(main)) return `「${nameOf(play)}」辅助的「${nameOf(main)}」自己也是辅助，不能连着辅助`;
    if ((play.attack > 0) !== (main.attack > 0)) return `「${nameOf(play)}」的辅助点数要和「${nameOf(main)}」同一个动作`;

    const points = play.attack + play.defense;
    received[main.slot] = (received[main.slot] ?? 0) + points;
    if (points > settings.supportMax) return `一张辅助一次最多分 ${settings.supportMax} 点`;

    if (received[main.slot] > settings.supportTotalMax) {
      return `「${nameOf(main)}」收到的辅助点数加起来最多 ${settings.supportTotalMax} 点`;
    }

    const from = cardTypes[slots[play.slot].cardId].elementId;
    const to = cardTypes[slots[main.slot].cardId].elementId;

    if (!generationOf(config, from, to)) {
      return `${elementName(from)}不生${elementName(to)}，「${nameOf(play)}」不能辅助「${nameOf(main)}」`;
    }
  }

  return '';
};

/**
 * 按规则合约的 _validate 预先检查出牌，返回 { ok, cost, problem }（cost 是要扣的 Mana）。
 *   plays：[{ slot, attack, defense, supportSlot, skillUses[] }]；slots：我这局 8 张牌 [{ cardId, pointsLeft, usesLeft[] }]；
 *   cardTypes：卡种编号 → 卡种；skills：技能编号 → { name }；elements：属性编号 → 名字；mana：本回合开始时的 Mana；
 *   effects、round：查「不能行动」；config：这局的规则配置（config.version ≥ 2 时再按 v2 查「只能攻或防」和辅助）。
 * 不出牌（plays 为空）总是可以的
 */
export const checkPlays = ({ plays, slots, cardTypes, skills = {}, elements = {}, mana, effects, round, config }) => {
  if (plays.length === 0) return { ok: true, cost: 0, problem: '' };
  // 不合法时的返回值，problem 是原因
  const fail = (problem) => ({ ok: false, cost: 0, problem });
  const v2 = (config?.version ?? 1) >= 2;
  if (isStunned(effects, round)) return fail('你被「不能行动」命中了，本回合不能出牌，只能选「本回合不出牌」');
  if (plays.length > MAX_PLAYS_PER_ROUND) return fail(`每回合最多出 ${MAX_PLAYS_PER_ROUND} 张`);

  let cost = 0;
  const seen = new Set();

  for (const play of plays) {
    const slot = slots[play.slot];
    if (!slot) return fail(`没有第 ${play.slot + 1} 张牌`);
    if (seen.has(play.slot)) return fail('同一张牌一回合只能出一次');
    seen.add(play.slot);
    const cardType = cardTypes[slot.cardId];
    if (!cardType) return fail(`读不到卡种 #${slot.cardId}`);
    if (v2 && play.attack > 0 && play.defense > 0) return fail(`「${cardType.name}」一回合只能攻或防，不能两边都分`);
    const spend = play.attack + play.defense;
    if (spend === 0) return fail(`「${cardType.name}」至少要分 1 点原生值到攻击或防御`);
    if (spend > slot.pointsLeft) return fail(`「${cardType.name}」只剩 ${slot.pointsLeft} 点原生值`);
    if (play.skillUses.length > cardType.skills.length) return fail(`「${cardType.name}」没有这么多技能`);

    cost += BASE_PLAY_COST + cardType.extraPlayCost;

    for (let k = 0; k < play.skillUses.length; k += 1) {
      const uses = play.skillUses[k];

      if (uses) {
        const skill = cardType.skills[k];
        const skillName = skills[skill.skillId]?.name ?? `技能 #${skill.skillId}`;
        if (uses > slot.usesLeft[k]) return fail(`「${skillName}」只剩 ${slot.usesLeft[k]} 次`);

        if (skill.perRoundLimit && uses > skill.perRoundLimit) {
          return fail(`「${skillName}」一回合最多用 ${skill.perRoundLimit} 次`);
        }

        cost += uses * skill.manaCost;
      }
    }
  }

  if (cost > mana) return fail(`这样出要 ${cost} 点 Mana，你只有 ${mana} 点`);

  if (v2) {
    const problem = supportProblem({ plays, slots, cardTypes, elements, config });
    if (problem) return fail(problem);
  }

  return { ok: true, cost, problem: '' };
};

/**
 * 一张牌本回合回多少 Mana（规则合约的默认公式）：只分了防御才回，3 + Σ(回 Mana 技能的次数 × 点数)；分了攻击就是 0。
 * v2 的辅助牌不回（防御的主牌有辅助也照样回）
 */
export const defenseRestoreOf = (play, cardType) => {
  if (play.attack > 0 || play.defense === 0 || isSupport(play)) return 0;

  return DEFENSE_RESTORE + play.skillUses.reduce(
    (sum, uses, k) => sum + uses * (cardType.skills[k]?.manaRestore ?? 0),
    0,
  );
};

/**
 * v2：出牌面板的预计攻防（还没算克制、出牌加成、身上的效果）。返回和 plays 对齐的数组：
 *   辅助牌 { support: true }；
 *   其它 { support: false, extra（收到的辅助点数，进攻时才加到攻击上）, multiplier（增益倍率，百分比）, attack, defense }，
 *   进攻的牌攻击 = (攻击点 + 辅助点数) × 倍率，防御的牌防御 = 防御点 × 倍率（辅助点数不加）
 */
export const previewPlays = ({ plays, slots, cardTypes, config }) => {
  // 草稿里一张牌的属性编号
  const elementOf = (play) => cardTypes[slots[play.slot].cardId].elementId;
  const totals = plays.map(() => ({ extra: 0, multiplier: 100 }));

  plays.forEach((play) => {
    if (!isSupport(play)) return;
    const mainIndex = plays.findIndex((item) => item.slot === play.supportSlot);
    if (mainIndex < 0) return;
    const points = play.attack + play.defense;
    totals[mainIndex].extra += points;
    totals[mainIndex].multiplier += points * generationOf(config, elementOf(play), elementOf(plays[mainIndex]));
  });

  return plays.map((play, i) => {
    if (isSupport(play)) return { support: true };
    const { multiplier } = totals[i];
    const extra = play.attack > 0 ? totals[i].extra : 0;

    return {
      support: false,
      extra,
      multiplier,
      attack: ((play.attack > 0 ? play.attack + extra : 0) * multiplier) / 100,
      defense: (play.defense * multiplier) / 100,
    };
  });
};
