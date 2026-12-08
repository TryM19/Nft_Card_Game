/**
 * 对战场景预览页（UI 重构 3.1，2026-11-09，开发用，不进游戏、不打包）：
 * 不连链、不开训练局，用假数据把 3D 战场画出来，方便改场景时截图看效果。
 * 打开 http://localhost:5173/dev/scene-preview.html?scene=xianshan（scene 不写就是仙山）。
 * 卡牌的数值用的是五张基础卡的真实数据（docs/基础卡牌-进度.md）；这一期做完就删掉整个 client/dev/ 文件夹。
 */
import React, { useRef } from 'react';
import ReactDOM from 'react-dom/client';

import BattleScene from '../src/components/battle/BattleScene';
import { sceneOf } from '../src/components/battle/scenes';

// 假的卡牌目录：五张基础卡（卡种 #2 ~ #6），属性编号随便定、名字对得上就行
const CATALOG = {
  cardTypes: {
    2: { name: '熔炼金水', nativePoints: 5, elementId: 1, skills: [{ skillId: 2, uses: 3, manaCost: 2 }] },
    3: { name: '枝叶剑', nativePoints: 5, elementId: 2, skills: [{ skillId: 3, uses: 5, manaCost: 1 }] },
    4: { name: '水牢', nativePoints: 3, elementId: 3, skills: [{ skillId: 4, uses: 2, manaCost: 5 }] },
    5: { name: '星火', nativePoints: 5, elementId: 4, skills: [{ skillId: 5, uses: 3, manaCost: 3 }] },
    6: { name: '黄土', nativePoints: 1, elementId: 5, skills: [{ skillId: 6, uses: 1, manaCost: 0 }] },
  },
  elements: { 1: '金', 2: '木', 3: '水', 4: '火', 5: '土' },
  skills: {
    2: { name: '熔炼金水' },
    3: { name: '枝叶剑' },
    4: { name: '水牢' },
    5: { name: '星火' },
    6: { name: '黄土' },
  },
};

/** 按卡种编号做一副 8 张的牌：剩下的原生值、技能次数都是满的 */
const deckOf = (cardIds) => cardIds.map((cardId) => ({
  cardId,
  pointsLeft: CATALOG.cardTypes[cardId].nativePoints,
  usesLeft: CATALOG.cardTypes[cardId].skills.map((skill) => skill.uses),
}));

const MY_SLOTS = deckOf([5, 2, 3, 4, 6, 5, 2, 3]);
const THEIR_SLOTS = deckOf([4, 4, 5, 6, 2, 3, 5, 6]);

// 宽屏电脑上对战页给 3D 战场留的边（和 Battle.jsx 宽屏时一样：右边留出出牌面板那一栏）
const INSETS = { top: 84, bottom: 84, side: 376 };
const WALK_INSETS = { top: 84, bottom: 84, left: 8, right: 376 };

/** 什么也不做（假数据里不处理拿牌、放牌这些操作） */
const noop = () => {};

/** 预览页：按网址里的 scene 参数选场景，铺满整页画 3D 战场 */
const Preview = () => {
  const remoteRef = useRef(null);
  const params = new URLSearchParams(window.location.search);
  const scene = sceneOf(params.get('scene') ?? 'xianshan');

  return (
    <div style={{ width: '100vw', height: '100vh', background: scene.page }}>
      <BattleScene
        scene={scene}
        mySlots={MY_SLOTS}
        theirSlots={THEIR_SLOTS}
        catalog={CATALOG}
        skillIntros={{}}
        myKind="ember"
        theirKind="starfox"
        myTable={[]}
        myRound={3}
        mySealed={false}
        myTossed={false}
        myReplay={null}
        theirTable={[]}
        theirRound={3}
        theirSealed={false}
        canPick
        blockedReason={null}
        onDeliver={noop}
        onTakeBack={noop}
        onHint={noop}
        onInspect={noop}
        hits={null}
        ending={null}
        insets={INSETS}
        frameDiscard
        walkInsets={WALK_INSETS}
        remoteRef={remoteRef}
        onMyState={noop}
        myEffects={[]}
        theirEffects={[]}
        round={3}
      />
    </div>
  );
};

ReactDOM.createRoot(document.getElementById('root')).render(<Preview />);
