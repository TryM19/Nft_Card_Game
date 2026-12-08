/**
 * NPC 出牌（训练场第 4 步，11-06）：按规则像真人一样打，只看双方公开的信息（HP、Mana、剩下的原生值和技能次数、身上的效果），
 * 看不到对手这回合出的牌（盖牌期互相看不到，和真对局一样）。用户 11-06 定先做一种强度。
 *
 * 每回合：
 *   1. 列候选：不出牌；每张有原生值的牌单出（攻 / 防 × 全部点数 / 一半 × 用 / 不用技能）；随机组两三张一起出，
 *      有相生关系时随机把一张当辅助（点数跟主牌同一个动作）。候选最多 MAX_CANDIDATES 个
 *   2. 只留合法的：用 JS 结算的检查（不合法的出牌链上按「没行动」算，NPC 不出）
 *   3. 模拟打分：每个候选配几种「对手可能的出法」（不出、最猛的进攻、最稳的防御、随机几种，都是按对手公开的牌推出来的合法出法），
 *      用 JS 结算各算一遍，按「这回合后双方 HP 差 + 剩下的原生值 + Mana + 身上还挂着的效果」打分，取平均（赢了 / 输了分数拉满）
 *   4. 带随机挑：分数离最高分不远的几个里随机挑一个，不会每局都一样
 */
import { checkPlays, cloneState, EFFECT, OUTCOME, resolveRound, VALUE_SCALE } from '../rules/engine.js';

export const MAX_CANDIDATES = 400; // NPC 自己最多考虑几种出法
const OPPONENT_CANDIDATES = 80; // 推对手的出法时最多列几种
const OPPONENT_RANDOM_MOVES = 3; // 对手除了不出、最猛、最稳之外，再随机配几种
const WIN_SCORE = 1_000_000; // 赢了的分数（输了是负的）
const CLOSE_TO_BEST = 0.6; // 离最高分这么近的都算「差不多」，从里面随机挑
const MAX_PICK_POOL = 5; // 「差不多」的最多几个

// 打分的权重：HP 差 1 点 = 1 分
const POINT_WEIGHT = 0.45; // 剩下的 1 点原生值（以后能打出去的伤害 / 防御）
const MANA_WEIGHT = 0.25; // 1 点 Mana
const MANA_CAP = 20; // Mana 再多也不太有用，最多算这么多

/** 一方能出的牌（还有原生值）的下标 */
const usableSlots = (player) => player.slots.flatMap((slot, i) => (slot.pointsLeft > 0 ? [i] : []));

/** 一张牌技能的几种用法：都不用、能用的都用 1 次；有两个以上技能时再加上只用其中一个 */
const skillChoices = (slot, cardType) => {
  const none = cardType.skills.map(() => 0);
  const usable = cardType.skills.map((_, k) => (slot.usesLeft[k] > 0 ? 1 : 0));
  const choices = [none];
  if (usable.some(Boolean)) choices.push(usable);

  if (cardType.skills.length > 1) {
    usable.forEach((can, k) => {
      if (can) choices.push(none.map((_, i) => (i === k ? 1 : 0)));
    });
  }

  return choices;
};

/** 一张牌（不当辅助）的几种出法：攻 / 防 × 全部点数 / 一半 × 技能的几种用法 */
const cardOptions = (slot, cardType, slotIndex) => {
  const left = slot.pointsLeft;
  const pointsChoices = [...new Set([left, Math.ceil(left / 2)])];
  const options = [];

  for (const points of pointsChoices) {
    for (const skillUses of skillChoices(slot, cardType)) {
      options.push({ slot: slotIndex, attack: points, defense: 0, support: 0, skillUses });
      options.push({ slot: slotIndex, attack: 0, defense: points, support: 0, skillUses });
    }
  }

  return options;
};

/** 从列表里随机挑一个 */
const pickOne = (list, rand) => list[Math.floor(rand() * list.length)];

