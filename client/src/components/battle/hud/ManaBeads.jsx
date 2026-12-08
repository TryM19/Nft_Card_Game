/**
 * 法力珠（UI 重构 3.2，2026-11-10，docs/UI重构-进度.md）：一粒粒玉珠，一粒是 1 点 Mana，十粒一排、五粒一组。
 * 法阵里放了牌、出牌合法时，这回合要花掉的那几粒先画成空心的，不用心算。Mana 没有上限：最多画 MAX_BEADS 粒，再多的写成「+几」。
 * 11-11（用户：把玩家自己的属性放到右下角，和 Mana 放一起）：原来这里是右下角单独一块黑漆盘（数字 + 珠子），
 *   现在只剩珠子本身，Mana 的数字和飘字挪到我那一组的牌子上（hud/SealDock）。
 */
import React from 'react';

const MAX_BEADS = 30; // 最多画几粒珠子（十粒一排，三排）

/**
 * mana：我现在的 Mana；cost：法阵里的牌这回合一共要花多少（出牌不合法、没放牌时是 0）
 */
const ManaBeads = ({ mana, cost = 0 }) => {
  const shown = Math.max(0, Math.min(MAX_BEADS, Math.floor(mana)));
  const spending = Math.max(0, Math.min(cost, shown));
  const beads = Array.from({ length: shown }, (_, index) => index);

  return (
    <span className="hud-beads" aria-hidden="true">
      {/* 最后 spending 粒是这回合要花掉的，画成空心 */}
      {beads.map((index) => (
        <i key={index} className={index >= shown - spending ? 'hud-bead is-spent' : 'hud-bead'} />
      ))}
      {mana > MAX_BEADS && <span className="hud-beads__more">+{mana - MAX_BEADS}</span>}
    </span>
  );
};

export default ManaBeads;
