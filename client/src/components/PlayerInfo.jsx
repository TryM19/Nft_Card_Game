/**
 * 玩家信息（对战页左上是我、右上是对方）：血量玉璧、名字牌、Mana、连续超时次数、身上的效果（含起止回合）。
 * 对战改造第 4 步（10-27）：开局 HP 从 25 改成 100 且没有上限；效果、超时次数是新规则加的。boxRef 挂在整块上，受伤特效从这里放出
 * 11-01（用户：对战互动都要有动画，扣血时血条的变化要清楚）：血条平滑缩短，后面跟一段慢半拍的浅色掉血拖尾；
 *   HP、Mana 变了飘出「−12」「+5」「+3」；掉血时左右抖一下，Mana 变了跳一下
 * 11-02（五行玩法第 3 步）：startHp 是这局的开局 HP（v2 后台可改），血条按它算比例；HP 可能有小数，最多显示两位
 * 11-03（问题集第 14 条）：被打到 0 以下时 HP 数字最少显示 0（formatHp）；飘字照样是这回合变了多少
 * 11-10（UI 重构 3.2，docs/UI重构-进度.md）：整个换成仙山那一版的样子——
 *   头像和长血条换成「血量玉璧」（hud/JadeBi：玉环就是血条，孔里写 HP），旁边一块黑漆金线的名字牌；
 *   身上的效果从一行红字换成一粒粒小牌（给自己加的是青玉色，对方打上来的是朱砂色）；
 *   教程带来的两张头像图（playerIcon）不用了；飘字、抖动这些反馈挪到 hud/feedback.jsx（逻辑没改）。
 *   compact：窄屏 / 很矮的屏用的小号；showMana：要不要在名字牌上写 Mana（宽屏时我的 Mana 看右下的法力珠，这里不重复写）
 */
import React, { useRef } from 'react';

import JadeBi from './battle/hud/JadeBi';
import { FloatText, useChangeFeedback } from './battle/hud/feedback';
import { describeActiveEffect, effectKind } from '../chain/effects';
import { formatHp } from '../chain/format';

// 开局 HP 的默认值（规则合约 v1 写死 100；v2 后台可改，由 startHp 传进来）。HP 没有上限：超过开局 HP 时玉环按满的画
const DEFAULT_START_HP = 100;
// HP 不到开局的几成算「快没血了」（数字变红、玉环一明一暗）；和原来血条变红的界线一样，四分之一
const CRITICAL_RATIO = 0.25;

/** 一个效果是不是给自己加的好处（治疗、加攻击、加防御、回 Mana 这些，规则里目标写的是「自己」）；hud/SealDock 也用 */
export const isBoon = (effect) => effectKind(effect.kind)?.target === '自己';

/**
 * nickname：昵称；hp / mana / effects：现在的 HP、Mana、身上的效果；timeouts / timeoutLimit：连续超时几回合、上限；
 * isMe：是不是我（名字后面加一枚「你」字小印，玉环用我方的颜色）；boxRef：挂在整块上（受伤特效的位置）；
 * startHp：这局的开局 HP；compact、showMana 见文件开头
 */
const PlayerInfo = ({
  nickname, hp, mana, effects, timeouts, timeoutLimit, isMe, boxRef,
  startHp = DEFAULT_START_HP, compact = false, showMana = true,
}) => {
  const shakeRef = useRef();
  const manaRef = useRef();
  const { floats, removeFloat } = useChangeFeedback(hp, mana, shakeRef, manaRef);
  const ratio = Math.max(0, Math.min(1, hp / startHp));
  const hpText = formatHp(hp);

  const classes = [
    'hud-plaque',
    isMe ? 'hud-plaque--me' : 'hud-plaque--them',
    compact ? 'is-compact' : '',
  ].join(' ');

  return (
    <div ref={boxRef} className={classes}>
      <div ref={shakeRef} className="hud-plaque__body">
        {/* 血量玉璧：玉环是血条，孔里是 HP；上面飘「−12」「+5」 */}
        <JadeBi ratio={ratio} text={hpText} critical={hp < startHp * CRITICAL_RATIO} label={`HP ${hpText}`}>
          {floats.hp.map((item) => (
            <FloatText key={item.key} text={item.text} tone={item.tone} onDone={() => removeFloat(item.key)} />
          ))}
        </JadeBi>

        {/* 名字牌：昵称（我的后面一枚「你」字小印）、Mana、连续超时 */}
        <div className="hud-plaque__board">
          <p className="hud-plaque__name" title={nickname}>
            <span className="hud-plaque__nick">{nickname}</span>
            {isMe && <span className="hud-plaque__you">你</span>}
          </p>

          {showMana && (
            <p className="hud-plaque__mana" title="Mana">
              <span ref={manaRef} className="hud-bead" aria-hidden="true" />
              <span className="hud-plaque__mana-label">Mana</span>
              <b className="hud-plaque__mana-value">
                {mana}
                {floats.mana.map((item) => (
                  <FloatText key={item.key} text={item.text} tone={item.tone} onDone={() => removeFloat(item.key)} />
                ))}
              </b>
            </p>
          )}

          {timeouts > 0 && (
            <p className="hud-plaque__timeouts">连续超时 {timeouts} / {timeoutLimit}</p>
          )}
        </div>
      </div>

      {/* 身上的效果：一个效果一粒小牌 */}
      {effects.length > 0 && (
        <ul className="hud-plaque__effects">
          {effects.map((effect, index) => (
            // eslint-disable-next-line react/no-array-index-key
            <li key={index} className={`hud-chip ${isBoon(effect) ? 'hud-chip--boon' : 'hud-chip--harm'}`}>
              {describeActiveEffect(effect)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default PlayerInfo;
