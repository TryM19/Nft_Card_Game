/**
 * 训练局的结算（训练场第 2 步，11-06）：照 web3/contracts/BattleRulesV3.sol 逐个函数改写，函数名、顺序、算法都对得上，
 * 方便以后对着合约改（合约的 _validate 在这里叫 validate，依此类推）。第 3 步用 Hardhat 测试和真合约随机对拍。
 *
 * 数值和合约一样：HP、攻击、防御、伤害按万分之一记（VALUE_SCALE），Mana 和效果的数值是整数；
 * 倍率按百分比记，两个百分比相乘正好是万分之一，所以整个结算只有整数加减乘、没有除法，JS 的整数（不超过 2^53）就够用。
 *
 * 用法：
 *   const tables = createRuleTables(snapshot.rules);              // 这局的规则数值（开局时的快照）
 *   const state = startMatch({ deck0, deck1, cardTypes, tables }); // 开局
 *   const result = resolveRound({ state, plays: [plays0, plays1], cardTypes, tables }); // 结算一回合（会改 state）
 * plays 是合约格式的出牌：[{ slot, attack, defense, support, skillUses[] }]，support 是 0 或「辅助本回合第几张」（从 1 数）；
 * 不出牌是空数组。cardTypes 是卡种编号 → 卡种（读链快照里的 catalog.cardTypes）。
 * 状态 state = { configVersion, round, players: [{ hp, mana, slots: [{ cardId, pointsLeft, usesLeft[] }], effects: [...] }] }，
 * 和合约的 MatchState 一样（hp 按万分之一记）。
 */

// 合约里写死的数值（BattleRulesV3 开头的常量）
export const VALUE_SCALE = 10_000;
export const START_MANA = 15;
export const BASE_PLAY_COST = 3;
export const DEFENSE_RESTORE = 3;
export const IDLE_RESTORE = 1;
export const MAX_PLAYS_PER_ROUND = 3;
export const MAX_ROUNDS = 30;
export const MAX_SKILLS_PER_CARD = 5;
const PERCENT = 100;

// 效果种类（合约的 EffectKind）
export const EFFECT = {
  NONE: 0,
  HEAL: 1,
  BURN: 2,
  GRIEVOUS_WOUND: 3,
  WEAKEN_ATTACK: 4,
  WEAKEN_DEFENSE: 5,
  STUN: 6,
  DRAIN_MANA: 7,
  BOOST_ATTACK: 8,
  BOOST_DEFENSE: 9,
  GAIN_MANA: 10,
  DIRECT_DAMAGE: 11,
  DELAYED_HEAL: 12,
  DELAYED_GAIN_MANA: 13,
};

// resolveRound 的结果（和对战合约的 OUTCOME_* 一样）
export const OUTCOME = {
  ONGOING: 0,
  PLAYER0_WINS: 1,
  PLAYER1_WINS: 2,
  DRAW: 3,
};

const NO_BONUS = Object.freeze({ hp: 0, mana: 0, attack: 0, defense: 0 });
const NO_COUNTER = Object.freeze({ attackBonus: 0, defenseCut: 0 });
const NO_EFFECTS = Object.freeze([]);

/** 不分先后的一对编号的键：较小的在前（技能组合、属性组合用，和合约的 _unorderedKey 一样） */
const unorderedKey = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);

/**
 * 一局的规则数值查法（对应合约的 _bonusAt、_effectsAt、_settingsAt、_counterAt、_generationPercent）。
 * rules 是读链快照里的 rules（只有这局开局时的那一个配置版本，所以不用再按版本查）
 */
export const createRuleTables = (rules) => ({
  configVersion: rules.configVersion,
  settings: rules.settings,

  // 卡种的出牌加成，没设置过是全 0
  bonusOf: (cardId) => rules.bonuses[cardId] ?? NO_BONUS,

  // 技能的效果，没设置过是空的
  skillEffectsOf: (skillId) => rules.skillEffects[skillId] ?? NO_EFFECTS,

  // 技能组合的效果（不分先后），没有是空的
  skillComboOf: (a, b) => rules.skillCombos[unorderedKey(a, b)] ?? NO_EFFECTS,

  // 属性组合的效果（不分先后），没有是空的
  elementComboOf: (a, b) => rules.elementCombos[unorderedKey(a, b)] ?? NO_EFFECTS,

  // 克制表的一格：attacker 属性进攻、defender 属性防御，没有是全 0
  counterOf: (attacker, defender) => rules.counter[`${attacker}-${defender}`] ?? NO_COUNTER,

  // 相生表的一格：supporter 辅助 target 时每点加几成，0 = 不相生
  generationOf: (supporter, target) => rules.generation[`${supporter}-${target}`] ?? 0,
});

