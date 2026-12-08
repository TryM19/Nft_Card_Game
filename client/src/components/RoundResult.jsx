/**
 * 回合结果（对战改造第 4 步）：最近一个结算完的回合，双方亮了什么（哪几张牌、各分了多少攻防、用了什么技能）、
 * 各受了多少伤害、结算后的 HP / Mana；没盖牌（超时）、亮的牌不合法（算没行动）的写明原因。
 * 数据来自 chain/data.js 的 loadMatchLog。
 * 五行玩法第 3 步（11-02）：规则合约 v2 的对局再写每张牌最后算出来的攻防、乘了多少倍（增益、克制）、触发了哪些组合；
 * HP、伤害可能有小数，最多显示两位。
 * 11-03（问题集第 14、16 条）：HP 最少显示 0；v1 的对局没有辅助，不合法的原因不写「辅助不对」。
 * 11-10（UI 重构 3.2，docs/UI重构-进度.md）：外观换成仙山那一版的黑漆金线板，放在左边「战报」挂牌打开的那一页里。
 *   讲的事实一样，只是把原来挤在一行里的话拆开：每一方先是一行数字（受到几点伤害、HP、Mana），下面才是亮了什么牌、
 *   每张牌的攻防和倍率、触发的组合；说明文字的写法（describePlays 这些）没改。
 */
import React from 'react';

import { formatHp, formatNumber } from '../chain/format';
import { isSupport } from '../chain/move';
import { timesText } from '../chain/wuxing';

/**
 * 一方亮的牌 → 一行说明，比如「火人（攻 5 / 防 0，点火×1）、木灵（辅助第 1 张 3 点）」（对战页显示「你盖的是」也用它）
 */
export const describePlays = (plays, deck, catalog) => plays.map((play) => {
  const cardType = catalog.cardTypes[deck[play.slot]];

  const skills = play.skillUses
    .map((uses, k) => (uses ? `${catalog.skills[cardType?.skills[k]?.skillId]?.name ?? '技能'}×${uses}` : ''))
    .filter(Boolean);

  const name = cardType?.name ?? `第 ${play.slot + 1} 张`;
  const skillText = skills.length ? `，${skills.join('、')}` : '';
  if (isSupport(play)) return `${name}（辅助第 ${play.supportSlot + 1} 张 ${play.attack + play.defense} 点${skillText}）`;
  return `${name}（攻 ${play.attack} / 防 ${play.defense}${skillText}）`;
}).join('、');

/**
 * 一方本回合做了什么：没盖牌 / 格式不对 / 不出牌 / 出了哪些牌（不合法时注明）。
 * v2 是这局是不是规则合约 v2（v1 没有辅助）
 */
const describeSide = (move, acted, deck, catalog, v2) => {
  if (move === undefined) return '没盖牌（超时，算没行动）';
  if (move === null) return '亮的内容格式不对，算没行动';
  if (move.length === 0) return '本回合不出牌';
  // 不合法的原因：v1 没有辅助，不写「辅助不对」（11-03，问题集第 16 条）
  const reasons = `牌已失效、次数或 Mana 不够、被「不能行动」${v2 ? '、辅助不对' : ''}`;
  return `${describePlays(move, deck, catalog)}${acted ? '' : `——不合法（${reasons}），算没行动`}`;
};

/**
 * v2：一方每张牌最后的攻防和倍率，比如「火人 攻 12.48（增益 ×1.3、克制 ×1.2）；金卫 防 1.7（被克制 ×0.85）；总攻 12.48、总防 0」。
 * detail 是规则合约 RoundDetail 的明细（和亮的牌一一对应，辅助牌的倍率是 0，跳过）
 */
const describeDetail = (move, detail, deck, catalog) => {
  const parts = move.map((play, i) => {
    if (isSupport(play) || !detail.multiplier[i]) return '';
    const name = catalog.cardTypes[deck[play.slot]]?.name ?? `第 ${play.slot + 1} 张`;

    const notes = [
      detail.multiplier[i] !== 100 && `增益 ×${timesText(detail.multiplier[i])}`,
      detail.counter[i] !== 100 && `克制 ×${timesText(detail.counter[i])}`,
      detail.countered[i] !== 100 && `被克制 ×${timesText(detail.countered[i])}`,
    ].filter(Boolean);

    const value = play.attack > 0 ? `攻 ${formatNumber(detail.attack[i])}` : `防 ${formatNumber(detail.defense[i])}`;
    return `${name} ${value}${notes.length ? `（${notes.join('、')}）` : ''}`;
  }).filter(Boolean);

  return [...parts, `总攻 ${formatNumber(detail.totalAttack)}、总防 ${formatNumber(detail.totalDefense)}`].join('；');
};

/** v2：触发的组合 → 「火 + 木（属性组合）、点火 + 治疗（技能组合）」 */
const describeCombos = (combos, catalog) => combos.map((combo) => {
  // 组合里一方的名字：属性组合是属性名，技能组合是技能名
  const nameOf = (id) => (combo.byElement ? catalog.elements[id] : catalog.skills[id]?.name) ?? `#${id}`;
  return `${nameOf(combo.a)} + ${nameOf(combo.b)}（${combo.byElement ? '属性组合' : '技能组合'}）`;
}).join('、');

/** log：按回合排好的记录；seat：我的座位；names：[我的称呼, 对方的称呼]；decks：双方带的卡种编号；config：这局的规则配置 */
const RoundResult = ({ log, seat, names, decks, catalog, config }) => {
  const last = [...log].reverse().find((entry) => entry.result);
  if (!last) return null;
  const { result } = last;
  const order = [seat, 1 - seat];
  const v2 = (config?.version ?? 1) >= 2;

  return (
    <section className="hud-board hud-report" aria-label={`第 ${last.round} 回合结果`}>
      <header className="hud-board__head">
        <h2 className="hud-board__title">第 {last.round} 回合结果</h2>
      </header>

      <div className="hud-report__sides hud-scroller">
        {order.map((side, i) => {
          const move = last.moves[side];
          const detail = last.details?.[side];
          const combos = (last.combos ?? []).filter((combo) => combo.seat === side);
          const hurt = result.damageTaken[side] > 0;

          return (
            <div key={side} className={`hud-report__side ${i === 0 ? 'is-me' : 'is-them'}`}>
              {/* 谁、受到几点伤害、结算后的 HP 和 Mana */}
              <p className="hud-report__numbers">
                <span className="hud-report__name">{names[i]}</span>
                <span className={hurt ? 'hud-report__damage is-hurt' : 'hud-report__damage'}>
                  受到 {formatNumber(result.damageTaken[side])} 点伤害
                </span>
                <span>HP {formatHp(result.hp[side])}</span>
                <span>Mana {result.mana[side]}</span>
              </p>

              {/* 这回合亮了什么 */}
              <p className="hud-report__plays">{describeSide(move, result.acted[side], decks[side], catalog, v2)}</p>

              {v2 && result.acted[side] && detail && Array.isArray(move) && (
                <p className="hud-report__detail">{describeDetail(move, detail, decks[side], catalog)}</p>
              )}
              {combos.length > 0 && <p className="hud-report__combo">触发组合：{describeCombos(combos, catalog)}</p>}
            </div>
          );
        })}
      </div>
    </section>
  );
};

export default RoundResult;
