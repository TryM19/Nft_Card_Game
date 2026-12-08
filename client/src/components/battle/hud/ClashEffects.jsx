/**
 * 结算签（UI 重构 3.4，2026-11-12，docs/UI重构-进度.md）：v2 以后的对局一回合结算出来、回放的那 2.6 秒里，
 * 画面上冒出这回合的五行事件，每条是一张盖了印的小绢签（和回合横幅一样是裱好的绢，裱边是这一方的颜色：我方青玉、对方朱砂）：
 *   - 相生（辅助）：青玉色的实心印「生」，签上写「相生 ×1.3」，下面「木灵 → 火人」
 *   - 克制：朱砂色的实心印「克」（进攻的牌）；被克制：朱砂色的空心印「克」（被克的那张防御牌）
 *   - 直接扣血：朱砂色的实心印「血」；几回合后生效的技能：青玉色的空心印「后」
 *   - 组合：画面正中大一号的签，金色的印「合」，背后两圈金线往外散
 * 实心的印是当场生效的，空心的是吃了亏的、以后才生效的。我的签在画面下半往上升，对手的在上半往下落；签先到，印再「啪」地盖上。
 * 一方有几条一模一样的事件（比如两张黄土各用了一次技能），合成一张签，下面那行后面写「×2」，免得同样的签排一大片。
 * 有哪些事件、签上写什么字还是 components/battle/ClashEffects.jsx 里那两个函数算的（clashEventsOf、skillEventsOf，没动），
 * 那个文件原来画的霓虹色牌子（绿色相生、红色克制、紫色组合）不再用，对战页改成引入这一个。
 * 不挡鼠标。不依赖 three.js。
 */
import React from 'react';

import MomentLayer from './MomentLayer';
import { clashEventsOf, skillEventsOf } from '../ClashEffects';

// 每种事件盖什么印：mark 是印上的字（取自签上那句话），tone 是印的颜色和虚实（样式在 moments.css 的 hud-verdict__seal--*）
const SEALS = {
  support: { mark: '生', tone: 'jade' },
  counter: { mark: '克', tone: 'cinnabar' },
  countered: { mark: '克', tone: 'cinnabar-line' },
  direct: { mark: '血', tone: 'cinnabar' },
  delayed: { mark: '后', tone: 'jade-line' },
  combo: { mark: '合', tone: 'gold' },
};

// 同一排的签一张接一张出来，隔多少秒；组合的签比别的晚多少秒出来
const STAGGER = 0.15;
const COMBO_DELAY = 0.45;

/**
 * 把一模一样的事件（种类、签上两行字都一样）合成一条，多记一个 count（一共几条）；顺序照第一次出现的
 */
const mergeSame = (events) => {
  const merged = [];

  events.forEach((event) => {
    const same = merged.find(
      (item) => item.kind === event.kind && item.title === event.title && item.sub === event.sub,
    );

    if (same) same.count += 1;
    else merged.push({ ...event, count: 1 });
  });

  return merged;
};

/**
 * 一张签。event：{ kind, title, sub, count }（sub 可以没有；count 大于 1 时下面那行后面写「×几」）；delay：晚多少秒出来；
 * side：只有组合的签要给（'me' / 'them'，裱边用谁的颜色），别的签跟着它所在的那一排
 */
const Verdict = ({ event, delay, side }) => {
  const seal = SEALS[event.kind];

  return (
    <div className={`hud-verdict ${side ? `is-${side}` : ''}`} style={{ '--hud-verdict-delay': `${delay}s` }}>
      <span className={`hud-verdict__seal hud-verdict__seal--${seal.tone}`}>{seal.mark}</span>
      <p className="hud-verdict__title">{event.title}</p>
      {event.sub && (
        <p className="hud-verdict__sub">
          {event.sub}
          {event.count > 1 && <b className="hud-verdict__count">×{event.count}</b>}
        </p>
      )}
    </div>
  );
};

/**
 * scene：这局用的场景；layout：hud/layout.js 的 hudLayout 算出来的排法（界面的大小、两边栏的宽）；
 * entry：这回合的结算记录（chain/data.js 的 loadMatchLog）；seat：我的座位；decks：双方带的卡种编号；catalog：卡种、技能、属性；
 * skillEffects：这局规则配置里的技能效果（v3 的直接扣血、几回合后生效的签用）
 */
const ClashEffects = ({ scene, layout, entry, seat, decks, catalog, skillEffects }) => {
  // 双方这回合的事件：我的、对手的（和原来一样的算法），一模一样的合成一条
  const [mine, theirs] = [seat, 1 - seat].map((side) => mergeSame([
    ...clashEventsOf(entry.moves[side], entry.details?.[side], decks[side], catalog),
    ...skillEventsOf(entry.moves[side], entry.result?.acted?.[side], decks[side], catalog, skillEffects),
  ]));

  // 这回合触发的组合：签上那句话和原来一样，多记一下是谁的（裱边的颜色）
  const combos = (entry.combos ?? []).map((combo, index) => {
    // 组合里一方的名字：属性组合是属性名，技能组合是技能名
    const nameOf = (id) => (combo.byElement ? catalog.elements[id] : catalog.skills[id]?.name) ?? `#${id}`;
    const own = combo.seat === seat;

    return {
      key: `combo-${index}`,
      kind: 'combo',
      side: own ? 'me' : 'them',
      title: `${own ? '你的' : '对手的'}${combo.byElement ? '属性' : '技能'}组合：${nameOf(combo.a)} + ${nameOf(combo.b)}`,
    };
  });

  if (!mine.length && !theirs.length && !combos.length) return null;

  return (
    <MomentLayer scene={scene} layout={layout}>
      {/* 这些签只是给眼睛看的：同样的内容在左边「战报」里有文字 */}
      <div aria-hidden="true">
        <div className="hud-clash__row hud-clash__row--them">
          {theirs.map((event, index) => <Verdict key={event.key} event={event} delay={STAGGER * index} />)}
        </div>

        <div className="hud-clash__row hud-clash__row--me">
          {mine.map((event, index) => <Verdict key={event.key} event={event} delay={STAGGER * index} />)}
        </div>

        {combos.length > 0 && (
          <div className="hud-combo">
            <span className="hud-combo__ring" />
            <span className="hud-combo__ring" />
            {combos.map((combo, index) => (
              <Verdict key={combo.key} event={combo} side={combo.side} delay={COMBO_DELAY + 0.2 * index} />
            ))}
          </div>
        )}
      </div>
    </MomentLayer>
  );
};

export default ClashEffects;