/** 深拷贝一局的状态（NPC 模拟出牌时用，免得改到真的状态） */
export const cloneState = (state) => ({
  configVersion: state.configVersion,
  round: state.round,
  players: state.players.map((player) => ({
    hp: player.hp,
    mana: player.mana,
    slots: player.slots.map((slot) => ({
      cardId: slot.cardId,
      pointsLeft: slot.pointsLeft,
      usesLeft: [...slot.usesLeft],
    })),
    effects: player.effects.map((effect) => ({ ...effect })),
  })),
});

// ---------------------------------------------------------------------------
// 开局（合约的 startMatch、_initPlayer）
// ---------------------------------------------------------------------------

/** 一个玩家的开局状态：HP（按万分之一记）、Mana 15、8 张牌的原生值和技能次数按卡种满值 */
const initPlayer = (deck, startHp, cardTypes) => ({
  hp: startHp,
  mana: START_MANA,
  slots: deck.map((cardId) => {
    const cardType = cardTypes[cardId];
    return { cardId, pointsLeft: cardType.nativePoints, usesLeft: cardType.skills.map((skill) => skill.uses) };
  }),
  effects: [],
});

/** 开局：双方 HP 按规则设置（开局 HP × 万分之一）、Mana 15，记下配置版本，从第 1 回合开始 */
export const startMatch = ({ deck0, deck1, cardTypes, tables }) => {
  const startHp = tables.settings.startHp * VALUE_SCALE;

  return {
    configVersion: tables.configVersion,
    round: 1,
    players: [initPlayer(deck0, startHp, cardTypes), initPlayer(deck1, startHp, cardTypes)],
  };
};

// ---------------------------------------------------------------------------
// 结算（合约的 resolveRound 和它调的内部函数）
// ---------------------------------------------------------------------------

/** 结算一回合时一方的临时数据（合约的 Side，全部从 0 开始） */
const newSide = (plays) => ({
  acted: false,
  plays,
  types: [],
  cost: 0,
  heal: 0,
  gainMana: 0,
  directDamage: 0,
  attack: 0,
  defense: 0,
  restore: 0,
  burn: 0,
  drain: 0,
  weakenAttack: 0,
  weakenDefense: 0,
  boostAttack: 0,
  boostDefense: 0,
  grievous: false,
  damageTaken: 0,
  playAttack: [],
  playDefense: [],
  multiplier: [],
  counter: [],
  countered: [],
  totalAttack: 0,
  totalDefense: 0,
});

/** 玩家在 round 回合是不是「不能行动」（命中当回合的那条还没生效；合约的 _hasStun） */
const hasStun = (player, round) => (
  player.effects.some((effect) => effect.kind === EFFECT.STUN && effect.firstRound <= round)
);

/**
 * 第 1 步：检查一方的出牌是否合法（合约的 _validate）。合法时记下卡种（side.types）和要扣的 Mana（side.cost）。
 * 不出牌、被「不能行动」、超过 3 张、同一张牌出两次、一张牌同时分了攻击和防御、原生值不够、技能次数不够、Mana 不够 → 不合法
 */
