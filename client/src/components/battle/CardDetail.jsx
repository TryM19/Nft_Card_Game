/**
 * 放大的卡牌说明（前端美化第 3 步，10-31）：3D 战场里的牌在屏幕上小的时候，卡面上的小字（技能介绍）看不清，
 * 对战页把鼠标指着的牌（没有就看小人拿着、要去拿的那张）放大显示在画面边上：
 * 卡面图片、卡名、谁的第几张、剩下的原生值、每个技能的剩余次数和每次几 Mana、技能介绍。
 * 这个文件不依赖 three.js，对战页直接引入，不用等 3D 战场的包。
 * 11-02（五行玩法第 3 步）：卡名旁边加属性角标（金木水火土各有颜色）。
 * 11-11（UI 重构 3.3，docs/UI重构-进度.md）：外观换成和界面别的板一样的黑漆金线板（原来是半透明黑底加毛玻璃），
 *   由 hud/BattleHud 画在界面那一层里（样式在 hud/hud.css 的 hud-detail）；写的内容没改
 */
import React from 'react';

import CardFace from '../CardFace';
import ElementBadge from '../ElementBadge';
import { describeEffect } from '../../chain/effects';

/**
 * 一个技能的介绍：技能自己的说明（卡牌合约里的）+ 这局规则里的效果（比如「持续掉血 2，持续 2 回合（对方）」）。
 * 规则配置还没读到时只有说明；这一版规则里没给它配效果时写「这一版规则里没有效果」（和出牌面板一样）
 */
export const skillIntroOf = (catalog, config, skillId) => {
  const description = catalog.skills[skillId]?.description ?? '';
  const effects = config?.skillEffects[skillId];
  let effectText = '';

  if (effects) {
    effectText = effects.length ? effects.map(describeEffect).join('；') : '这一版规则里没有效果';
  }

  // 说明后面没有句号就补一个，再接效果
  const needsStop = description && effectText && !/[。！？.!?]$/.test(description);
  const head = needsStop ? `${description}。` : description;
  return `${head}${effectText}`;
};

/**
 * slot：这张牌的状态（卡种、剩下的原生值、技能剩余次数）；index：第几张；owner：谁的牌（「我的牌」/「某某的牌」）；
 * catalog：卡种和技能；skillIntros：技能编号 → 介绍文字；style：放在哪（对战页按屏幕宽窄算好）
 */
const CardDetail = ({ slot, index, owner, catalog, skillIntros, style }) => {
  const cardType = catalog.cardTypes[slot.cardId];
  const name = cardType?.name ?? `卡种 #${slot.cardId}`;

  return (
    <aside className="hud-board hud-detail" style={style}>
      <div className="hud-detail__face">
        <CardFace metadataCID={cardType?.metadataCID} cardId={slot.cardId} name={name} className="w-full" />
      </div>

      <div className="hud-detail__text">
        <h2 className="hud-detail__name">
          {name}
          {catalog.elements[cardType?.elementId] && <ElementBadge name={catalog.elements[cardType.elementId]} />}
        </h2>
        <p className="hud-detail__owner">{owner} · 第 {index + 1} 张</p>
        <p className="hud-detail__points">
          原生值 {slot.pointsLeft} / {cardType?.nativePoints ?? '?'}
          {slot.pointsLeft === 0 ? '（已用完，本场不能再出）' : ''}
        </p>

        {/* 每个技能：名字、剩余次数、每次几 Mana（有每回合上限、全防御多回 Mana 的也写上），下面是介绍 */}
        {(cardType?.skills ?? []).map((skill, k) => (
          <div key={skill.skillId} className="hud-detail__skill">
            <p className="hud-detail__skill-title">
              {catalog.skills[skill.skillId]?.name ?? `技能 #${skill.skillId}`}
              {` · 剩 ${slot.usesLeft[k] ?? 0}/${skill.uses} 次 · 每次 ${skill.manaCost} Mana`}
              {skill.perRoundLimit ? ` · 每回合最多 ${skill.perRoundLimit} 次` : ''}
              {skill.manaRestore ? ` · 全防御时每次多回 ${skill.manaRestore} Mana` : ''}
            </p>
            {skillIntros[skill.skillId] && <p className="hud-detail__skill-intro">{skillIntros[skill.skillId]}</p>}
          </div>
        ))}
      </div>
    </aside>
  );
};

export default CardDetail;
