/**
 * 规则合约的效果种类（对战改造第 4 步，照搬后台 admin/src/chain/effects.js 的说明部分）：
 * 和 web3/contracts/BattleRulesV1.sol、BattleRulesV2.sol、BattleRulesV3.sol 的 EffectKind 一一对应
 * （8 ~ 10 是五行玩法 v2 加的，11 ~ 13 是基础卡牌 v3 加的）。
 */

/**
 * 种类编号 → 说明。hasValue：有没有数值；hasDuration：有没有持续回合；
 * delayed（v3）：持续回合那一栏是几回合后生效（2 = 下下回合），action 是到时候做什么（说明里用）
 */
export const EFFECT_KINDS = [
  { id: 1, label: '治疗', target: '自己', hasValue: true, hasDuration: false },
  { id: 2, label: '持续掉血', target: '对方', hasValue: true, hasDuration: true },
  { id: 3, label: '重伤', target: '对方', hasValue: false, hasDuration: true },
  { id: 4, label: '削弱攻击', target: '对方', hasValue: true, hasDuration: true },
  { id: 5, label: '削弱防御', target: '对方', hasValue: true, hasDuration: true },
  { id: 6, label: '不能行动', target: '对方', hasValue: false, hasDuration: true },
  { id: 7, label: '扣 Mana', target: '对方', hasValue: true, hasDuration: true },
  { id: 8, label: '加攻击', target: '自己', hasValue: true, hasDuration: true },
  { id: 9, label: '加防御', target: '自己', hasValue: true, hasDuration: true },
  { id: 10, label: '回 Mana', target: '自己', hasValue: true, hasDuration: false },
  { id: 11, label: '直接扣血', target: '对方', hasValue: true, hasDuration: false },
  { id: 12, label: '几回合后治疗', target: '自己', hasValue: true, hasDuration: true, delayed: true, action: '治疗' },
  { id: 13, label: '几回合后回 Mana', target: '自己', hasValue: true, hasDuration: true, delayed: true, action: '回 Mana' },
];

export const STUN = 6; // 「不能行动」的编号：被它命中的玩家从下一回合起不能出牌
export const DIRECT_DAMAGE = 11; // 「直接扣血」的编号（v3）：当场扣对方 HP，防御挡不住

/** 按编号找种类 */
export const effectKind = (id) => EFFECT_KINDS.find((kind) => kind.id === Number(id));

/** 技能配置里的一个效果的一行说明，比如「持续掉血 2，持续 2 回合（对方）」「2 回合后治疗 5（自己）」 */
export const describeEffect = (effect) => {
  const kind = effectKind(effect.kind);
  if (!kind) return `未知效果 #${effect.kind}`;
  if (kind.delayed) return `${effect.duration} 回合后${kind.action} ${effect.value}（${kind.target}）`;
  const value = kind.hasValue ? ` ${effect.value}` : '';
  const duration = kind.hasDuration ? `，持续 ${effect.duration} 回合` : '';
  return `${kind.label}${value}${duration}（${kind.target}）`;
};

/**
 * 挂在玩家身上的效果（有起止回合）的一行说明，比如「持续掉血 2（第 1 ~ 2 回合）」；
 * 几回合后生效的（v3，还没到回合也挂着）写成「治疗 5（第 4 回合生效）」
 */
export const describeActiveEffect = (effect) => {
  const kind = effectKind(effect.kind);
  if (!kind) return `未知效果 #${effect.kind}`;
  if (kind.delayed) return `${kind.action} ${effect.value}（第 ${effect.firstRound} 回合生效）`;
  const value = kind.hasValue ? ` ${effect.value}` : '';

  const rounds = effect.firstRound === effect.lastRound
    ? `第 ${effect.firstRound} 回合`
    : `第 ${effect.firstRound} ~ ${effect.lastRound} 回合`;

  return `${kind.label}${value}（${rounds}）`;
};

/** 玩家在 round 回合是不是「不能行动」（和规则合约的 _hasStun 一样：已经开始生效的「不能行动」） */
export const isStunned = (effects, round) => (
  effects.some((effect) => effect.kind === STUN && effect.firstRound <= round)
);