const validate = (player, side, round, cardTypes) => {
  const count = side.plays.length;
  if (count === 0 || count > MAX_PLAYS_PER_ROUND) return false;
  if (hasStun(player, round)) return false;

  side.types = new Array(count);
  let cost = 0;

  for (let j = 0; j < count; j += 1) {
    const play = side.plays[j];
    if (play.slot >= player.slots.length) return false;

    for (let k = 0; k < j; k += 1) {
      if (side.plays[k].slot === play.slot) return false;
    }

    const slot = player.slots[play.slot];
    if (play.attack > 0 && play.defense > 0) return false; // 一张牌一回合只能攻或防
    const spend = play.attack + play.defense;
    if (spend === 0 || spend > slot.pointsLeft) return false;

    const cardType = cardTypes[slot.cardId];
    side.types[j] = cardType;
    if (play.skillUses.length > cardType.skills.length) return false;
    cost += BASE_PLAY_COST + cardType.extraPlayCost;

    for (let k = 0; k < play.skillUses.length; k += 1) {
      const uses = play.skillUses[k];
      if (uses === 0) continue;

      const skill = cardType.skills[k];
      if (uses > slot.usesLeft[k]) return false;
      if (skill.perRoundLimit !== 0 && uses > skill.perRoundLimit) return false;
      cost += uses * skill.manaCost;
    }
  }

  if (cost > player.mana) return false;
  side.cost = cost;
  return true;
};

/**
 * 第 1 步：检查辅助（合约的 _validSupports，在 validate 通过之后调）：辅助的牌要是本回合的另一张出牌、本身不是辅助；
 * 辅助点数要分在主牌的同一个动作里；属性要「生」主牌的属性；一张辅助最多 supportMax 点，一张主牌收到的合计最多 supportTotalMax 点
 */
const validSupports = (side, tables) => {
  const { supportMax, supportTotalMax } = tables.settings;
  const received = new Array(MAX_PLAYS_PER_ROUND).fill(0);

  for (let j = 0; j < side.plays.length; j += 1) {
    const play = side.plays[j];
    if (play.support === 0) continue;

    const target = play.support - 1;
    if (target >= side.plays.length || target === j || side.plays[target].support !== 0) return false;
    if ((play.attack > 0) !== (side.plays[target].attack > 0)) return false; // 辅助点数要分在主牌的同一个动作里
    const spend = play.attack + play.defense;
    received[target] += spend;
    if (spend > supportMax || received[target] > supportTotalMax) return false;
    if (tables.generationOf(side.types[j].elementId, side.types[target].elementId) === 0) return false;
  }

  return true;
};

/** 第 1 步：合法的一方扣 Mana、扣原生值、扣技能次数（辅助牌也一样扣；合约的 _pay） */
const pay = (player, side) => {
  player.mana -= side.cost;

  for (const play of side.plays) {
    const slot = player.slots[play.slot];
    slot.pointsLeft -= play.attack + play.defense;

    for (let k = 0; k < play.skillUses.length; k += 1) {
      slot.usesLeft[k] -= play.skillUses[k];
    }
  }
};

/** 是不是「几回合后生效」的效果（合约的 _isDelayed） */
const isDelayed = (kind) => kind === EFFECT.DELAYED_HEAL || kind === EFFECT.DELAYED_GAIN_MANA;

/**
 * 一个效果用 times 次挂到身上的那一条记录（合约的 _activeEffect）：开关类的（重伤、不能行动）数值是 0，其余乘 times；
 * 几回合后生效的只在第 round + duration 回合；「不能行动」从下一回合起持续 duration 回合；其余从本回合起持续 duration 回合
 */
const activeEffect = (effect, times, round) => {
  const isSwitch = effect.kind === EFFECT.GRIEVOUS_WOUND || effect.kind === EFFECT.STUN;
  const value = isSwitch ? 0 : effect.value * times;

  if (isDelayed(effect.kind)) {
    const dueRound = round + effect.duration;
    return { kind: effect.kind, value, firstRound: dueRound, lastRound: dueRound };
  }

  const firstRound = effect.kind === EFFECT.STUN ? round + 1 : round;
  return { kind: effect.kind, value, firstRound, lastRound: firstRound + effect.duration - 1 };
};

/**
 * 让一个效果生效 times 次（合约的 _applyEffect）：治疗、回 Mana、直接扣血先记下；
 * 加攻击 / 加防御、几回合后治疗 / 回 Mana 挂到自己身上，其余挂到对方身上
 */
