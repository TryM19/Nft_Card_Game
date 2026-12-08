/**
 * 灵契仙山完整预览：复用正式 3D 战场和 BattleHud，用本地假数据展示出牌面板、HP、Mana、回合轴及规则。
 * 仅用于开发截图，倒计时固定；拿牌、分点、盖牌只修改 React 状态，不连接钱包或发起对局请求。
 * 打开 /dev/xianshan-preview.html；加 ?art=candidates 可用候选插画查看真实棋盘手牌和出牌面板。
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';

import '../src/index.css';
import BattleScene from '../src/components/battle/BattleScene';
import { avatarById } from '../src/avatars/catalog';
import BattleHud from '../src/components/battle/hud/BattleHud';
import { CardArtContext } from '../src/components/CardFace';
import { skillIntroOf } from '../src/components/battle/CardDetail';
import { CARD_ART_CANDIDATES } from './card-art-candidates';
import { detailStyleOf, hudLayout } from '../src/components/battle/hud/layout';
import { sceneOf } from '../src/components/battle/scenes';
import { describePlays } from '../src/components/RoundResult';
import { syncSupports } from '../src/chain/move';
import CardCastCaption from '../src/components/battle/cinematics/CardCastCaption';
import { castsOfRound } from '../src/components/battle/cinematics/cardCinematics';
import { hasSkillFilm, useCastSequence } from '../src/components/battle/cinematics/useCastSequence';
import './cast-review.css';

// 卡种、属性、技能编号和各卡次数按建卡脚本 l1-rebuild-fire、l1-basic-cards。
const CATALOG = {
  cardTypes: {
    1: {
      name: '火人', nativePoints: 5, elementId: 1, extraPlayCost: 0,
      skills: [{ skillId: 1, uses: 3, perRoundLimit: 0, manaCost: 2 }],
    },
    2: {
      name: '熔炼金水', nativePoints: 5, elementId: 2, extraPlayCost: 0,
      skills: [{ skillId: 2, uses: 3, perRoundLimit: 1, manaCost: 2 }],
    },
    3: {
      name: '枝叶剑', nativePoints: 5, elementId: 3, extraPlayCost: 0,
      skills: [{ skillId: 3, uses: 5, perRoundLimit: 1, manaCost: 1 }],
    },
    4: {
      name: '水牢', nativePoints: 3, elementId: 4, extraPlayCost: 0,
      skills: [{ skillId: 4, uses: 2, perRoundLimit: 1, manaCost: 5 }],
    },
    5: {
      name: '星火', nativePoints: 5, elementId: 1, extraPlayCost: 0,
      skills: [{ skillId: 5, uses: 3, perRoundLimit: 1, manaCost: 3 }],
    },
    6: {
      name: '黄土', nativePoints: 1, elementId: 5, extraPlayCost: 0,
      skills: [{ skillId: 6, uses: 1, perRoundLimit: 1, manaCost: 0 }],
    },
  },
  elements: { 1: '火', 2: '金', 3: '木', 4: '水', 5: '土' },
  skills: {
    1: { name: '点火', description: '攻击会使敌人进入着火状态' },
    2: { name: '熔炼金水', description: '向敌方施加高温金水，造成灼伤，无视防御扣除敌方 HP' },
    3: { name: '枝叶剑', description: '将枝叶化为锐利的剑，刺向敌方，无法躲避，扣除敌方 HP' },
    4: { name: '水牢', description: '限制敌方无法行动' },
    5: { name: '星火', description: '点燃对方，造成持续伤害' },
    6: { name: '黄土', description: '使用后要等几回合才生效，恢复自己的 HP 和 Mana' },
  },
};

// 本地规则快照：完整相生、相克表供真实出牌面板和五行图读取。
const CONFIG = {
  version: 3,
  settings: { startHp: 100, supportMax: 3, supportTotalMax: 6 },
  bonuses: {},
  skillEffects: {
    1: [{ kind: 2, value: 2, duration: 2 }],
    2: [{ kind: 11, value: 3, duration: 0 }],
    3: [{ kind: 11, value: 2, duration: 0 }],
    4: [{ kind: 6, value: 0, duration: 1 }],
    5: [{ kind: 2, value: 3, duration: 2 }],
    6: [{ kind: 12, value: 5, duration: 2 }, { kind: 13, value: 5, duration: 2 }],
  },
  generation: { '2-4': 10, '4-3': 10, '3-1': 10, '1-5': 10, '5-2': 10 },
  counter: {
    '2-3': { attackBonus: 20, defenseCut: 15 },
    '3-5': { attackBonus: 20, defenseCut: 15 },
    '5-4': { attackBonus: 20, defenseCut: 15 },
    '4-1': { attackBonus: 20, defenseCut: 15 },
    '1-2': { attackBonus: 20, defenseCut: 15 },
  },
};

// 双方八张手牌、固定回合数、双方名字和技能说明均为预览数据。
const DECKS = [[5, 1, 2, 3, 4, 6, 5, 2], [4, 1, 5, 6, 2, 3, 5, 6]];
const ROUND = 3;
const castReview = new URLSearchParams(window.location.search).has('cg');
const reviewSeat = castReview && new URLSearchParams(window.location.search).get('seat') === '1' ? 1 : 0;
const previewCompanion = avatarById(new URLSearchParams(window.location.search).get('companion')).id;

// 同一公开回合里双方各出三张，每张实际发动一次技能。
const reviewPlay = (slot, defense = false) => ({
  slot, attack: defense ? 0 : 1, defense: defense ? 1 : 0, supportSlot: null, skillUses: [1],
});

const reviewEntry = {
  round: ROUND, result: { acted: [true, true] },
  moves: [
    [reviewPlay(1, true), reviewPlay(3), reviewPlay(0)],
    [reviewPlay(4), reviewPlay(0), reviewPlay(3)],
  ],
};
const reviewShots = castsOfRound({ entry: reviewEntry, decks: DECKS, catalog: CATALOG, seat: reviewSeat, skillEffects: CONFIG.skillEffects });
const playableShots = reviewShots.filter(hasSkillFilm);
const requestedSkill = new URLSearchParams(window.location.search).get('skill');
const firstShot = playableShots.find((shot) => shot.film === requestedSkill) ?? playableShots[0];
const reviewTables = [reviewSeat, 1 - reviewSeat].map((side) => reviewEntry.moves[side].map((play) => play.slot));
const NAMES = ['云间过客', '守山灵'];
const SKILL_INTROS = Object.fromEntries(
  Object.keys(CATALOG.skills).map((id) => [id, skillIntroOf(CATALOG, CONFIG, id)]),
);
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

const MY_SLOTS = slotsOf(DECKS[reviewSeat]);
const THEIR_SLOTS = slotsOf(DECKS[1 - reviewSeat]);

/** 读取当前窗口大小与输入方式，供正式 HUD 布局算法使用。 */
const viewportOf = () => ({
  width: window.innerWidth,
  height: window.innerHeight,
  touch: window.matchMedia('(any-pointer: coarse)').matches,
});