/** 从 slots 里随机挑 count 张不同的牌 */
const pickSlots = (slots, count, rand) => {
  const pool = [...slots];
  const picked = [];

  while (picked.length < count && pool.length) {
    picked.push(pool.splice(Math.floor(rand() * pool.length), 1)[0]);
  }

  return picked;
};

/**
 * 随机把这手牌里的一张改成辅助：找一对「辅助牌的属性生主牌的属性」的牌，辅助点数跟主牌同一个动作、不超过一张辅助的上限。
 * 找不到能辅助的就原样返回
 */
const withRandomSupport = (plays, player, cardTypes, tables, rand) => {
  const pairs = [];

  plays.forEach((supporter, j) => {
    plays.forEach((main, target) => {
      if (j === target) return;
      const from = cardTypes[player.slots[supporter.slot].cardId].elementId;
      const to = cardTypes[player.slots[main.slot].cardId].elementId;
      if (tables.generationOf(from, to) > 0) pairs.push([j, target]);
    });
  });

  if (pairs.length === 0) return plays;

  const [j, target] = pickOne(pairs, rand);
  const points = Math.min(player.slots[plays[j].slot].pointsLeft, tables.settings.supportMax);
  const mainAttacks = plays[target].attack > 0;

  return plays.map((play, i) => {
    if (i !== j) return play;
    return { ...play, attack: mainAttacks ? points : 0, defense: mainAttacks ? 0 : points, support: target + 1 };
  });
};

/**
 * 列一方这回合的合法出法（合约格式）：不出牌、每张牌单出的全部出法、随机组的两三张（有时带辅助），最多 limit 个
 */
export const candidateMoves = ({ state, seat, cardTypes, tables, rand, limit = MAX_CANDIDATES }) => {
  const player = state.players[seat];
  const slots = usableSlots(player);
  const options = new Map(slots.map((i) => [i, cardOptions(player.slots[i], cardTypes[player.slots[i].cardId], i)]));
  const seen = new Set();
  const list = [];

  // 合法、没见过的才收
  const add = (plays) => {
    const key = JSON.stringify(plays);
    if (seen.has(key)) return;
    seen.add(key);
    if (checkPlays({ state, seat, plays, cardTypes, tables }).ok) list.push(plays);
  };

  add([]);

  for (const i of slots) {
    for (const option of options.get(i)) add([option]);
  }

  if (slots.length < 2) return list.slice(0, limit);

  // 两三张一起出：随机组，凑满为止（试的次数有上限，免得合法的太少时一直试）
  for (let tries = 0; list.length < limit && tries < limit * 4; tries += 1) {
    const count = Math.min(slots.length, 2 + Math.floor(rand() * 2));
    let plays = pickSlots(slots, count, rand).map((i) => pickOne(options.get(i), rand));
    if (rand() < 0.4) plays = withRandomSupport(plays, player, cardTypes, tables, rand);
    add(plays);
  }

  return list.slice(0, limit);
};

/** 一手牌分到攻击 / 防御的原生值总数（不算辅助） */
const rawPoints = (plays, key) => plays.reduce((sum, play) => sum + (play.support ? 0 : play[key]), 0);