const applyEffect = (state, p, side, effect, times) => {
  const total = effect.value * times;

  if (effect.kind === EFFECT.HEAL) {
    side.heal += total;
    return;
  }

  if (effect.kind === EFFECT.GAIN_MANA) {
    side.gainMana += total;
    return;
  }

  if (effect.kind === EFFECT.DIRECT_DAMAGE) {
    side.directDamage += total;
    return;
  }

  const onSelf = effect.kind === EFFECT.BOOST_ATTACK || effect.kind === EFFECT.BOOST_DEFENSE || isDelayed(effect.kind);
  state.players[onSelf ? p : 1 - p].effects.push(activeEffect(effect, times, state.round));
};

/** 让一组效果各生效 times 次（合约的 _applyEffects） */
const applyEffects = (state, p, side, effects, times) => {
  for (const effect of effects) {
    applyEffect(state, p, side, effect, times);
  }
};

/** 把 value 放进 list（已经有就不放；合约的 _addUnique） */
const addUnique = (list, value) => {
  if (!list.includes(value)) list.push(value);
};

/** 第 j 张出牌本回合用的技能：用几次就生效几次，技能编号记进 used；用了技能就把这张牌的属性也记进 used（合约的 _applyCardSkills） */
const applyCardSkills = (state, p, side, j, used, tables) => {
  const { skillUses } = side.plays[j];
  const { skills } = side.types[j];
  let usedSkill = false;

  for (let k = 0; k < skillUses.length; k += 1) {
    if (skillUses[k] === 0) continue;

    const { skillId } = skills[k];
    applyEffects(state, p, side, tables.skillEffectsOf(skillId), skillUses[k]);
    addUnique(used.skillIds, skillId);
    usedSkill = true;
  }

  if (usedSkill) addUnique(used.elementIds, side.types[j].elementId);
};

/**
 * 组合（合约的 _applyCombos）：本回合用到的技能（byElement = false）或属性（true）两两一对，表里有效果就生效一次，
 * 记进 combos（和合约的 ComboTriggered 事件一样：seat、byElement、两个编号按记进 used 的先后）
 */
const applyCombos = (state, p, side, used, byElement, tables, combos) => {
  const ids = byElement ? used.elementIds : used.skillIds;

  for (let a = 0; a < ids.length; a += 1) {
    for (let b = a + 1; b < ids.length; b += 1) {
      const effects = byElement ? tables.elementComboOf(ids[a], ids[b]) : tables.skillComboOf(ids[a], ids[b]);
      if (effects.length === 0) continue;

      applyEffects(state, p, side, effects, 1);
      combos.push({ seat: p, byElement, a: ids[a], b: ids[b] });
    }
  }
};

/** 第 2 步：一方本回合用的技能、技能组合、属性组合的效果（合约的 _applySkills） */
const applySkills = (state, p, side, tables, combos) => {
  const used = { skillIds: [], elementIds: [] };

  for (let j = 0; j < side.plays.length; j += 1) {
    applyCardSkills(state, p, side, j, used, tables);
  }

  applyCombos(state, p, side, used, false, tables, combos);
  applyCombos(state, p, side, used, true, tables, combos);
};

/**
 * 第 3 步：汇总身上本回合有效的效果（合约的 _evaluateEffects）：持续掉血、扣 Mana 立即生效；
 * 到了回合的几回合后治疗 / 回 Mana 记进治疗、回 Mana（第 4 步再加）
 */
const evaluateEffects = (player, side, round) => {
  for (const effect of player.effects) {
    if (effect.firstRound > round) continue;

    if (effect.kind === EFFECT.BURN) side.burn += effect.value;
    else if (effect.kind === EFFECT.DRAIN_MANA) side.drain += effect.value;
    else if (effect.kind === EFFECT.WEAKEN_ATTACK) side.weakenAttack += effect.value;
    else if (effect.kind === EFFECT.WEAKEN_DEFENSE) side.weakenDefense += effect.value;
    else if (effect.kind === EFFECT.BOOST_ATTACK) side.boostAttack += effect.value;
    else if (effect.kind === EFFECT.BOOST_DEFENSE) side.boostDefense += effect.value;
    else if (effect.kind === EFFECT.GRIEVOUS_WOUND) side.grievous = true;
    else if (effect.kind === EFFECT.DELAYED_HEAL) side.heal += effect.value;
    else if (effect.kind === EFFECT.DELAYED_GAIN_MANA) side.gainMana += effect.value;
  }

  player.hp -= side.burn * VALUE_SCALE;
  side.damageTaken += side.burn * VALUE_SCALE;
  player.mana = player.mana > side.drain ? player.mana - side.drain : 0;
};

