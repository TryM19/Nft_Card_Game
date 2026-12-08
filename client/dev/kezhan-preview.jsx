/**
 * 江湖客栈完整预览：复用正式 3D 战场和 BattleHud，用本地假数据展示出牌面板、HP、Mana、回合轴及规则。
 * 仅用于开发截图，倒计时固定；拿牌、分点、盖牌只修改 React 状态，不连接钱包或发起对局请求。
 * 打开 /dev/kezhan-preview.html；窄屏可用底部按钮打开出牌面板、规则或废弃区。
 */
import React, { useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';

import '../src/index.css';
import BattleScene from '../src/components/battle/BattleScene';
import BattleHud from '../src/components/battle/hud/BattleHud';
import { detailStyleOf, hudLayout } from '../src/components/battle/hud/layout';
import { sceneOf } from '../src/components/battle/scenes';
import { describePlays } from '../src/components/RoundResult';
import { syncSupports } from '../src/chain/move';

// 五张基础卡与 scene-preview 一致；补齐出牌面板计算费用所需的 extraPlayCost。
const CATALOG = {
  cardTypes: {
    2: {
      name: '熔炼金水', nativePoints: 5, elementId: 1, extraPlayCost: 0,
      skills: [{ skillId: 2, uses: 3, manaCost: 2 }],
    },
    3: {
      name: '枝叶剑', nativePoints: 5, elementId: 2, extraPlayCost: 0,
      skills: [{ skillId: 3, uses: 5, manaCost: 1 }],
    },
    4: {
      name: '水牢', nativePoints: 3, elementId: 3, extraPlayCost: 0,
      skills: [{ skillId: 4, uses: 2, manaCost: 5 }],
    },
    5: {
      name: '星火', nativePoints: 5, elementId: 4, extraPlayCost: 0,
      skills: [{ skillId: 5, uses: 3, manaCost: 3 }],
    },
    6: {
      name: '黄土', nativePoints: 1, elementId: 5, extraPlayCost: 0,
      skills: [{ skillId: 6, uses: 1, manaCost: 0 }],
    },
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

// 本地规则快照：完整相生、相克表供真实出牌面板和五行图读取。
const CONFIG = {
  version: 2,
  settings: { startHp: 100, supportMax: 3, supportTotalMax: 6 },
  bonuses: {},
  skillEffects: {
    2: [{ kind: 12, value: 5, duration: 2 }],
    3: [],
    4: [],
    5: [{ kind: 11, value: 3, duration: 0 }],
    6: [],
  },
  generation: { '1-3': 10, '3-2': 10, '2-4': 10, '4-5': 10, '5-1': 10 },
  counter: {
    '1-2': { attackBonus: 20, defenseCut: 15 },
    '2-5': { attackBonus: 20, defenseCut: 15 },
    '5-3': { attackBonus: 20, defenseCut: 15 },
    '3-4': { attackBonus: 20, defenseCut: 15 },
    '4-1': { attackBonus: 20, defenseCut: 15 },
  },
};

// 双方八张手牌、固定回合数、双方名字和技能说明均为预览数据。
const DECKS = [[5, 2, 3, 4, 6, 5, 2, 3], [4, 4, 5, 6, 2, 3, 5, 6]];
const ROUND = 3;
const NAMES = ['林间过客', '客栈掌柜'];
const SKILL_INTROS = { 2: '2 回合后治疗 5。', 3: '', 4: '', 5: '直接扣血 3。', 6: '' };
const INITIAL_PLAYS = [{ slot: 0, attack: 3, defense: 0, supportSlot: null, skillUses: [1] }];

// 第二回合的示例战报，正式 RoundResult 可直接读取。
const LOG = [{
  round: 2,
  moves: [
    [{ slot: 0, attack: 3, defense: 0, supportSlot: null, skillUses: [1] }],
    [{ slot: 0, attack: 0, defense: 2, supportSlot: null, skillUses: [0] }],
  ],
  result: {
    damageTaken: [4, 7],
    hp: [84, 76],
    mana: [12, 9],
    acted: [true, true],
  },
}];

/** 按卡种生成初始手牌状态；不读取链上卡组或资源服务。 */
const slotsOf = (cardIds) => cardIds.map((cardId) => ({
  cardId,
  pointsLeft: CATALOG.cardTypes[cardId].nativePoints,
  usesLeft: CATALOG.cardTypes[cardId].skills.map((skill) => skill.uses),
}));

const MY_SLOTS = slotsOf(DECKS[0]);
const THEIR_SLOTS = slotsOf(DECKS[1]);

/** 读取当前窗口大小与输入方式，供正式 HUD 布局算法使用。 */
const viewportOf = () => ({
  width: window.innerWidth,
  height: window.innerHeight,
  touch: window.matchMedia('(any-pointer: coarse)').matches,
});

/** 对预览不需要处理的通知直接返回。 */
const noop = () => {};

/** 用真实战场与 HUD 组合客栈第一屏，所有交互只影响当前页的假数据。 */
const Preview = () => {
  const scene = sceneOf('kezhan');
  const [viewport, setViewport] = useState(viewportOf);
  const [plays, setPlays] = useState(INITIAL_PLAYS);
  const [committed, setCommitted] = useState(false);
  const [drawer, setDrawer] = useState('');
  const [inspect, setInspect] = useState(null);
  const [alert, setAlert] = useState(null);
  const remoteRef = useRef(null);
  const myBoxRef = useRef(null);
  const theirBoxRef = useRef(null);
  const layout = hudLayout(viewport.width, viewport.height);

  // 宽高变化时同步镜头、HUD 栏宽与可走区域，不创建倒计时任务。
  useEffect(() => {
    /** 窗口尺寸变化后重新计算共用排版数据。 */
    const onResize = () => setViewport(viewportOf());

    window.addEventListener('resize', onResize);

    // 离开预览页时移除窗口监听。
    return () => window.removeEventListener('resize', onResize);
  }, []);

  /** 接收小人放进法阵的牌；已有三张或已盖牌时拒收。 */
  const deliverCard = (index) => {
    if (committed || plays.length >= 3 || plays.some((play) => play.slot === index)) return false;

    setPlays((current) => [...current, {
      slot: index,
      attack: 1,
      defense: 0,
      supportSlot: null,
      skillUses: MY_SLOTS[index].usesLeft.map(() => 0),
    }]);

    return true;
  };

  /** 拿回主牌时同步取消对它的辅助，防止剩余草稿引用已经移出的牌。 */
  const takeBackCard = (index) => setPlays((current) => (
    syncSupports(current.filter((play) => play.slot !== index))
  ));

  /** 点击盖牌或不出牌时，仅切换预览页中的盖牌状态。 */
  const commitPreview = (next) => {
    setPlays(next);
    setCommitted(true);
    setInspect(null);
  };

  /** 窄屏底部一次打开一份面板，再次点击同一按钮收起。 */
  const toggleDrawer = (name) => setDrawer((current) => (current === name ? '' : name));

  /** 把 3D 场地中的操作提示显示在同一套 HUD 提示条里。 */
  const showHint = (message) => setAlert({ type: 'info', message });

  const committedText = `你盖的是：${plays.length ? describePlays(plays, DECKS[0], CATALOG) : '本回合不出牌'}`;
  const inspectedSlots = inspect?.side === 'them' ? THEIR_SLOTS : MY_SLOTS;

  return (
    <div
      style={{ position: 'relative', width: '100vw', height: '100dvh', overflow: 'hidden', background: scene.page }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div style={{ position: 'absolute', inset: 0 }}>
        <BattleScene
          scene={scene}
          mySlots={MY_SLOTS}
          theirSlots={THEIR_SLOTS}
          catalog={CATALOG}
          skillIntros={SKILL_INTROS}
          myKind="ember"
          theirKind="starfox"
          myTable={plays.map((play) => play.slot)}
          myRound={ROUND}
          mySealed={committed}
          myTossed={false}
          myReplay={null}
          theirTable={[]}
          theirRound={ROUND}
          theirSealed
          canPick={!committed}
          blockedReason={committed ? '已盖牌，等待亮牌' : null}
          onDeliver={deliverCard}
          onTakeBack={takeBackCard}
          onHint={showHint}
          onInspect={setInspect}
          hits={null}
          ending={null}
          insets={layout.insets}
          frameDiscard={!viewport.touch}
          walkInsets={layout.walkInsets}
          remoteRef={remoteRef}
          onMyState={noop}
          myEffects={[]}
          theirEffects={[]}
          round={ROUND}
        />
      </div>

      <BattleHud
        scene={scene}
        layout={layout}
        touchDevice={viewport.touch}
        matchName="江湖客栈"
        round={ROUND}
        phase="盖牌期"
        countdown={18}
        phaseTotal={30}
        urgent={false}
        active
        training
        me={{
          name: NAMES[0], hp: 84, mana: 12, effects: [], timeouts: 0,
          status: committed ? '已盖牌' : '还没盖牌', boxRef: myBoxRef,
        }}
        them={{
          name: NAMES[1], hp: 76, mana: 9, effects: [], timeouts: 0,
          status: '已盖牌', boxRef: theirBoxRef,
        }}
        timeoutLimit={3}
        startHp={100}
        desk={{
          plays,
          setPlays,
          slots: MY_SLOTS,
          catalog: CATALOG,
          config: CONFIG,
          mana: 12,
          effects: [],
          round: ROUND,
          canCommit: true,
          busy: '',
          committed,
          revealed: false,
          committedText,
          needReveal: false,
          canSettle: false,
          missedMyReveal: false,
          onCommit: commitPreview,
          onReveal: noop,
          onSettle: noop,
          autoCommitLeft: 3,
        }}
        report={{ log: LOG, seat: 0, names: ['你', NAMES[1]], decks: DECKS }}
        discard={{ mySlots: MY_SLOTS, theirSlots: THEIR_SLOTS, theirName: NAMES[1], usedUpCount: 0 }}
        drawer={drawer}
        onToggleDrawer={toggleDrawer}
        forfeiting={false}
        alert={alert}
        detail={inspect && {
          slot: inspectedSlots[inspect.index],
          index: inspect.index,
          owner: inspect.side === 'me' ? '我的牌' : `${NAMES[1]}的牌`,
          skillIntros: SKILL_INTROS,
          style: detailStyleOf(layout, inspect.side),
        }}
      />
    </div>
  );
};

// 规则面板里的换场景导航只作用于内存路由，不切换到正式应用或请求服务器。
const root = ReactDOM.createRoot(document.getElementById('root'));

root.render(
  <MemoryRouter>
    <Preview />
  </MemoryRouter>,
);

// Vite 热更新开发入口前卸载旧根节点，避免同一容器重复 createRoot。
if (import.meta.hot) {
  import.meta.hot.dispose(() => root.unmount());
}
