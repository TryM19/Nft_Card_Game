/**
 * 对战页的一张牌（对战改造第 4 步）：卡面、名字、剩下的原生值、每个技能剩下的次数。
 * 原生值用完的牌本场失效，变灰不能点；selected 时加紫色边框（本回合要出的牌）。
 */
import React from 'react';

import CardFace from './CardFace';

/** 一张牌：cardType 是卡种，slot 是这局里的状态 { pointsLeft, usesLeft[] }，skillName(编号) 给出技能名 */
const BattleCard = ({ cardType, slot, skillName, selected, onClick }) => {
  const used = slot.pointsLeft === 0;
  const clickable = onClick && !used;

  return (
    <button
      type="button"
      onClick={clickable ? onClick : undefined}
      className={`flex flex-col w-24 sm:w-28 rounded-md p-1 text-left bg-black/50 border-2 transition
        ${selected ? 'border-siteViolet' : 'border-transparent'}
        ${used ? 'opacity-40' : ''} ${clickable ? 'hover:border-siteViolet/60 cursor-pointer' : 'cursor-default'}`}
      title={used ? '原生值用完了，这张牌本场失效' : undefined}
    >
      <CardFace metadataCID={cardType?.metadataCID} cardId={slot.cardId} name={cardType?.name ?? `#${slot.cardId}`} />
      <p className="font-rajdhani font-bold text-white text-sm mt-1 truncate">
        {cardType?.name ?? `卡种 #${slot.cardId}`}
      </p>
      <p className="font-rajdhani text-yellow-300 text-xs">
        原生值 {slot.pointsLeft} / {cardType?.nativePoints ?? '?'}
      </p>
      {cardType?.skills.map((skill, k) => (
        <p key={skill.skillId} className="font-rajdhani text-siteWhite text-xs truncate">
          {skillName(skill.skillId)} {slot.usesLeft[k] ?? 0}/{skill.uses}
        </p>
      ))}
    </button>
  );
};

export default BattleCard;
