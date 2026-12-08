/**
 * 回合横幅 / 结算签 / 胜负匾的预览页（UI 重构 3.4，2026-11-12，开发用，不进游戏、不打包）：
 * 不连链、不开训练局，用假数据在 3D 战场上面把这三样画出来，改样子时方便看、方便截图。
 * 打开 http://localhost:5173/dev/moments-preview.html，点下面一排按钮放哪一样；
 * 也可以在网址里写 ?show=banner1 / banner / banner29 / clash / win / lose / draw / cancelled 一打开就放，
 * 加 &bare=1 不画 3D 战场（只看这一层）、&training=1 胜负匾用训练局的两个按钮。
 * 这一期做完和 scene-preview 一起删掉（整个 client/dev/ 文件夹）。
 */
import React, { useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom/client';

import '../src/index.css';
import BattleScene from '../src/components/battle/BattleScene';
import ClashEffects from '../src/components/battle/hud/ClashEffects';
import EndScreen from '../src/components/battle/hud/EndScreen';
import RoundBanner from '../src/components/battle/hud/RoundBanner';
import { hudLayout } from '../src/components/battle/hud/layout';
import { sceneOf } from '../src/components/battle/scenes';

// 假的卡牌目录：五张基础卡（卡种 #2 ~ #6），和 scene-preview 里的一样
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

// 双方带的 8 张牌的卡种编号（我、对手）
const DECKS = [
  [5, 2, 3, 4, 6, 5, 2, 3],
  [4, 4, 5, 6, 2, 3, 5, 6],
];

/** 按卡种编号做一副 8 张的牌：剩下的原生值、技能次数都是满的 */
const slotsOf = (cardIds) => cardIds.map((cardId) => ({
  cardId,
  pointsLeft: CATALOG.cardTypes[cardId].nativePoints,
  usesLeft: CATALOG.cardTypes[cardId].skills.map((skill) => skill.uses),
}));

// 假的一回合结算记录：我出星火（被枝叶剑辅助、克制对手、用了 1 次直接扣血的技能），
// 对手出水牢防御（被克制）和熔炼金水（用了 1 次「2 回合后治疗」的技能），我还触发了一个属性组合
const ENTRY = {
  round: 3,
  moves: [
    [
      { slot: 0, attack: 3, defense: 0, supportSlot: null, skillUses: [1] },
      { slot: 2, attack: 0, defense: 0, supportSlot: 0, skillUses: [0] },
    ],
    [
      { slot: 0, attack: 0, defense: 2, supportSlot: null, skillUses: [0] },
      { slot: 4, attack: 2, defense: 0, supportSlot: null, skillUses: [1] },
    ],
  ],
  details: [
    { multiplier: [130, 0], counter: [120, 0], countered: [100, 0] },
    { multiplier: [100, 100], counter: [100, 100], countered: [85, 100] },
  ],
  result: { acted: [true, true] },
  combos: [{ seat: 0, byElement: true, a: 4, b: 2 }],
};

// 假的技能效果：星火直接扣血 3，熔炼金水 2 回合后治疗 5
const SKILL_EFFECTS = {
  5: [{ kind: 11, value: 3, duration: 0 }],
  2: [{ kind: 12, value: 5, duration: 2 }],
};

// 下面那排按钮：show 的值 → 按钮上的字
const BUTTONS = [
  ['banner1', '第 1 回合'],
  ['banner', '第 3 回合'],
  ['banner29', '第 29 回合'],
  ['clash', '结算签'],
  ['win', '胜利'],
  ['lose', '失败'],
  ['draw', '平局'],
  ['cancelled', '取消'],
  ['', '收起'],
];

// 横幅的三种：第几回合
const BANNER_ROUNDS = { banner1: 1, banner: 3, banner29: 29 };

// 胜负匾下面那行字
const END_DETAIL = {
  win: '对方 HP 归零 · 第 12 回合 · 你 HP 34，训练师 HP 0',
  lose: '你的 HP 归零 · 第 9 回合 · 你 HP 0，训练师 HP 41.5',
  draw: '打满 30 回合 · 第 30 回合 · 你 HP 56，训练师 HP 56',
  cancelled: '',
};

/** 什么也不做（假数据里不处理拿牌、放牌这些操作） */
const noop = () => {};

/** 预览页：3D 战场垫在下面，上面按选的放横幅 / 结算签 / 胜负匾 */
const Preview = () => {
  const params = new URLSearchParams(window.location.search);
  const scene = sceneOf(params.get('scene') ?? 'xianshan');
  const bare = params.get('bare') === '1';
  const training = params.get('training') === '1';
  const remoteRef = useRef(null);
  const [shown, setShown] = useState({ kind: params.get('show') ?? '', key: 0 }); // 现在放的是哪一样；换 key 重放
  const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight });
  const layout = hudLayout(size.width, size.height);

  // 窗口大小变了：重新排
  useEffect(() => {
    /** 记下新的窗口大小 */
    const onResize = () => setSize({ width: window.innerWidth, height: window.innerHeight });

    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  /** 放 kind 这一样（同一样再点一次是重放） */
  const show = (kind) => setShown({ kind, key: Date.now() });

  const { kind, key } = shown;
  const bannerRound = BANNER_ROUNDS[kind];
  const ended = ['win', 'lose', 'draw', 'cancelled'].includes(kind);

  return (
    <div style={{ position: 'relative', width: '100vw', height: '100vh', overflow: 'hidden', background: scene.page }}>
      {!bare && (
        <div style={{ position: 'absolute', inset: 0 }}>
          <BattleScene
            scene={scene}
            mySlots={slotsOf(DECKS[0])}
            theirSlots={slotsOf(DECKS[1])}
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
            ending={kind === 'win' || kind === 'lose' ? kind : null}
            insets={layout.insets}
            frameDiscard
            walkInsets={layout.walkInsets}
            remoteRef={remoteRef}
            onMyState={noop}
            myEffects={[]}
            theirEffects={[]}
            round={3}
          />
        </div>
      )}

      {bannerRound && (
        <RoundBanner
          key={key}
          scene={scene}
          layout={layout}
          round={bannerRound}
          seconds={28}
          onDone={() => show('')}
        />
      )}

      {kind === 'clash' && (
        <ClashEffects
          key={key}
          scene={scene}
          layout={layout}
          entry={ENTRY}
          seat={0}
          decks={DECKS}
          catalog={CATALOG}
          skillEffects={SKILL_EFFECTS}
        />
      )}

      {ended && (
        <EndScreen
          key={key}
          scene={scene}
          layout={layout}
          outcome={kind}
          detail={END_DETAIL[kind]}
          onBack={() => show('')}
          backTitle={training ? '回训练场' : '回大厅'}
          extra={training ? { title: '再练一局', onClick: () => show(kind) } : null}
        />
      )}

      {/* 下面一排按钮：点哪个放哪个（盖在最上面，胜负匾出来以后也点得到） */}
      <div
        style={{
          position: 'absolute',
          left: '50%',
          bottom: 8,
          zIndex: 100,
          display: 'flex',
          gap: 6,
          transform: 'translateX(-50%)',
        }}
      >
        {BUTTONS.map(([name, label]) => (
          <button
            key={label}
            type="button"
            data-show={name}
            style={{
              padding: '4px 10px',
              font: '13px sans-serif',
              color: '#fff',
              background: 'rgba(0, 0, 0, 0.6)',
              border: '1px solid rgba(255, 255, 255, 0.4)',
              borderRadius: 4,
            }}
            onClick={() => show(name)}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
};

ReactDOM.createRoot(document.getElementById('root')).render(<Preview />);