/** 第 3 步：对方本回合的直接扣血（整数），当场扣，不看防御（合约的 _takeDirectDamage） */
const takeDirectDamage = (player, side, damage) => {
  player.hp -= damage * VALUE_SCALE;
  side.damageTaken += damage * VALUE_SCALE;
};

/** 第 4 步最后：加治疗（重伤时不生效）和回 Mana，不管这回合有没有行动都加（合约的 _applyRecovery） */
const applyRecovery = (player, side) => {
  if (!side.grievous) player.hp += side.heal * VALUE_SCALE;
  player.mana += side.gainMana;
};

/** 一张牌的出牌加成：HP（重伤时增加的不生效，减少的照常）、Mana（不低于 0）、攻击、防御（合约的 _applyBonus） */
const applyBonus = (player, side, bonus) => {
  if (bonus.hp < 0 || !side.grievous) player.hp += bonus.hp * VALUE_SCALE;
  player.mana += bonus.mana;
  if (player.mana < 0) player.mana = 0;
  side.attack += bonus.attack * VALUE_SCALE;
  side.defense += bonus.defense * VALUE_SCALE;
};

/** 每张主牌收到的辅助点数（extra）和增益倍率（multiplier，百分比：100 + Σ 辅助点数 × 每点加成；合约的 _supportTotals） */
const supportTotals = (side, tables) => {
  const extra = new Array(MAX_PLAYS_PER_ROUND).fill(0);
  const multiplier = new Array(MAX_PLAYS_PER_ROUND).fill(0);

  for (let j = 0; j < side.plays.length; j += 1) {
    multiplier[j] = PERCENT;
  }

  for (let j = 0; j < side.plays.length; j += 1) {
    const play = side.plays[j];
    if (play.support === 0) continue;

    const target = play.support - 1;
    const spend = play.attack + play.defense;
    extra[target] += spend;
    multiplier[target] += spend * tables.generationOf(side.types[j].elementId, side.types[target].elementId);
  }

  return { extra, multiplier };
};

/**
 * 一张进攻的牌（属性 elementId）的克制攻击倍率（百分比；合约的 _attackCounter）：对方本回合不是辅助、分了防御的牌里，
 * 被它克制的取最高的攻击加成，不叠加；对方没行动 → 100
 */
const attackCounter = (elementId, other, tables) => {
  if (!other.acted) return PERCENT;
  let best = 0;

  for (let k = 0; k < other.plays.length; k += 1) {
    const play = other.plays[k];
    if (play.support !== 0 || play.defense === 0) continue;

    const bonus = tables.counterOf(elementId, other.types[k].elementId).attackBonus;
    if (bonus > best) best = bonus;
  }

  return PERCENT + best;
};

/**
 * 一张防御的牌（属性 elementId）被克制后的防御倍率（百分比；合约的 _defenseCounter）：对方本回合不是辅助、分了攻击的牌里，
 * 克制它的取最大的防御减弱，不叠加；对方没行动 → 100
 */
const defenseCounter = (elementId, other, tables) => {
  if (!other.acted) return PERCENT;
  let worst = 0;

  for (let k = 0; k < other.plays.length; k += 1) {
    const play = other.plays[k];
    if (play.support !== 0 || play.attack === 0) continue;

    const cut = tables.counterOf(other.types[k].elementId, elementId).defenseCut;
    if (cut > worst) worst = cut;
  }

  return PERCENT - worst;
};

/** 一张防御的牌回多少 Mana：3 + Σ(技能本回合用的次数 × 回 Mana 点数)（合约的 _defenseRestore） */
const defenseRestore = (cardType, play) => {
  let restore = DEFENSE_RESTORE;

  for (let k = 0; k < play.skillUses.length; k += 1) {
    restore += play.skillUses[k] * cardType.skills[k].manaRestore;
  }

  return restore;
};