/** 推对手这回合可能的出法：不出、最猛的进攻、最稳的防御，再随机几种（都是按对手公开的牌列出来的合法出法） */
const opponentMoves = ({ state, seat, cardTypes, tables, rand }) => {
  const list = candidateMoves({ state, seat, cardTypes, tables, rand, limit: OPPONENT_CANDIDATES });
  const byAttack = [...list].sort((a, b) => rawPoints(b, 'attack') - rawPoints(a, 'attack'));
  const byDefense = [...list].sort((a, b) => rawPoints(b, 'defense') - rawPoints(a, 'defense'));
  const picked = [[], byAttack[0], byDefense[0]];
  for (let i = 0; i < OPPONENT_RANDOM_MOVES; i += 1) picked.push(pickOne(list, rand));

  const seen = new Set();

  return picked.filter((plays) => {
    const key = JSON.stringify(plays);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

/** 一方剩下的原生值总数 */
const pointsLeft = (player) => player.slots.reduce((sum, slot) => sum + slot.pointsLeft, 0);

/**
 * 一方身上还挂着的效果对他有多好（正 = 好）：几回合后治疗 / 回 Mana、加攻防是好的，持续掉血、不能行动、削弱、扣 Mana、重伤是坏的。
 * 按还剩几回合有效来算（round 是下一个要结算的回合）
 */
const pendingValue = (player, round) => player.effects.reduce((sum, effect) => {
  const rounds = Math.max(0, effect.lastRound - Math.max(effect.firstRound, round) + 1);

  switch (effect.kind) {
    case EFFECT.DELAYED_HEAL: return sum + effect.value;
    case EFFECT.DELAYED_GAIN_MANA: return sum + effect.value * MANA_WEIGHT;
    case EFFECT.BOOST_ATTACK:
    case EFFECT.BOOST_DEFENSE: return sum + effect.value * rounds * 0.5;
    case EFFECT.BURN: return sum - effect.value * rounds;
    case EFFECT.STUN: return sum - 4 * rounds;
    case EFFECT.WEAKEN_ATTACK:
    case EFFECT.WEAKEN_DEFENSE: return sum - effect.value * rounds * 0.5;
    case EFFECT.DRAIN_MANA: return sum - effect.value * rounds * MANA_WEIGHT;
    case EFFECT.GRIEVOUS_WOUND: return sum - rounds;
    default: return sum;
  }
}, 0);

/** 结算完以后，对 seat 这一方有多好：分出胜负就拉满；不然看 HP 差、剩下的原生值、Mana、身上的效果 */
const evaluate = (after, outcome, seat) => {
  if (outcome === OUTCOME.DRAW) return 0;
  const winOutcome = seat === 0 ? OUTCOME.PLAYER0_WINS : OUTCOME.PLAYER1_WINS;
  if (outcome === winOutcome) return WIN_SCORE;
  if (outcome !== OUTCOME.ONGOING) return -WIN_SCORE;

  const me = after.players[seat];
  const other = after.players[1 - seat];
  const hp = (me.hp - other.hp) / VALUE_SCALE;
  const points = POINT_WEIGHT * (pointsLeft(me) - pointsLeft(other));
  const mana = MANA_WEIGHT * (Math.min(me.mana, MANA_CAP) - Math.min(other.mana, MANA_CAP));
  const effects = pendingValue(me, after.round) - pendingValue(other, after.round);
  return hp + points + mana + effects;
};

/** 一种出法配上对手的几种出法，各模拟结算一回合，取平均分 */
const scoreMove = ({ state, seat, plays, replies, cardTypes, tables }) => {
  let total = 0;

  for (const reply of replies) {
    const copy = cloneState(state);
    const both = seat === 0 ? [plays, reply] : [reply, plays];
    const { outcome } = resolveRound({ state: copy, plays: both, cardTypes, tables });
    total += evaluate(copy, outcome, seat);
  }

  return total / replies.length;
};

/**
 * NPC 这回合出什么（合约格式的出牌，[] = 不出）。state 是这局现在的状态（只读，不会改）；rand 是随机数函数（测试时传固定种子的）
 */
export const chooseMove = ({ state, seat, cardTypes, tables, rand = Math.random }) => {
  const candidates = candidateMoves({ state, seat, cardTypes, tables, rand });
  if (candidates.length <= 1) return candidates[0] ?? [];

  const replies = opponentMoves({ state, seat: 1 - seat, cardTypes, tables, rand });

  const scored = candidates
    .map((plays) => ({ plays, score: scoreMove({ state, seat, plays, replies, cardTypes, tables }) }))
    .sort((a, b) => b.score - a.score);

  // 离最高分不远的几个里随机挑一个
  const best = scored[0].score;
  const pool = scored.filter((item) => item.score >= best - CLOSE_TO_BEST).slice(0, MAX_PICK_POOL);
  return pickOne(pool, rand).plays;
};
