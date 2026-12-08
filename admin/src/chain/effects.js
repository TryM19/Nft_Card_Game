/**
 * 规则合约的效果种类（对战改造第 3 步）：和 web3/contracts/BattleRulesV1.sol、BattleRulesV2.sol、BattleRulesV3.sol 的 EffectKind 一一对应。
 * 种类写在合约代码里，后台只能配数值、持续回合和把技能对应到哪种；要加新种类得部署新版规则合约。
 * 五行玩法第 2 步（11-02）加了 v2 的 3 种（8 ~ 10），minVersion 是从哪一版规则合约起有（v1 的合约收到 8 ~ 10 会回滚）。
 * 基础卡牌第 5 步（11-04）加了 v3 的 3 种（11 ~ 13）：直接扣血、几回合后治疗、几回合后回 Mana。
 */

/**
 * 种类编号 → 说明。hasValue：要不要填数值；hasDuration：要不要填持续回合；minVersion：从哪一版规则合约起有；
 * delayed（v3）：「持续回合」那一栏填的是几回合后生效（2 = 下下回合），action 是到时候做什么（说明里用）
 */
export const EFFECT_KINDS = [
  { id: 1, label: '治疗', target: '自己', hasValue: true, hasDuration: false, minVersion: 1, hint: '当场回 HP，被重伤时无效' },
  { id: 2, label: '持续掉血', target: '对方', hasValue: true, hasDuration: true, minVersion: 1, hint: '每回合扣 HP，从本回合起' },
  {
    id: 3,
    label: '重伤',
    target: '对方',
    hasValue: false,
    hasDuration: true,
    minVersion: 1,
    hint: '期间卡牌对 HP 的治疗不生效，从本回合起',
  },
  { id: 4, label: '削弱攻击', target: '对方', hasValue: true, hasDuration: true, minVersion: 1, hint: '总攻击减少，从本回合起' },
  { id: 5, label: '削弱防御', target: '对方', hasValue: true, hasDuration: true, minVersion: 1, hint: '总防御减少，从本回合起' },
  { id: 6, label: '不能行动', target: '对方', hasValue: false, hasDuration: true, minVersion: 1, hint: '从下一回合起不能出牌' },
  {
    id: 7,
    label: '扣 Mana',
    target: '对方',
    hasValue: true,
    hasDuration: true,
    minVersion: 1,
    hint: '每回合扣 Mana（不低于 0），从本回合起',
  },
  {
    id: 8,
    label: '加攻击',
    target: '自己',
    hasValue: true,
    hasDuration: true,
    minVersion: 2,
    hint: '总攻击增加，从本回合起（那一回合有攻击才加）',
  },
  {
    id: 9,
    label: '加防御',
    target: '自己',
    hasValue: true,
    hasDuration: true,
    minVersion: 2,
    hint: '总防御增加，从本回合起（那一回合有防御才加）',
  },
  { id: 10, label: '回 Mana', target: '自己', hasValue: true, hasDuration: false, minVersion: 2, hint: '当场回 Mana' },
  { id: 11, label: '直接扣血', target: '对方', hasValue: true, hasDuration: false, minVersion: 3, hint: '当场扣 HP，防御挡不住' },
  {
    id: 12,
    label: '几回合后治疗',
    target: '自己',
    hasValue: true,
    hasDuration: true,
    delayed: true,
    action: '治疗',
    minVersion: 3,
    hint: '过几回合才回 HP（2 = 下下回合），到时候没出牌、不能行动也回；那时被重伤就无效',
  },
  {
    id: 13,
    label: '几回合后回 Mana',
    target: '自己',
    hasValue: true,
    hasDuration: true,
    delayed: true,
    action: '回 Mana',
    minVersion: 3,
    hint: '过几回合才回 Mana（2 = 下下回合），到时候没出牌、不能行动也回',
  },
];

/** 某一版规则合约能用的效果种类 */
export const kindsForVersion = (version) => EFFECT_KINDS.filter((kind) => kind.minVersion <= version);

export const MAX_EFFECTS = 3; // 一个技能 / 一个组合最多几个效果
export const MAX_EFFECT_VALUE = 10_000;
const MAX_DURATION = 255;

/** 按编号找种类 */
export const effectKind = (id) => EFFECT_KINDS.find((kind) => kind.id === Number(id));

/** 一个效果的一行说明，比如「持续掉血 2，持续 2 回合（对方）」「2 回合后治疗 5（自己）」 */
export const describeEffect = (effect) => {
  const kind = effectKind(effect.kind);
  if (!kind) return `未知效果 #${effect.kind}`;
  if (kind.delayed) return `${effect.duration} 回合后${kind.action} ${effect.value}（${kind.target}）`;
  const value = kind.hasValue ? ` ${effect.value}` : '';
  const duration = kind.hasDuration ? `，持续 ${effect.duration} 回合` : '';
  return `${kind.label}${value}${duration}（${kind.target}）`;
};

/**
 * 对局里挂在玩家身上的效果（有 firstRound / lastRound，没有 duration）的一行说明，
 * 比如「持续掉血 2（第 2 ~ 3 回合）」「治疗 5（第 4 回合生效）」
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

/** 新建一个空效果（表单用），默认持续掉血 1 点 1 回合 */
export const newEffect = () => ({ kind: 2, value: 1, duration: 1 });

/** 按种类把不用的字段归零：治疗的持续回合是 0；重伤、不能行动的数值是 0 */
export const normalizeEffect = (effect) => {
  const kind = effectKind(effect.kind);

  return {
    kind: Number(effect.kind),
    value: kind?.hasValue ? Number(effect.value) : 0,
    duration: kind?.hasDuration ? Number(effect.duration) : 0,
  };
};

/** 检查一个效果，和合约规则一致：数值 1 ~ 10000，持续（或几回合后）1 ~ 255 回合；合法返回空字符串 */
export const effectProblem = (effect) => {
  const kind = effectKind(effect.kind);
  if (!kind) return '选效果种类';
  const { value, duration } = normalizeEffect(effect);

  if (kind.hasValue && !(Number.isInteger(value) && value >= 1 && value <= MAX_EFFECT_VALUE)) {
    return `${kind.label}的数值要是 1 ~ ${MAX_EFFECT_VALUE} 的整数`;
  }

  if (kind.hasDuration && !(Number.isInteger(duration) && duration >= 1 && duration <= MAX_DURATION)) {
    return `${kind.label}的${kind.delayed ? '几回合后' : '持续回合'}要是 1 ~ ${MAX_DURATION} 的整数`;
  }

  return '';
};
