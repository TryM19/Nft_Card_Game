/**
 * 五行（五行玩法第 3 步，11-02）：查这局规则配置里的克制表、相生表，给出牌面板的提示和预计攻防用。
 * 表在规则合约 v2 里（chain/data.js 的 loadMatchConfig 读出来放在 config.counter / config.generation），
 * 键是「属性编号-属性编号」；v1 的对局没有这两张表，查出来都是「没有」。
 * 属性的颜色按名字认（金木水火土），别的名字用灰色。
 */

// 属性名 → 颜色（卡面角标、文字用）
const ELEMENT_COLORS = {
  金: '#facc15',
  木: '#4ade80',
  水: '#38bdf8',
  火: '#f87171',
  土: '#d6a35c',
};

/** 属性的颜色（不是五行的名字就是灰色） */
export const elementColor = (name) => ELEMENT_COLORS[name] ?? '#cbd5e1';

/** 属性 supporter 的牌辅助属性 target 的牌时，每点加几成（百分比；0 = 不相生，不能辅助） */
export const generationOf = (config, supporter, target) => config?.generation?.[`${supporter}-${target}`] ?? 0;

/** 属性 attacker 的牌进攻、属性 defender 的牌防御时的克制：{ attackBonus, defenseCut }（百分比），不克制是 null */
export const counterOf = (config, attacker, defender) => config?.counter?.[`${attacker}-${defender}`] ?? null;

/** 属性 elementId 的牌进攻时克制哪些属性：[{ elementId, attackBonus, defenseCut }] */
export const counterTargets = (config, elementId) => Object.entries(config?.counter ?? {})
  .filter(([key]) => Number(key.split('-')[0]) === elementId)
  .map(([key, value]) => ({ elementId: Number(key.split('-')[1]), ...value }));

/** 属性 elementId 的牌防御时会被哪些属性克制：[{ elementId, attackBonus, defenseCut }] */
export const counteredBy = (config, elementId) => Object.entries(config?.counter ?? {})
  .filter(([key]) => Number(key.split('-')[1]) === elementId)
  .map(([key, value]) => ({ elementId: Number(key.split('-')[0]), ...value }));

/** 百分比 → 倍数的文字，比如 130 → 「1.3」，85 → 「0.85」 */
export const timesText = (percent) => String(Math.round(percent) / 100);
