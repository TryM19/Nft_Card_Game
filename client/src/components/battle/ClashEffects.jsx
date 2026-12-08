/**
 * 结算特效（五行玩法第 3 步 · 3.5，11-02）：v2 对局一回合结算出来、回放的那 2.6 秒里，在画面上冒出这回合的五行事件：
 *   - 相生（辅助）：绿色牌子「相生 ×1.3」，下面写「木灵 → 火人」
 *   - 克制：红色「克制 ×1.2」（进攻的牌）；被克制：橙色「被克制 ×0.85」（被克的那张防御牌）
 *   - 组合：画面正中一条紫色横幅「你的属性组合：火 + 木」，背后一圈光往外散
 *   - 基础卡牌第 6 步（11-04，规则合约 v3）：用了直接扣血的技能 → 黄色「直接扣血 3」；用了几回合后生效的技能 →
 *     青绿色「2 回合后治疗 5」（直接扣血当回合结算完就没了，小人身上的状态特效画不出来，所以在这里单独放）
 * 我的事件在画面下半往上弹，对手的在上半往下弹；不挡鼠标。数据来自这回合的结算记录（RoundDetail、ComboTriggered、亮的牌）。
 * 这个文件不依赖 three.js，对战页直接引入。
 */
import React from 'react';
import { motion } from 'motion/react';

import { DIRECT_DAMAGE, effectKind } from '../../chain/effects';
import { isSupport } from '../../chain/move';
import { timesText } from '../../chain/wuxing';

// 各种事件的颜色
const COLORS = {
  support: '#4ade80',
  counter: '#f87171',
  countered: '#fb923c',
  direct: '#facc15',
  delayed: '#a3e635',
  combo: '#c084fc',
};

// 牌子从出现到消失的时长（秒）和关键帧的时间点：弹出、停住、淡掉
const CHIP_SECONDS = 2.2;
const CHIP_TIMES = [0, 0.18, 0.8, 1];

/**
 * 一方这回合的五行事件（按亮的牌和这方的结算明细 detail，两个按下标对齐）：[{ key, kind, title, sub }]。
 * 没行动、没有明细（v1 的对局）就是空的
 */
export const clashEventsOf = (move, detail, deck, catalog) => {
  if (!Array.isArray(move) || !detail) return [];
  // 一张出牌的卡种名
  const nameOf = (play) => catalog.cardTypes[deck[play.slot]]?.name ?? `第 ${play.slot + 1} 张`;
  const events = [];

  move.forEach((play, i) => {
    if (isSupport(play) || !detail.multiplier[i]) return;

    if (detail.multiplier[i] > 100) {
      const helpers = move.filter((other) => isSupport(other) && other.supportSlot === play.slot).map(nameOf);

      events.push({
        key: `support-${i}`,
        kind: 'support',
        title: `相生 ×${timesText(detail.multiplier[i])}`,
        sub: `${helpers.join('、')} → ${nameOf(play)}`,
      });
    }

    if (detail.counter[i] > 100) {
      events.push({
        key: `counter-${i}`,
        kind: 'counter',
        title: `克制 ×${timesText(detail.counter[i])}`,
        sub: `${nameOf(play)} 攻击`,
      });
    }

    if (detail.countered[i] < 100) {
      events.push({
        key: `countered-${i}`,
        kind: 'countered',
        title: `被克制 ×${timesText(detail.countered[i])}`,
        sub: `${nameOf(play)} 防御`,
      });
    }
  });

  return events;
};

/**
 * 一方这回合用的技能里，直接扣血、几回合后生效的事件（v3，基础卡牌第 6 步）：[{ key, kind, title, sub }]。
 * 这方本回合没行动（acted 为 false：出牌不合法、被不能行动）时技能没生效，就是空的；
 * skillEffects 是这局规则配置里的技能效果（技能编号 → 效果列表），技能用了 n 次数值就乘 n
 */
export const skillEventsOf = (move, acted, deck, catalog, skillEffects) => {
  if (!Array.isArray(move) || !acted || !skillEffects) return [];
  // 一张出牌的卡种名
  const nameOf = (play) => catalog.cardTypes[deck[play.slot]]?.name ?? `第 ${play.slot + 1} 张`;
  const events = [];

  move.forEach((play, i) => {
    const skills = catalog.cardTypes[deck[play.slot]]?.skills ?? [];

    play.skillUses.forEach((uses, k) => {
      const skillId = skills[k]?.skillId;
      if (!uses || !skillId) return;

      (skillEffects[skillId] ?? []).forEach((effect, e) => {
        const kind = effectKind(effect.kind);
        const key = `skill-${i}-${k}-${e}`;

        if (effect.kind === DIRECT_DAMAGE) {
          events.push({ key, kind: 'direct', title: `直接扣血 ${effect.value * uses}`, sub: nameOf(play) });
        } else if (kind?.delayed) {
          events.push({
            key,
            kind: 'delayed',
            title: `${effect.duration} 回合后${kind.action} ${effect.value * uses}`,
            sub: nameOf(play),
          });
        }
      });
    });
  });

  return events;
};