/**
 * 第 j 张（不是辅助的）牌的攻防（合约的 _applyCard）：进攻的牌攻击 = (攻击点 + 辅助点数) × 增益倍率 × 克制攻击倍率，
 * 防御的牌防御 = 防御点 × 增益倍率 × 被克制防御倍率；记进明细、累计到总攻防；防御的牌再算回多少 Mana
 */
const applyCard = (side, other, j, extra, multiplier, tables) => {
  const play = side.plays[j];
  const { elementId } = side.types[j];
  const attackPoints = play.attack > 0 ? play.attack + extra : 0;
  const counter = attackPoints > 0 ? attackCounter(elementId, other, tables) : PERCENT;
  const countered = play.defense > 0 ? defenseCounter(elementId, other, tables) : PERCENT;

  side.multiplier[j] = multiplier;
  side.counter[j] = counter;
  side.countered[j] = countered;
  side.playAttack[j] = attackPoints * multiplier * counter;
  side.playDefense[j] = play.defense * multiplier * countered;
  side.attack += side.playAttack[j];
  side.defense += side.playDefense[j];
  if (attackPoints === 0) side.restore += defenseRestore(side.types[j], play);
};

/** 第 4 步：出牌加成（每张都加，辅助牌也加）、每张牌的攻防（增益、克制）、防御的牌回多少 Mana（合约的 _applyPlays） */
const applyPlays = (state, p, sides, tables) => {
  const side = sides[p];
  const player = state.players[p];
  const { extra, multiplier } = supportTotals(side, tables);

  const count = side.plays.length;
  side.playAttack = new Array(count).fill(0);
  side.playDefense = new Array(count).fill(0);
  side.multiplier = new Array(count).fill(0);
  side.counter = new Array(count).fill(0);
  side.countered = new Array(count).fill(0);

  for (let j = 0; j < count; j += 1) {
    const play = side.plays[j];
    applyBonus(player, side, tables.bonusOf(player.slots[play.slot].cardId));
    if (play.support !== 0) continue; // 辅助牌的点数算在主牌上，自己不进攻、不防御、不回 Mana

    applyCard(side, sides[1 - p], j, extra[j], multiplier[j], tables);
  }
};

/** 小于 0 的按 0 算（合约的 _floorZero） */
const floorZero = (value) => (value > 0 ? value : 0);

/**
 * 第 5 步：先算双方最后的总攻防（加攻击 / 加防御只在本回合有攻击 / 防御时才加，再减削弱，不低于 0），
 * 再同时出伤害 = 对方总攻击 − 我方总防御，不低于 0（合约的 _applyDamage）
 */
const applyDamage = (state, sides) => {
  for (const side of sides) {
    let attack = side.attack;
    if (attack > 0) attack += side.boostAttack * VALUE_SCALE;
    side.totalAttack = floorZero(attack - side.weakenAttack * VALUE_SCALE);

    let defense = side.defense;
    if (defense > 0) defense += side.boostDefense * VALUE_SCALE;
    side.totalDefense = floorZero(defense - side.weakenDefense * VALUE_SCALE);
  }

  for (let p = 0; p < 2; p += 1) {
    const damage = floorZero(sides[1 - p].totalAttack - sides[p].totalDefense);
    state.players[p].hp -= damage;
    sides[p].damageTaken += damage;
  }
};

/** 第 7 步：去掉到本回合为止到期的效果；和合约一样用最后一个填空位（所以效果的顺序也和链上一样；合约的 _pruneEffects） */
const pruneEffects = (player, round) => {
  let i = 0;

  while (i < player.effects.length) {
    if (player.effects[i].lastRound <= round) {
      player.effects[i] = player.effects[player.effects.length - 1];
      player.effects.pop();
    } else {
      i += 1;
    }
  }
};

/** 玩家携带的牌是不是全部失效了（原生值都用完；合约的 _allCardsUsed） */
const allCardsUsed = (player) => player.slots.every((slot) => slot.pointsLeft === 0);

/** 终局判定：HP 高的赢，一样就平局（合约的 _finalJudge） */
const finalJudge = (hp0, hp1) => {
  if (hp0 > hp1) return OUTCOME.PLAYER0_WINS;
  if (hp1 > hp0) return OUTCOME.PLAYER1_WINS;
  return OUTCOME.DRAW;
};

