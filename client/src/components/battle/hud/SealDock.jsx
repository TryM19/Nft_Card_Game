/**
 * 右下角我那一组（UI 重构 3.2，2026-11-10，docs/UI重构-进度.md）。
 * 11-11（用户：「要把玩家自己的属性放到右下角，和 mana 放一起，立契这个按钮把名字改了，直接改成盖牌」）改成现在这样，从上到下：
 *   - 我身上的效果、连续超时：一行小牌（原来在左上角我的名字牌下面）
 *   - 「本回合不出牌」
 *   - 一排：我的血量玉璧（原来在左上角）｜一块牌子：名字、Mana 的数字、法力珠｜主按钮
 *     牌子的两头各压在玉璧和主按钮底下，三样连成一件东西
 * 主按钮是一枚圆的玉钮，上面写「盖牌」（场景里的叫法，scenes.js 的 terms），下面一行小字「出这 2 张」；
 * 盖了牌变成朱砂色的「已盖」，亮了是「已亮」；链上对局自动亮牌 / 推进被拒绝以后，这里变成手动的「亮牌」「推进」。
 * 能不能点的条件没变（对战页算好传进来）。HP、Mana 变了的飘字和抖动还是 hud/feedback.jsx 那一套。
 * 窄屏（compact）这一组在底部抽屉里，上面一排已经有我的小玉璧，这里只留 Mana 和主按钮。
 */
import React, { useRef } from 'react';

import JadeBi from './JadeBi';
import ManaBeads from './ManaBeads';
import { FloatText, useChangeFeedback } from './feedback';
import { IconArrow } from './icons';
import { isBoon } from '../../PlayerInfo';
import { describeActiveEffect } from '../../../chain/effects';
import { formatHp } from '../../../chain/format';

// HP 不到开局的几成算「快没血了」（和 PlayerInfo 一样，四分之一）
const CRITICAL_RATIO = 0.25;

/**
 * 主按钮。kind：
 *   ready 能点；disabled 现在点不了（title 写原因）；busy 交易 / 请求进行中（金圈转动）；
 *   sealed 已经盖了牌（朱砂色，不能点）；idle 对局不在进行
 * label：大字（两个字）；sub：下面一行小字；title：悬停说明；onClick：点了做什么
 */
const SealButton = ({ kind, label, sub, title, onClick }) => (
  <button
    type="button"
    className={`hud-seal is-${kind}`}
    disabled={kind !== 'ready'}
    title={title}
    aria-label={sub ? `${label}（${sub}）` : label}
    onClick={onClick}
  >
    <span className="hud-seal__ring" aria-hidden="true" />
    <span className="hud-seal__face">
      <span className="hud-seal__label">{label}</span>
      {sub && <span className="hud-seal__sub">{sub}</span>}
    </span>
  </button>
);

/**
 * seal：主按钮现在的样子 { kind, label, sub, title, onClick }；
 * pass：「本回合不出牌」{ disabled, onClick }，不显示就传 null；
 * player：我 { name, hp, mana, effects, timeouts, boxRef }（boxRef 挂在那一排上，受伤特效从这里放出）；
 * timeoutLimit、startHp：连续超时的上限、这局的开局 HP；
 * cost / restore：法阵里的牌这回合要花多少 Mana、全防御的牌回多少（珠子上预先画出来，说明写在悬停提示里）；
 * compact：窄屏的抽屉里（不画玉璧、名字和效果）
 */
const SealDock = ({ seal, pass, player, timeoutLimit, startHp = 100, cost = 0, restore = 0, compact = false }) => {
  const shakeRef = useRef();
  const manaRef = useRef();
  const { name, hp, mana, effects = [], timeouts = 0, boxRef } = player;
  const { floats, removeFloat } = useChangeFeedback(hp, mana, shakeRef, manaRef);
  const ratio = Math.max(0, Math.min(1, hp / startHp));
  const hpText = formatHp(hp);

  // Mana 的悬停说明：现在多少；法阵里放了牌再写出完剩多少、全防御的牌回多少
  let manaTitle = `Mana ${mana}`;
  if (cost > 0) manaTitle = `${manaTitle}，出完剩 ${mana - cost}`;
  if (cost > 0 && restore > 0) manaTitle = `${manaTitle}，全防御的牌回 ${restore}`;

  return (
    <div className={`hud-dock ${compact ? 'is-compact' : ''}`}>
      {/* 我身上的效果、连续超时 */}
      {!compact && (effects.length > 0 || timeouts > 0) && (
        <ul className="hud-dock__effects">
          {timeouts > 0 && <li className="hud-chip hud-chip--harm">连续超时 {timeouts} / {timeoutLimit}</li>}
          {effects.map((effect, index) => (
            // eslint-disable-next-line react/no-array-index-key
            <li key={index} className={`hud-chip ${isBoon(effect) ? 'hud-chip--boon' : 'hud-chip--harm'}`}>
              {describeActiveEffect(effect)}
            </li>
          ))}
        </ul>
      )}

      {pass && (
        <button type="button" className="hud-button hud-dock__pass" disabled={pass.disabled} onClick={pass.onClick}>
          本回合不出牌
        </button>
      )}

      <div ref={compact ? undefined : boxRef} className="hud-dock__row">
        {/* 我的血量玉璧：上面飘「−12」「+5」，掉血时抖一下 */}
        {!compact && (
          <div ref={shakeRef}>
            <JadeBi ratio={ratio} text={hpText} critical={hp < startHp * CRITICAL_RATIO} label={`HP ${hpText}`}>
              {floats.hp.map((item) => (
                <FloatText key={item.key} text={item.text} tone={item.tone} onDone={() => removeFloat(item.key)} />
              ))}
            </JadeBi>
          </div>
        )}

        {/* 牌子：名字（后面一枚「你」字小印）、Mana 的数字（放了牌再写出完剩多少）、法力珠 */}
        <div className="hud-dock__board" title={manaTitle}>
          {!compact && (
            <p className="hud-plaque__name" title={name}>
              <span className="hud-plaque__nick">{name}</span>
              <span className="hud-plaque__you">你</span>
            </p>
          )}

          <p className="hud-dock__mana">
            <span className="hud-dock__mana-label">Mana</span>
            <b ref={manaRef} className="hud-dock__mana-value">
              {mana}
              {floats.mana.map((item) => (
                <FloatText key={item.key} text={item.text} tone={item.tone} onDone={() => removeFloat(item.key)} />
              ))}
            </b>
            {cost > 0 && (
              <span className="hud-dock__mana-after">
                <IconArrow />
                {mana - cost}
              </span>
            )}
          </p>

          <ManaBeads mana={mana} cost={cost} />
        </div>

        <SealButton {...seal} />
      </div>
    </div>
  );
};

export default SealDock;
