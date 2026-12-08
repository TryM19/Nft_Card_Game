/**
 * HP、Mana 变化时的反馈（11-01 前端美化做的，UI 重构 3.2 从 components/PlayerInfo.jsx 挪到这里，逻辑没改）：
 * 往上飘的「−12」「+5」「+3」；掉血时那块左右抖一下，Mana 变了跳一下。血量玉璧（PlayerInfo）和右下的法力珠（ManaBeads）都用。
 * 3.2 改的只有外观：飘字的颜色换成场景的（掉血朱砂、回血青玉、Mana 金色），字体换成界面的标题字体；
 * shakeRef / manaRef 可以不给（法力珠那边没有要抖的东西）。
 */
import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';

import { formatNumber } from '../../../chain/format';

// 信息栏受击时左右抖的关键帧；Mana 变化时跳一下的关键帧
const SHAKE_FRAMES = [
  { transform: 'translateX(0)' },
  { transform: 'translateX(-7px)' },
  { transform: 'translateX(6px)' },
  { transform: 'translateX(-4px)' },
  { transform: 'translateX(2px)' },
  { transform: 'translateX(0)' },
];

const PULSE_FRAMES = [
  { transform: 'scale(1)' },
  { transform: 'scale(1.3)' },
  { transform: 'scale(1)' },
];

/** 一个数的变化写成带正负号的字：+3、−12、−10.78（减号用「−」，比「-」显眼；最多两位小数） */
const signed = (delta) => (delta > 0 ? `+${formatNumber(delta)}` : `−${formatNumber(-delta)}`);

/**
 * 一个往上飘、慢慢淡出的字：tone 是 hurt（掉血）/ heal（回血）/ mana，
 * 先放大冒出来、再往上飘着淡掉，1.2 秒飘完调 onDone 把自己删掉
 */
export const FloatText = ({ text, tone, onDone }) => (
  <motion.span
    className={`hud-float hud-float--${tone}`}
    initial={{ opacity: 0, y: 6, scale: 0.8 }}
    animate={{ opacity: [0, 1, 1, 0], y: [6, 0, -14, -30], scale: [0.8, 1.25, 1, 1] }}
    transition={{ duration: 1.2, times: [0, 0.15, 0.6, 1], ease: 'easeOut' }}
    onAnimationComplete={onDone}
  >
    {text}
  </motion.span>
);

/**
 * 盯着 HP、Mana 的变化：每变一次记一条飘字（HP 掉了、回了，Mana 变了）；
 * HP 掉了让 shakeRef 那块左右抖一下，Mana 变了让 manaRef 那个东西跳一下。刚拿到第一次的数值（打开页面）时什么都不做。
 * 返回 { floats: { hp: [...], mana: [...] }, removeFloat(key) }
 */
export const useChangeFeedback = (hp, mana, shakeRef, manaRef) => {
  const previous = useRef(null);
  const nextKey = useRef(0);
  const [floats, setFloats] = useState([]);

  // HP、Mana 变了：加飘字、抖一下、跳一下
  useEffect(() => {
    const before = previous.current;
    previous.current = { hp, mana };
    if (!before) return;

    const added = [];

    if (hp !== before.hp) {
      nextKey.current += 1;

      added.push({
        key: nextKey.current,
        where: 'hp',
        tone: hp < before.hp ? 'hurt' : 'heal',
        text: signed(hp - before.hp),
      });
    }

    if (mana !== before.mana) {
      nextKey.current += 1;

      added.push({
        key: nextKey.current,
        where: 'mana',
        tone: 'mana',
        text: signed(mana - before.mana),
      });

      manaRef?.current?.animate(PULSE_FRAMES, { duration: 450, easing: 'ease-out' });
    }

    if (hp < before.hp) shakeRef?.current?.animate(SHAKE_FRAMES, { duration: 420, easing: 'ease-in-out' });
    if (added.length) setFloats((list) => [...list, ...added]);
  }, [hp, mana]);

  /** 一条飘字飘完了：从列表里删掉 */
  const removeFloat = (key) => setFloats((list) => list.filter((item) => item.key !== key));

  return {
    floats: {
      hp: floats.filter((item) => item.where === 'hp'),
      mana: floats.filter((item) => item.where === 'mana'),
    },
    removeFloat,
  };
};