/** 第 7 步：判胜负（合约的 _judge）：HP 归零的输（双方都归零平局）；牌全部打完或打满 30 回合比剩余 HP */
const judge = (state) => {
  const hp0 = state.players[0].hp;
  const hp1 = state.players[1].hp;
  if (hp0 <= 0 && hp1 <= 0) return OUTCOME.DRAW;
  if (hp0 <= 0) return OUTCOME.PLAYER1_WINS;
  if (hp1 <= 0) return OUTCOME.PLAYER0_WINS;

  if (state.round >= MAX_ROUNDS || (allCardsUsed(state.players[0]) && allCardsUsed(state.players[1]))) {
    return finalJudge(hp0, hp1);
  }

  return OUTCOME.ONGOING;
};

/** 一方本回合的明细（合约的 RoundDetail 事件里的 SideDetail）；没行动的一方各张牌的数组是空的 */
const detailOf = (p, side) => ({
  seat: p,
  attack: side.playAttack,
  defense: side.playDefense,
  multiplier: side.multiplier,
  counter: side.counter,
  countered: side.countered,
  totalAttack: side.totalAttack,
  totalDefense: side.totalDefense,
});

/**
 * 只检查一方这样出牌合不合法（validate + validSupports，不改状态），返回 { ok, cost }。NPC 挑出牌时用
 */
export const checkPlays = ({ state, seat, plays, cardTypes, tables }) => {
  const side = newSide(plays);
  const ok = validate(state.players[seat], side, state.round, cardTypes) && validSupports(side, tables);
  return { ok, cost: ok ? side.cost : 0 };
};

/**
 * 结算一回合（顺序和合约的 resolveRound 一样），会改 state；没分出胜负时 state.round + 1。
 * 返回和合约事件一样的内容：{ round, acted[2], damageTaken[2], hp[2], mana[2], outcome, details[2], combos[] }
 * （damageTaken、hp、details 里的攻防按万分之一记）
 */
export const resolveRound = ({ state, plays, cardTypes, tables }) => {
  const sides = [newSide(plays[0] ?? []), newSide(plays[1] ?? [])];
  const combos = [];

  // 1. 检查（含辅助）并支付
  for (let p = 0; p < 2; p += 1) {
    sides[p].acted = validate(state.players[p], sides[p], state.round, cardTypes) && validSupports(sides[p], tables);
    if (sides[p].acted) pay(state.players[p], sides[p]);
  }

  // 2. 技能、技能组合、属性组合的效果
  for (let p = 0; p < 2; p += 1) {
    if (sides[p].acted) applySkills(state, p, sides[p], tables, combos);
  }

  // 3. 身上有效的效果（含到了回合的几回合后治疗 / 回 Mana）；对方本回合的直接扣血
  for (let p = 0; p < 2; p += 1) {
    evaluateEffects(state.players[p], sides[p], state.round);
    takeDirectDamage(state.players[p], sides[p], sides[1 - p].directDamage);
  }

  // 4. 出牌加成，每张牌的攻防（增益、克制）；治疗、回 Mana（不管这回合有没有行动都加）
  for (let p = 0; p < 2; p += 1) {
    if (sides[p].acted) applyPlays(state, p, sides, tables);
    applyRecovery(state.players[p], sides[p]);
  }

  // 5. 伤害
  applyDamage(state, sides);

  // 6. 回 Mana；7. 去掉到期效果
  for (let p = 0; p < 2; p += 1) {
    state.players[p].mana += sides[p].acted ? sides[p].restore : IDLE_RESTORE;
    pruneEffects(state.players[p], state.round);
  }

  const outcome = judge(state);

  const result = {
    round: state.round,
    acted: [sides[0].acted, sides[1].acted],
    damageTaken: [sides[0].damageTaken, sides[1].damageTaken],
    hp: [state.players[0].hp, state.players[1].hp],
    mana: [state.players[0].mana, state.players[1].mana],
    outcome,
    details: [detailOf(0, sides[0]), detailOf(1, sides[1])],
    combos,
  };

  if (outcome === OUTCOME.ONGOING) state.round += 1;
  return result;
};
