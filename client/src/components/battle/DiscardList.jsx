/**
 * 废弃区列表（前端美化第 3 步，10-31，用户：手机上在「出牌面板」按钮上面再加一个「废弃区」按钮，点开就能看）：
 * 双方原生值用完、本场不能再出的牌，每张一个灰掉的小卡面 + 卡名 + 第几张。
 * 窄屏的对战页用它（底部抽屉）；宽屏不用，3D 场地上法阵右边就摆着废弃区。这个文件不依赖 three.js。
 * 10-31 第三次：只有触屏设备（手机、平板）有这个按钮和抽屉；电脑上看场地右下方（我的）、右上方（对手的）的废弃区
 * 11-11（UI 重构 3.3）：外观换成界面的黑漆金线板（样式在 hud/hud.css 的 hud-discard），内容没改
 */
import React from 'react';

import CardFace from '../CardFace';

/** 一方的废弃区：标题（带张数）、用完的牌，没有就写「还没有用完的牌」。title：标题；slots：这一方 8 张牌；catalog：卡种 */
const DiscardSide = ({ title, slots, catalog }) => {
  const usedUp = slots
    .map((slot, index) => ({ slot, index }))
    .filter(({ slot }) => slot.pointsLeft === 0);

  return (
    <section className="hud-board hud-discard" aria-label={title}>
      <header className="hud-board__head">
        <h2 className="hud-board__title">{title}（{usedUp.length}）</h2>
      </header>
      {usedUp.length === 0 && <p className="hud-discard__empty">还没有用完的牌</p>}

      <div className="hud-discard__grid">
        {usedUp.map(({ slot, index }) => {
          const cardType = catalog.cardTypes[slot.cardId];
          const name = cardType?.name ?? `卡种 #${slot.cardId}`;

          return (
            <div key={index} className="hud-discard__item">
              <CardFace
                metadataCID={cardType?.metadataCID}
                cardId={slot.cardId}
                name={name}
                className="w-full opacity-70 grayscale"
              />
              <span className="hud-discard__name">{name}</span>
              <span className="hud-discard__slot">第 {index + 1} 张</span>
            </div>
          );
        })}
      </div>
    </section>
  );
};

/** 双方的废弃区。mySlots / theirSlots：双方 8 张牌；theirName：对手的昵称；catalog：卡种 */
const DiscardList = ({ mySlots, theirSlots, theirName, catalog }) => (
  <>
    <DiscardSide title="我的废弃区" slots={mySlots} catalog={catalog} />
    <DiscardSide title={`${theirName}的废弃区`} slots={theirSlots} catalog={catalog} />
  </>
);

export default DiscardList;