/** 一个事件的牌子：从下往上（对手的从上往下）弹出来、放大一下，停一会儿淡掉；delay 让几个牌子一个接一个出来 */
const EventChip = ({ event, fromTop, delay }) => {
  const color = COLORS[event.kind];
  const enter = fromTop ? -24 : 24;

  return (
    <motion.div
      className="rounded-xl px-4 py-2 bg-black/70 backdrop-blur-sm text-center font-rajdhani"
      style={{ border: `2px solid ${color}`, boxShadow: `0 0 18px ${color}88` }}
      initial={{ opacity: 0, y: enter, scale: 0.6 }}
      animate={{ opacity: [0, 1, 1, 0], y: [enter, 0, 0, -enter / 2], scale: [0.6, 1.12, 1, 1] }}
      transition={{ duration: CHIP_SECONDS, times: CHIP_TIMES, delay, ease: 'easeOut' }}
    >
      <p className="text-xl sm:text-2xl font-bold leading-tight" style={{ color, textShadow: `0 0 10px ${color}` }}>
        {event.title}
      </p>
      <p className="text-xs sm:text-sm text-white/90">{event.sub}</p>
    </motion.div>
  );
};

/** 组合触发：画面正中一条紫色横幅（几条就一条接一条往下排），背后一圈光往外散 */
const ComboBanners = ({ texts }) => (
  <div className="absolute inset-0 flex items-center justify-center">
    <motion.div
      className="absolute w-40 h-40 sm:w-56 sm:h-56 rounded-full"
      style={{ border: `3px solid ${COLORS.combo}`, boxShadow: `0 0 30px ${COLORS.combo}` }}
      initial={{ scale: 0.2, opacity: 0.9 }}
      animate={{ scale: 2.6, opacity: 0 }}
      transition={{ duration: 1.1, delay: 0.45, ease: 'easeOut' }}
    />
    <div className="flex flex-col items-center gap-2">
      {texts.map((text, i) => (
        <motion.p
          key={text}
          className="px-6 py-2 rounded-lg bg-black/70 font-rajdhani text-xl sm:text-3xl font-bold text-center"
          style={{ color: COLORS.combo, border: `2px solid ${COLORS.combo}`, textShadow: `0 0 14px ${COLORS.combo}` }}
          initial={{ opacity: 0, scaleX: 0.3 }}
          animate={{ opacity: [0, 1, 1, 0], scaleX: [0.3, 1.05, 1, 1] }}
          transition={{ duration: 1.9, times: CHIP_TIMES, delay: 0.45 + 0.2 * i, ease: 'easeOut' }}
        >
          {text}
        </motion.p>
      ))}
    </div>
  </div>
);

/**
 * entry：这回合的结算记录（chain/data.js 的 loadMatchLog）；seat：我的座位；decks：双方带的卡种编号；catalog：卡种、技能、属性；
 * skillEffects：这局规则配置里的技能效果（v3 的直接扣血、几回合后生效的牌子用，基础卡牌第 6 步加）
 */
const ClashEffects = ({ entry, seat, decks, catalog, skillEffects }) => {
  const [mine, theirs] = [seat, 1 - seat].map((side) => [
    ...clashEventsOf(entry.moves[side], entry.details?.[side], decks[side], catalog),
    ...skillEventsOf(entry.moves[side], entry.result?.acted?.[side], decks[side], catalog, skillEffects),
  ]);

  const combos = (entry.combos ?? []).map((combo) => {
    // 组合里一方的名字：属性组合是属性名，技能组合是技能名
    const nameOf = (id) => (combo.byElement ? catalog.elements[id] : catalog.skills[id]?.name) ?? `#${id}`;
    return `${combo.seat === seat ? '你的' : '对手的'}${combo.byElement ? '属性' : '技能'}组合：${nameOf(combo.a)} + ${nameOf(combo.b)}`;
  });

  if (!mine.length && !theirs.length && !combos.length) return null;

  return (
    <div className="pointer-events-none absolute inset-0 z-20">
      <div className="absolute inset-x-0 top-[20%] flex flex-wrap justify-center gap-3 px-4">
        {theirs.map((event, i) => <EventChip key={event.key} event={event} fromTop delay={0.15 * i} />)}
      </div>
      <div className="absolute inset-x-0 bottom-[26%] flex flex-wrap justify-center gap-3 px-4">
        {mine.map((event, i) => <EventChip key={event.key} event={event} delay={0.15 * i} />)}
      </div>
      {combos.length > 0 && <ComboBanners texts={combos} />}
    </div>
  );
};

export default ClashEffects;