/** 对预览不需要处理的通知直接返回。 */
const noop = () => {};

/** 用真实战场与 HUD 组合仙山第一屏，所有交互只影响当前页的假数据。 */
const Preview = () => {
  const scene = sceneOf('xianshan');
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
  const [ready, setReady] = useState(false);
  const receiveReady = useCallback((_, loaded) => setReady(loaded), []);
  const [take, setTake] = useState({ key: 0, shot: firstShot });
  const [still, setStill] = useState(null);
  const shots = take.shot ? [take.shot] : playableShots;
  const { cast, skip } = useCastSequence(castReview && ready ? { key: take.key, shots } : null, still);
  const selectedShot = take.shot ?? cast?.shot ?? firstShot;

  /** 重播所选技能，或按双方实际出牌顺序检查六组对象间的动作。 */
  const audition = (shot, hold = null) => {
    setAlert(null);
    setStill(hold);
    setTake((current) => ({ key: current.key + 1, shot }));
  };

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
          onSceneReady={castReview ? receiveReady : undefined}
          cast={cast}
          mySlots={MY_SLOTS}
          theirSlots={THEIR_SLOTS}
          catalog={CATALOG}
          skillIntros={SKILL_INTROS}
          myKind={previewCompanion}
          theirKind="starfox"
          myTable={castReview ? [] : plays.map((play) => play.slot)}
          myRound={ROUND}
          mySealed={committed}
          myTossed={false}
          myReplay={castReview ? { round: ROUND, slots: reviewTables[0] } : null}
          theirTable={castReview ? reviewTables[1] : []}
          theirRound={ROUND}
          theirSealed={!castReview}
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
        matchName="灵契仙山"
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
      {castReview && (
        <>
          {cast && <CardCastCaption cast={cast} onSkip={skip} myKind={previewCompanion} theirKind="starfox" />}
          <div className="cast-review" role="group" aria-label="卡牌技能演出审核">
            <div className="cast-review__cards">
              {reviewShots.map((item) => (
                <button key={item.key} type="button" aria-pressed={selectedShot === item} disabled={!hasSkillFilm(item)}
                  onClick={() => audition(item)}>{item.name === item.activation.name ? item.name : `${item.name} · ${item.activation.name}`}
                  {!hasSkillFilm(item) && <small>待导入</small>}</button>
              ))}
            </div>
            <div className="cast-review__transport">
              <button type="button" disabled={!selectedShot} onClick={() => audition(selectedShot)}>播放技能</button>
              <button type="button" disabled={!firstShot} onClick={() => audition(null)}>连播 {playableShots.length} 个技能</button>
              <button type="button" disabled={!selectedShot} onClick={() => audition(selectedShot, 0.35)}>看出手</button>
              <button type="button" disabled={!selectedShot} onClick={() => audition(selectedShot, 0.73)}>看受术</button>
              {cast && still !== null && <input type="range" aria-label="演出进度" min="0" max="100" value={Math.round(still * 100)}
                onChange={(event) => setStill(Number(event.target.value) / 100)} />}
            </div>
          </div>
        </>
      )}
    </div>
  );
};

// 规则面板里的换场景导航只作用于内存路由，不切换到正式应用或请求服务器。
// 一批图片会触发多次模块更新。复用这个入口的 React 根节点，避免反复占用同一容器。
const root = import.meta.hot?.data.root ?? ReactDOM.createRoot(document.getElementById('root'));
if (import.meta.hot) {
  import.meta.hot.data.root = root;
  // 模块移除后清空 Vite 保存的引用，再次进入时创建新的根节点。
  import.meta.hot.prune((data) => {
    data.root?.unmount();
    delete data.root;
  });
}
const candidateMode = new URLSearchParams(window.location.search).get('art') === 'candidates';
const cardArt = candidateMode ? Object.fromEntries(CARD_ART_CANDIDATES.map((card) => [card.id, card])) : null;

root.render(
  <MemoryRouter>
    <CardArtContext.Provider value={cardArt}>
      <Preview />
    </CardArtContext.Provider>
  </MemoryRouter>,
);

