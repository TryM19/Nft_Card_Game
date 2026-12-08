/**
 * Battle —— 对战页（路由 "/battle/:matchId"）
 * 对战改造第 4 步（10-27）整页重写：从旧合约的「一张卡 + 攻击 / 防御按钮」换成新规则（docs/对战改造-进度.md）。
 *   - 上面是对手：HP、Mana、身上的效果、8 张牌（剩下的原生值和技能次数在链上是公开的）
 *   - 中间是回合、阶段、倒计时、双方盖牌 / 亮牌的状态、上一回合的结果
 *   - 下面是我：出牌面板（最多 3 张，分攻防、选技能次数）、我的 8 张牌（点选要出的牌）、我的 HP / Mana
 *
 * 一回合的流程：盖牌（先把出牌内容和随机数存进浏览器，再交哈希）→ 双方都盖了或盖牌期过了，页面自动亮牌
 * → 该亮的都亮了合约自动结算；期限过了还卡着（没人盖牌、对方盖了不亮），页面自动推进（settle）。
 * 盖牌、亮牌、推进都看时间：按 pending 模拟、自己给 gas 上限（chain/tx.js，问题集第 1、2 条）；
 * 倒计时按「本机时间 + 估算的链和本机的时差」（chain/useMatch.js，问题集第 3 条）。
 * 自动亮牌、推进也要在钱包里确认；拒绝了就本回合不再自动弹，改成显示按钮手动点。
 *
 * 前端美化第 3 步（10-30）：整页换成 3D 战场（components/battle/BattleScene），原来那两排 2D 卡牌去掉，界面叠在 3D 上面——
 *   左上对手、左下我（HP、Mana、效果），右边一栏是回合和倒计时、出牌面板、上回合结果。
 *   选牌改由小人做：左键点牌小人去拿，拿着牌走进战场中间的法阵（或左键点法阵）放下才算选上（deliverCard）；分点数、盖牌还在面板上。
 *   一回合结算出来，桌上对面那半摆出对手这回合亮的牌停一会儿（回放，不挡我拿下一回合的牌），受伤的一方小人播受击动画。
 * 10-31（用户）：去掉法阵中间的桌子，出的牌直接摆在法阵里，亮了牌甩出去（回放时我这半也甩着我亮过的牌，我一去拿牌就收回）；
 *   卡面加技能介绍（skillIntros）；鼠标指着的牌在画面边上放大显示（components/battle/CardDetail）
 * 10-31 第二次（用户）：双方原生值用完的牌摆到法阵右边的废弃区（3D 场地上）；窄屏在「出牌面板」按钮上面加「废弃区」按钮，
 *   点开是底部抽屉，列出双方用完的牌（components/battle/DiscardList）
 * 10-31 第三次（用户）：电脑上不要「废弃区」按钮——我的废弃区在战场右下方、对手的在右上方，鼠标移上去展开（BattleScene）；
 *   按钮只在手机、平板（触屏）的窄屏上有。电脑上镜头一定把两摞包进画面（frameDiscard）
 * 11-01（对战动画第 3 项）：新回合开始时画面正中放回合横幅（components/battle/RoundBanner）；对局结束时先让最后一回合回放完、
 *   小人播了胜负动作，再弹出带进场动画的胜负画面（components/battle/EndScreen），最后一回合的牌一直摆在法阵里
 * 11-02（五行玩法第 3 步）：规则合约 v2 的对局，出牌草稿多一个 supportSlot（辅助哪张），盖牌按这局的版本编码；
 *   拿回桌上的牌时辅助自动跟着调整（syncSupports）；血条按这局的开局 HP 算，HP 可能有小数；
 *   v2 的对局在出牌面板下面放五行相生相克小图（components/WuxingChart）；回放一回合时冒出相生、克制、组合的特效
 *   （components/battle/ClashEffects）
 * 11-03（问题集第 14 条）：胜负画面那行的 HP 最少显示 0（formatHp）
 * 11-03（前端美化 2.2）：双方的小人用资源服务里存的选择（avatars/api 的 useAvatarChoice），没选过还按地址算
 * 11-05（用户：电脑上小人能走的地方只有手机屏幕那么大，要自适应、整个屏幕都能走）：按屏幕宽窄算出小人要避开的界面（walkInsets），
 *   交给 3D 战场，能走的范围是画面里看得见的地面减掉这些
 * 11-06（训练场第 6 步，docs/训练场-进度.md）：同一个页面也用来打训练局（路由 "/training/:matchId"，training = true）。
 *   训练局不上链：对局从训练服务读（training/useTrainingMatch.js，返回的样子和 useMatch 一样，下面的显示部分共用），
 *   盖牌、认输发给训练服务（不用钱包），没有亮牌期和推进（双方都盖了训练服务马上结算），不连小人走动的 WebSocket；
 *   我固定是 0 号座位，不用连钱包；对手是 NPC「训练师」，双方的小人用训练局里记的；胜负画面的按钮是「再练一局」「回训练场」
 * 11-06（用户：牌放进法阵就算出牌，不用再额外点左键「盖牌」）：盖牌期还剩 AUTO_COMMIT_LEFT 秒时，法阵里有牌、出牌合法、
 *   还没盖，就自动按法阵里的牌盖牌（链上对局在钱包里确认，训练局直接交给训练服务）；之前还能放牌、拿回、改点数，也能先点按钮
 * 11-09（UI 重构 3.1，docs/UI重构-进度.md）：战场换成场景（components/battle/scenes.js，先做了「灵契仙山」）：
 *   换战场页选的 battleGround 现在是场景 id，3D 战场自己画天光、云海、台面；页面不再铺战场背景图，
 *   只在 3D 出来之前用场景的底色垫着（旧的图片战场 id 自动换成仙山）
 * 11-10（UI 重构 3.2，docs/UI重构-进度.md）：叠在 3D 上面的界面换成仙山那一版的布局和材质（用户 11-09 选的）：
 *   左上是我、右上是对方（血量玉璧和名字牌），顶部正中是回合轴，右边一栏是出牌面板，最下面是「本回合不出牌」、法力珠、主按钮「立契」；
 *   左边一栏是「战报 / 五行 / 规则」三块挂牌。界面拆到 components/battle/hud/（BattleHud），这个页面只管对局的状态和发交易，
 *   把算好的东西传给它；界面怎么排、镜头让出多少也挪到 hud/layout.js（hudLayout）。这一步只换外观，下面这些逻辑都没动，
 *   只有两处跟着布局改：窄屏底部的两个抽屉开关（panelOpen、discardOpen）合成一个 drawer（多了一个「规则」抽屉）；
 *   还读不到对局时的那一屏（message）从黑底紫按钮换成场景的底色
 * 11-12（UI 重构 3.4，docs/UI重构-进度.md）：回合横幅、结算特效、胜负画面换成仙山材质，新的三个组件在 components/battle/hud/
 *   （RoundBanner、ClashEffects、EndScreen；原来 components/battle/ 下面那三个文件没动）。这个页面只改了三行引入的路径，
 *   并给这三个组件多传 scene、layout；逻辑没动
 * 11-17（仙山首次加载调优，问题集第 21 条）：3D 战场画过首帧后才开始回合横幅，避免懒加载期间动画先结束；
 *   仙山还等待静态纹理加载完成或失败；卡面服务另算，不改变回合期限和自动盖牌 / 亮牌 / 推进。
 */
import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';

import { describePlays } from '../components/RoundResult';
import { skillIntroOf } from '../components/battle/CardDetail';
import EndScreen from '../components/battle/hud/EndScreen';
import RoundBanner from '../components/battle/hud/RoundBanner';
import ClashEffects from '../components/battle/hud/ClashEffects';
import CardCastCaption from '../components/battle/cinematics/CardCastCaption';
import { useBattleReplay } from '../components/battle/cinematics/useBattleReplay';
import BattleHud from '../components/battle/hud/BattleHud';
import { detailStyleOf, hudLayout } from '../components/battle/hud/layout';
import { hudVars } from '../components/battle/hud/theme';
import { useAvatarChoice } from '../avatars/api';
import { DEFAULT_AVATAR } from '../avatars/catalog';
import { useGlobalContext } from '../context';
import { getAssets } from '../assets/assetStore';
import { sceneOf } from '../components/battle/scenes';
import { playAudio, sparcle } from '../utils/animation';
import { battleContractAt, L1_CHAIN_ID, TRAINING_API_URL } from '../chain/config';
import { formatHp, sameAddress, ZERO_ADDRESS } from '../chain/format';
import {
  COMMIT_WINDOW, commitPhaseOver, endReasonLabel, MATCH_STATUS, REVEAL_WINDOW, revealDeadlineOf, seatOf,
} from '../chain/matches';
import {
  checkPlays,
  clearMoveRecords,
  commitHashOf,
  encodeMove,
  loadMoveRecord,
  MAX_PLAYS_PER_ROUND,
  randomSalt,
  saveMoveRecord,
  syncSupports,
} from '../chain/move';
import { gasLimitFor, sendContractTx } from '../chain/tx';
import { useMatch } from '../chain/useMatch';
import { useAvatarSync } from '../sync/useAvatarSync';
import { commitTrainingMove, forfeitTraining, loadTrainingRecord, startTraining } from '../training/api';
import { useTrainingMatch } from '../training/useTrainingMatch';

// 3D 战场（前端美化第 3 步）：three.js 比较大，进对战页时才加载
const BattleScene = lazy(() => import('../components/battle/BattleScene'));
// 看着对局打完时（11-01 对战动画第 3 项）：结算出来以后过多久小人播胜负动作（受击播完）、过多久弹出胜负画面（头上的数字飘完）
const FINALE_MS = [1400, 2200];

// gas 上限（只按实际用掉的收费，上限会抬高发交易要的最低余额，见问题集第 2 条）。10-27 本机实测：
// 盖牌约 6 万（大小固定）；第一个亮牌约 24 万，最后一个亮牌连带结算 14 万 ~ 44 万；推进 7 万 ~ 13 万
const COMMIT_GAS = 150_000n;
// 亮牌、推进先按 latest 估算（chain/tx.js 的 gasLimitFor），估不出来才用下面这个上限；最少给 30 万
const REVEAL_GAS_FALLBACK = 3_000_000n;
const SETTLE_GAS_FALLBACK = 3_000_000n;
const MIN_GAS = 300_000n;
// 期限过后几秒去自动推进：开房的人（座位 0）先，另一方晚 5 秒，双方都开着页面时少一笔白发的交易
const SETTLE_DELAY = [1, 6];
// 本机时钟比链快几秒时，模拟会说「还没到期限」，过 3 秒再试
const RETRY_ERRORS = ['NothingToSettle', 'RevealNotOpen'];
const REJECTED = '你在钱包里拒绝了这次请求'; // chain/wallet.js 的 walletErrorMessage 对 4001 的翻译
// 盖牌期还剩几秒时自动盖牌（11-06，用户选的「盖牌期快结束时自动盖」）：留出在钱包里确认的时间
const AUTO_COMMIT_LEFT = 10;

/** 卡牌（ref 挂着的元素）在页面上的中心坐标，受伤爆炸特效从这里放出 */
const coordsOf = (ref) => {
  const { left, top, width, height } = ref.current.getBoundingClientRect();
  return { pageX: left + width / 2, pageY: top + height / 2 };
};

/** 什么时候可以推进（秒）：有人盖了还没亮 → 亮牌截止时间；否则（没人盖牌）→ 盖牌截止时间 */
const settleDueAt = (match) => {
  const pendingReveal = [0, 1].some((i) => match.committed[i] && !match.revealed[i]);
  return pendingReveal ? revealDeadlineOf(match) : match.commitDeadline;
};

/**
 * 是不是只有自己盖了牌还没亮（对方没盖，或者盖了也亮了）。亮牌期过后这时推进就是判自己负，
 * 自己不去推、也不显示「推进」按钮，等对方推（问题集第 5 条）；双方都没亮是平局，谁推都行
 */
const onlyIMissedReveal = (match, seat) => match.committed[seat] && !match.revealed[seat]
  && !(match.committed[1 - seat] && !match.revealed[1 - seat]);

/** 对战页。training 为 true 时打的是训练局（11-06，见文件开头） */
const Battle = ({ training = false }) => {
  const { matchId: matchIdParam } = useParams();
  const matchId = training ? matchIdParam : Number(matchIdParam); // 训练局的编号是随机的十六进制字符串
  const navigate = useNavigate();

  const {
    walletClient,
    player,
    catalog,
    catalogError,
    blockNumber,
    clockOffset,
    showAlert,
    setShowAlert,
    battleGround,
  } = useGlobalContext();

  const battle = catalog?.battle;
  // 两个 hook 都调用（hook 不能按条件调用），不用的那个传空、什么都不做：链上对局读链，训练局读训练服务（11-06）
  const chainView = useMatch(training ? null : battle, matchId, blockNumber, catalog, clockOffset);
  const trainingView = useTrainingMatch(training ? matchId : null);
  const { match, config, log, now, error, reload } = training ? trainingView : chainView;
  const trainingRecord = training ? loadTrainingRecord(matchId) : null; // 训练钥匙和开局时的选择
  const [plays, setPlays] = useState([]); // 本回合要出的牌（草稿，盖牌成功后清空）
  const [busy, setBusy] = useState(''); // 正在发的交易：commit / reveal / settle / forfeit
  const [manual, setManual] = useState(false); // 本回合在钱包里拒绝过自动交易：改成手动点按钮
  const [bannerDone, setBannerDone] = useState(0); // 回合开始横幅放完的最后一个回合（11-01 对战动画第 3 项）
  const [readySceneKey, setReadySceneKey] = useState(null); // 画过首帧的对局 / 场景，避免 3D 加载时横幅先结束
  const [finale, setFinale] = useState(0); // 对局结束后的收尾（11-01）：0 还没开始，1 小人播胜负动作，2 弹出胜负画面
  const [viewportWidth, setViewportWidth] = useState(window.innerWidth); // 窗口宽度，决定界面怎么排（10-30 第三版自适应）
  const [viewportHeight, setViewportHeight] = useState(window.innerHeight);
  // 窄屏时底部开着哪个抽屉：'' 都没开 / panel 出牌面板 / discard 废弃区（10-31 第二次）/ menu 规则（11-10）。
  // 11-10：原来是 panelOpen、discardOpen 两个开关（一次只开一个），加了「规则」抽屉以后合成一个
  const [drawer, setDrawer] = useState('');
  const [inspect, setInspect] = useState(null); // 放大说明框显示哪张牌 { side: 'me' / 'them', index }（10-31）
  // 是不是触屏设备（手机、平板：主要的输入是手指）。10-31 第三次：只有触屏才显示「废弃区」按钮，电脑上看场地上的废弃区
  const [touchDevice] = useState(() => window.matchMedia?.('(pointer: coarse)').matches ?? false);
  const busyRef = useRef(false); // 同一时间只发一笔（state 更新有延迟，用 ref 挡住连发）
  const attempted = useRef(new Set()); // 自动亮牌 / 推进已经试过的「回合:种类」
  const sawActive = useRef(false); // 这个页面有没有看到过对局在进行（打开时就已经结束了的，直接弹胜负画面，11-01）
  const myBoxRef = useRef();
  const oppBoxRef = useRef();
  const { ui } = getAssets(); // 音效（可以来自资源服务；11-10 起界面不再用教程的两张头像图）
  const scene = sceneOf(battleGround); // 这局用的场景（11-09：换战场页选的，旧的图片战场换成默认的仙山）
  const sceneReadyKey = `${training ? 'training' : 'chain'}:${matchId}:${scene.id}`;
  const currentSceneKey = useRef(sceneReadyKey);
  currentSceneKey.current = sceneReadyKey;

  /** 只接收当前对局和场景的首帧通知，旧场景晚到的回调不能打开新场景的横幅。 */
  const receiveSceneReady = useCallback((key, ready) => {
    if (key !== currentSceneKey.current) return;

    setReadySceneKey((current) => (ready ? key : current === key ? null : current));
  }, []);

  // 我的座位：训练局里我固定是 0 号（不用连钱包）；链上对局按钱包地址认
  let seat = -1;

  if (training) seat = match ? 0 : -1;
  else if (match && player) seat = seatOf(match, player.account);

  const opp = 1 - seat;
  const active = match?.status === MATCH_STATUS.ACTIVE;
  const round = match?.round ?? 0;
  const roundKey = `${training ? 'training' : battle}/${matchId}/${round}`;
  const latestRoundKey = useRef(roundKey);
  latestRoundKey.current = roundKey;
  // 链上对局里我和对手的钱包地址（训练局没有，不连小人走动的同步、不去资源服务查小人）
  const chainSeat = !training && seat >= 0;
  // 小人走动的实时同步（前端美化第 3 步）：盖牌期整段不发我的位置，对方看不出我去拿了哪张牌
  const inCommitPhase = active && !commitPhaseOver(match, now);

  const { remoteRef, sendMyState } = useAvatarSync({
    battle,
    matchId,
    me: chainSeat ? player.account : null,
    opponent: chainSeat ? match.players[opp] : null,
    enabled: chainSeat && !inCommitPhase,
  });

  // 双方的小人（前端美化 2.2，11-03）：用资源服务里存的选择，没选过就按地址算一款。
  // 训练局（11-06）：用训练局里记的（我的是开局时带上的选择，NPC 的是训练服务随机给的）
  const myChoice = useAvatarChoice(chainSeat ? player.account : null);
  const theirChoice = useAvatarChoice(chainSeat ? match.players[opp] : null);
  const myKind = training ? match?.avatars?.[0] ?? DEFAULT_AVATAR : myChoice;
  const theirKind = training ? match?.avatars?.[1] ?? DEFAULT_AVATAR : theirChoice;

  /** 弹提示条 */
  const notify = (type, message) => setShowAlert({ status: true, type, message });

  /** 成功盖牌后收起本次草稿，给小屏让出施法牌和受术者的位置。等待提示只属于提交时的回合。 */
  const finishCommit = (chosen) => {
    if (latestRoundKey.current !== roundKey) return;
    setPlays([]);
    setDrawer((open) => (open === 'panel' ? '' : open));
    setShowAlert({
      status: true,
      type: 'info',
      message: chosen.length ? `已盖牌（${chosen.length} 张），等${training ? '训练师' : '对方'}` : '已盖牌：本回合不出牌',
      commitRound: roundKey,
    });
  };

  /**
   * 本回合出牌记录在浏览器里的位置（链、对战合约、对局、回合、我）。
   * 训练局（11-06）也记一份，只是给「你盖的是」和桌上的牌用（亮牌由训练服务做，不靠它）
   */
  const recordWhere = () => (training
    ? { chainId: 'training', battle: TRAINING_API_URL, matchId, round, player: 'me' }
    : { chainId: L1_CHAIN_ID, battle, matchId, round, player: player.account });

  /** 发一笔对战合约的交易：同一时间只发一笔，成功后马上重读。返回 { ok } 或 { error }（由调用方决定怎么提示） */
  const runTx = async (kind, functionName, args, options) => {
    if (busyRef.current) return { skipped: true };
    busyRef.current = true;
    setBusy(kind);

    try {
      await sendContractTx(walletClient, battleContractAt(battle), functionName, args, options);
      reload();
      return { ok: true };
    } catch (err) {
      return { error: err };
    } finally {
      busyRef.current = false;
      setBusy('');
    }
  };

  /** 训练局（11-06）：发一个请求给训练服务（同一时间只发一个，和 runTx 一样），成功后马上重读。返回 { ok } 或 { error } */
  const runTraining = async (kind, call) => {
    if (busyRef.current) return { skipped: true };
    busyRef.current = true;
    setBusy(kind);

    try {
      await call();
      reload();
      return { ok: true };
    } catch (err) {
      return { error: err };
    } finally {
      busyRef.current = false;
      setBusy('');
    }
  };

  /**
   * 训练局盖牌（11-06）：出牌内容直接交给训练服务（训练服务先收着、不给 NPC 看，双方都盖了马上结算）；
   * 浏览器里也记一份，「你盖的是」和桌上的牌用
   */
  const commitTraining = async (chosen) => {
    const move = encodeMove(chosen, match.rulesVersion);
    saveMoveRecord(recordWhere(), { move, plays: chosen });

    const result = await runTraining(
      'commit',
      () => commitTrainingMove(matchId, { token: trainingRecord?.token, round, move }),
    );

    if (result.ok) {
      finishCommit(chosen);
    } else if (result.error) {
      notify('failure', result.error.message);
    }
  };

  /** 盖牌：先把出牌内容和随机数存进浏览器（存不进去就不盖，否则亮不了会被判负），再交哈希。chosen 为空 = 本回合不出牌 */
  const commit = async (chosen) => {
    if (training) {
      await commitTraining(chosen);
      return;
    }

    const where = recordWhere();
    const move = encodeMove(chosen, match.rulesVersion);
    const salt = randomSalt();

    if (!saveMoveRecord(where, { move, salt, plays: chosen })) {
      notify('failure', '浏览器存不了出牌记录（无痕模式或禁用了站点数据？），盖了牌也亮不了、会被判负，请换个正常窗口再玩');
      return;
    }

    const result = await runTx(
      'commit',
      'commitMove',
      [BigInt(matchId), commitHashOf({ ...where, move, salt })],
      { gas: COMMIT_GAS },
    );

    if (result.ok) {
      finishCommit(chosen);
    } else if (result.error) {
      notify('failure', result.error.message);
    }
  };

  /** 亮牌：拿出浏览器里存的出牌内容和随机数交上去；找不到记录就亮不了 */
  const reveal = async () => {
    const record = loadMoveRecord(recordWhere());

    if (!record) {
      notify('failure', '找不到本回合的出牌记录（换了浏览器或清了缓存），亮不了牌，亮牌期过后会被判负');
      return { done: true };
    }

    const args = [BigInt(matchId), record.move, record.salt];

    const gas = await gasLimitFor(
      walletClient,
      battleContractAt(battle),
      'revealMove',
      args,
      { fallback: REVEAL_GAS_FALLBACK, minimum: MIN_GAS },
    );

    return runTx('reveal', 'revealMove', args, { gas });
  };

  /** 推进：期限过了没人推进时结算本回合（没人盖牌），或者判盖了牌不亮的人负 */
  const settle = async () => {
    const args = [BigInt(matchId)];

    const gas = await gasLimitFor(
      walletClient,
      battleContractAt(battle),
      'settle',
      args,
      { fallback: SETTLE_GAS_FALLBACK, minimum: MIN_GAS },
    );

    return runTx('settle', 'settle', args, { gas });
  };

  /** 认输：先确认，对手直接获胜（训练局发给训练服务，11-06） */
  const forfeit = async () => {
    // eslint-disable-next-line no-alert
    if (!window.confirm(training ? '确定认输吗？训练师直接获胜。' : '确定认输吗？对手直接获胜，你的卡牌解锁。')) return;

    const result = training
      ? await runTraining('forfeit', () => forfeitTraining(matchId, trainingRecord?.token))
      : await runTx('forfeit', 'forfeit', [BigInt(matchId)]);

    if (result.error) notify('failure', result.error.message);
  };

  /** 训练局打完了「再练一局」（11-06）：用同样的卡组、同样的对手预设再开一局；没有开局记录就回训练场重新选 */
  const trainAgain = async () => {
    if (!trainingRecord) {
      navigate('/training');
      return;
    }

    try {
      const { deck, npcPreset, nickname, avatar, address } = trainingRecord;
      const id = await startTraining({ deck, npcPreset, nickname, avatar, address });
      navigate(`/training/${id}`);
    } catch (err) {
      notify('failure', err.message);
    }
  };

  /**
   * 自动做一次（每回合每种只自动一次）：钱包里拒绝了就本回合改成手动；本机时钟比链快、还没到期限，过 3 秒再试；
   * 其它失败（网络等）提示并在 5 秒后再试
   */
  const runAuto = async (key, action) => {
    if (attempted.current.has(key)) return;
    attempted.current.add(key);
    const result = await action();
    if (!result?.error) return;
    const err = result.error;

    if (RETRY_ERRORS.includes(err.errorName)) {
      setTimeout(() => attempted.current.delete(key), 3000);
    } else if (err.message === REJECTED) {
      setManual(true);
      notify('info', '你拒绝了自动发的交易，本回合请手动点「亮牌」或「推进」');
    } else {
      notify('failure', err.message);
      setTimeout(() => attempted.current.delete(key), 5000);
    }
  };

  // 换回合了：恢复自动；上一回合没盖出去的牌也清掉（桌上的牌飞回牌位）
  useEffect(() => {
    setManual(false);
    setPlays([]);
  }, [round]);

  // 窗口大小变了（拉窗口、手机转屏）：重新排界面
  useEffect(() => {
    /** 记下新的窗口宽高 */
    const onResize = () => {
      setViewportWidth(window.innerWidth);
      setViewportHeight(window.innerHeight);
    };

    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // 窄屏：小人往桌上放了牌、或者自动交易被拒绝要手动点时，自动打开底部抽屉（10-31 第二次：废弃区开着就先关上，两个抽屉不叠在一起）
  useEffect(() => {
    if (plays.length === 0 && !manual) return;
    setDrawer('panel');
  }, [plays.length, manual]);

  // 自动亮牌、自动推进（每秒和每个新块检查一次）。训练局没有亮牌和推进，训练服务自己结算（11-06）
  useEffect(() => {
    if (training || !active || seat < 0 || !walletClient || busy || manual) return;
    const over = commitPhaseOver(match, now);

    if (match.committed[seat] && !match.revealed[seat] && over && now <= revealDeadlineOf(match)) {
      runAuto(`${round}:reveal`, reveal);
      return;
    }

    if (over && now >= settleDueAt(match) + SETTLE_DELAY[seat] && !onlyIMissedReveal(match, seat)) {
      runAuto(`${round}:settle`, settle);
    }
  }, [match, now, seat, walletClient, busy, manual]);

  // 自动盖牌（11-06，用户：牌放进法阵就算出牌，不用再额外点「盖牌」）：盖牌期还剩 AUTO_COMMIT_LEFT 秒时，
  // 法阵里有牌、这回合还没盖，就按法阵里的牌盖（链上对局要在钱包里确认，训练局直接交给训练服务）。每回合只自动试一次：
  // 出牌不合法（比如 Mana 不够）就不盖、提示原因（不合法的牌链上按「没行动」算，白白浪费一回合）；钱包里拒绝了也不再弹，可以自己点按钮。
  // 法阵里没牌就不自动盖，和原来一样：自己点「本回合不出牌」，或者不盖算超时
  useEffect(() => {
    if (!active || seat < 0 || !catalog || !config || busy || plays.length === 0 || match.committed[seat]) return;
    if (!training && !walletClient) return;
    const left = match.commitDeadline - now;
    if (left > AUTO_COMMIT_LEFT || commitPhaseOver(match, now)) return;

    const key = `${round}:commit`;
    if (attempted.current.has(key)) return;
    attempted.current.add(key);

    // 和出牌面板一样按规则先检查（PlayPanel 的 checkPlays），不合法就不盖
    const mine = match.state.players[seat];

    const check = checkPlays({
      plays,
      slots: mine.slots,
      cardTypes: catalog.cardTypes,
      skills: catalog.skills,
      elements: catalog.elements,
      mana: mine.mana,
      effects: mine.effects,
      round,
      config,
    });

    if (!check.ok) {
      notify('failure', `盖牌期只剩 ${left} 秒，法阵里的出牌不合法，没有自动盖牌：${check.problem}`);
      return;
    }

    notify('info', `盖牌期还剩 ${left} 秒，按法阵里的 ${plays.length} 张牌自动盖牌${training ? '' : '，请在钱包里确认'}`);
    commit(plays);
  }, [match, now, seat, plays, busy, walletClient, config]);

  // 对局结束（或房间取消）：删掉浏览器里这局的出牌记录（训练局的记录换个位置删，11-06）
  useEffect(() => {
    if (training && match && !active) {
      clearMoveRecords({ chainId: 'training', battle: TRAINING_API_URL, matchId, player: 'me' });
    } else if (!training && match && !active && match.status !== MATCH_STATUS.WAITING && player && battle) {
      clearMoveRecords({ chainId: L1_CHAIN_ID, battle, matchId, player: player.account });
    }
  }, [match?.status]);

  // 还在等人加入（比如刷新了页面）就回开房页
  useEffect(() => {
    if (match?.status === MATCH_STATUS.WAITING) navigate('/create-battle');
  }, [match?.status]);

  // 真实出牌与演出共用结算公开记录。玩家可以在回放期间操作新一轮。
  const sceneReady = readySceneKey === sceneReadyKey;
  const { playback, hits, cast, skip, fresh: freshEntry, last, showingCasts } = useBattleReplay({
    log, match, catalog, skillEffects: config?.skillEffects, seat, owner: `${training ? 'training' : battle}/${matchId}/${seat}`,
    enabled: scene.id === 'xianshan', ready: sceneReady, readError: error,
    onImpact: (hit) => {
      const wounded = [hit.me && myBoxRef, hit.them && oppBoxRef].filter((ref) => ref?.current);
      playAudio(wounded.length ? ui.explosion : ui.defenseSound);
      wounded.forEach((ref) => sparcle(coordsOf(ref)));
    },
  });

  // 对局结束的收尾（11-01 对战动画第 3 项）：看着打完的，先让最后一回合回放（牌甩上桌、受击、头上飘数字），
  // 再让小人播胜负动作（FINALE_MS[0]），最后弹出胜负画面（FINALE_MS[1]）；打开页面时就已经结束了，直接弹
  useEffect(() => {
    if (!match) return undefined;

    if (active) {
      sawActive.current = true;
      return undefined;
    }

    if (!sawActive.current) {
      setFinale(2);
      return undefined;
    }

    if (scene.id === 'xianshan' && (playback || freshEntry)) return undefined;
    const timers = FINALE_MS.map((ms, i) => setTimeout(() => setFinale(i + 1), ms));
    return () => timers.forEach((timer) => clearTimeout(timer));
  }, [active, Boolean(match), scene.id, scene.id === 'xianshan' && Boolean(playback || freshEntry)]);

  /** 小人把第 index 张牌放到了桌上：加进本回合要出的牌（默认分 1 点攻击、不是辅助）；桌上已经 3 张就不收，返回 false */
  const deliverCard = (index) => {
    if (plays.some((play) => play.slot === index)) return true;

    if (plays.length >= MAX_PLAYS_PER_ROUND) {
      notify('info', '法阵里已经 3 张了，每回合最多出 3 张');
      return false;
    }

    setPlays((list) => [...list, { slot: index, attack: 1, defense: 0, supportSlot: null, skillUses: [] }]);
    return true;
  };

  /** 小人从桌上拿回了第 index 张牌：从本回合要出的牌里去掉（辅助它的牌变回普通出牌） */
  const takeBackCard = (index) => setPlays((list) => syncSupports(list.filter((play) => play.slot !== index)));

  // ---- 还不能显示对局的几种情况 ----
  // 回哪里：训练局回训练场，链上对局回大厅（11-06）
  const backTitle = training ? '回训练场' : '回大厅';
  const backPath = training ? '/training' : '/create-battle';

  /** 页面中间的一段提示文字，带「回大厅」（训练局是「回训练场」）按钮；11-10 起底色、按钮跟着场景（样式在 hud.css） */
  const message = (text) => (
    <div className="relative w-screen h-[100dvh] overflow-hidden" style={{ background: scene.page }}>
      <div className="hud hud-message" style={hudVars(scene)}>
        <p className="hud-message__text">{text}</p>
        <button type="button" className="hud-button" onClick={() => navigate(backPath)}>{backTitle}</button>
      </div>
    </div>
  );

  if (catalogError) return message(catalogError);
  if (training && trainingView.gone) return message('这局训练已经没有了（训练服务重启过，或者打完超过 30 分钟了），回训练场再开一局吧');
  if (error && !match) return message(training ? `读不到这局训练：${error}` : `读不到对局 #${matchId}：${error}`);
  if (!match || !catalog || (!training && !player) || !match.state) return message(training ? '读取训练局…' : '读取对局…');
  if (seat < 0) return message(`你不在对局 #${matchId} 里`);

  const me = match.state.players[seat];
  const them = match.state.players[opp];
  const over = commitPhaseOver(match, now);
  const revealDeadline = revealDeadlineOf(match);
  let phase = '已结束';
  let countdown = 0;

  if (active && !over) {
    phase = '盖牌期';
    countdown = match.commitDeadline - now;
  } else if (active && training) {
    phase = '结算中'; // 训练局没有亮牌期：盖牌期过了（或双方都盖了）训练服务马上结算，页面下一次读到就是新回合（11-06）
  } else if (active && now <= revealDeadline) {
    phase = '亮牌期';
    countdown = revealDeadline - now;
  } else if (active) {
    phase = '等推进';
  }

  /** 一方本回合的状态：已亮牌 / 已盖牌 / 还没盖牌 */
  const sideStatus = (side) => (match.revealed[side] ? '已亮牌' : match.committed[side] ? '已盖牌' : '还没盖牌');
  const canCommit = active && !over && !match.committed[seat];
  // 亮牌、推进只有链上对局有（训练局由训练服务自己结算，11-06）
  const chainActive = active && !training;
  const needReveal = chainActive && match.committed[seat] && !match.revealed[seat] && over && now <= revealDeadline;
  const canSettle = chainActive && over && now > settleDueAt(match) && !onlyIMissedReveal(match, seat);
  const missedMyReveal = chainActive && over && now > revealDeadline && onlyIMissedReveal(match, seat);
  const myRecord = match.committed[seat] ? loadMoveRecord(recordWhere()) : null;
  const alertCurrent = !showAlert?.commitRound || (showAlert.commitRound === roundKey && active && !over);

  // 对局的结果：win / lose / draw / cancelled，还在打是空的（11-01：原来是标题文字，现在标题在 EndScreen 里按结果写）
  let outcome = '';

  if (match.status === MATCH_STATUS.CANCELLED) outcome = 'cancelled';
  else if (match.status === MATCH_STATUS.FINISHED) {
    if (sameAddress(match.winner, ZERO_ADDRESS)) outcome = 'draw';
    else outcome = sameAddress(match.winner, match.players[seat]) ? 'win' : 'lose'; // 训练局不一定连了钱包，按我座位上的地址比（11-06）
  }

  // 胜负画面标题下面那行：结束原因、第几回合、双方最后的 HP
  const endDetail = match.status === MATCH_STATUS.FINISHED
    ? `${endReasonLabel(match.endReason)} · 第 ${round} 回合 · 你 HP ${formatHp(me.hp)}，${match.nicknames[opp] || '对手'} HP ${formatHp(them.hp)}`
    : '';

  // ---- 3D 战场要的东西（前端美化第 3 步） ----
  // 桌上（10-31 起是法阵里摆牌的地方）摆什么：我这半是我本回合要出的牌（盖了牌就是浏览器里记着的那几张）；
  // 对面那半平时是对手本回合已经亮了的牌，回放上一回合时是他上一回合亮的牌。回放不挡我拿牌：新回合的盖牌期正是从结算那一刻开始的
  /** 一方亮的牌（出牌列表）→ 摆上桌的是第几张牌；没亮、格式不对是空的 */
  const slotsOf = (move) => (Array.isArray(move) ? move.map((play) => play.slot) : []);

  // 新记录到达的首帧立即摆牌。终局最后一副桌牌在胜负画面下面保留。
  const shownEntry = playback?.entry ?? freshEntry ?? (!active && sawActive.current ? last : null);
  const currentEntry = log.find((entry) => entry.round === round && !entry.result);
  const myTable = match.committed[seat] ? slotsOf(myRecord?.plays) : plays.map((play) => play.slot);
  const theirEntry = shownEntry ?? currentEntry;
  const theirTable = slotsOf(theirEntry?.moves[opp]);
  // 回放时我这半也甩着我上一回合亮的牌（10-31；我一去拿新一回合的牌就收回手里，见 BattleScene）
  const myReplay = shownEntry ? { round: shownEntry.round, slots: slotsOf(shownEntry.moves[seat]) } : null;

  // 回合开始横幅（11-01 对战动画第 3 项）：这一回合还没放过、还在盖牌期里、没在回放上一回合的结算
  // （刚结算出来先回放：牌甩上桌、受击、头上飘数字，回放完了再放横幅）；11-17 起还要先等当前战场画过首帧。
  const showBanner = sceneReady && active && !over && round > bannerDone && !playback && !freshEntry;

  // 技能介绍（10-31，用户：卡面上加技能介绍）：技能编号 → 「技能说明。这局规则里的效果」，卡面和放大说明框都用
  const skillIntros = Object.fromEntries(
    Object.keys(catalog.skills).map((id) => [id, skillIntroOf(catalog, config, Number(id))]),
  );

  // 现在能不能让小人拿牌；不能的话点牌时提示原因
  const canPick = canCommit && busy !== 'commit';
  let blockedReason = '';

  if (!active) blockedReason = '对局已经结束了';
  else if (match.committed[seat]) blockedReason = '已经盖牌了，下一回合再出';
  else if (over) blockedReason = '盖牌期过了，等下一回合';
  else if (busy === 'commit') blockedReason = '正在盖牌';

  // 小人的胜负动作：赢的跳、输的趴，平局不播。11-01：看着打完的，等最后一回合的受击播完（finale ≥ 1）才播
  const ending = finale >= 1 && (outcome === 'win' || outcome === 'lose') ? outcome : null;
  // 界面按窗口大小排（10-30 第三版自适应，用户：任何设备都要有最佳观看体验；11-10 布局换成仙山那一版，算法挪到 hud/layout.js）：
  //   宽屏（≥ 1024）左右各一栏，镜头左右各留出一栏的宽，战场还是在正中；
  //   窄屏（手机、平板竖屏）面板收成底部抽屉，上面一排变紧凑；很矮的屏（手机横屏）上下留得更少
  const layout = hudLayout(viewportWidth, viewportHeight);
  // 镜头取景要让出的地方、小人能走的范围要避开的界面（11-05，用户：电脑上小人要整个屏幕都能走）
  const { insets, walkInsets } = layout;
  // 放大的卡牌说明放在哪（10-31；11-10 宽屏从左边上下居中挪到左下角，原来的位置现在是挂牌和战报）
  const detailStyle = detailStyleOf(layout, inspect?.side);

  // 双方一共几张原生值用完的牌（10-31 第二次，窄屏「废弃区」按钮上显示）
  const usedUpCount = [...me.slots, ...them.slots].filter((slot) => slot.pointsLeft === 0).length;

  /** 窄屏：开关底部的一个抽屉（出牌面板 / 废弃区 / 规则）；一次只开一个，开着的再点一下是收起（10-31 第二次，11-10 合成一个） */
  const toggleDrawer = (name) => setDrawer((current) => (current === name ? '' : name));

  // 这个阶段一共多少秒（11-10）：回合轴上那炷香按「还剩几秒 / 一共几秒」烧；没有倒计时的阶段是 0
  let phaseTotal = 0;
  if (phase === '盖牌期') phaseTotal = COMMIT_WINDOW;
  if (phase === '亮牌期') phaseTotal = REVEAL_WINDOW;
  // 盖牌期只剩最后几秒（到了自动盖牌的时候）：回合轴上的秒数变成朱砂色
  const urgent = phase === '盖牌期' && countdown <= AUTO_COMMIT_LEFT;

  const theirName = match.nicknames[opp] || '对手';
  // 盖了牌以后右边那张小笺上的话：盖的是什么；这个浏览器里没有出牌记录时是警告
  let committedText = '你已盖牌，但这个浏览器里没有本回合的出牌记录，亮不了牌（亮牌期过后会被判负）';

  if (myRecord) {
    committedText = `你盖的是：${myRecord.plays.length ? describePlays(myRecord.plays, match.decks[seat], catalog) : '本回合不出牌'}`;
  }

  /** 手动点「亮牌」（自动亮牌在钱包里被拒绝以后）：失败了提示原因 */
  const revealByHand = () => reveal().then((result) => result?.error && notify('failure', result.error.message));

  /** 手动点「推进」：失败了提示原因 */
  const settleByHand = () => settle().then((result) => result?.error && notify('failure', result.error.message));

  return (
    // 底色用场景的颜色（3D 出来之前垫着，11-09 起不再铺战场背景图），3D 战场铺在上面；
    // 高度用 100dvh：手机浏览器的地址栏收起、展开时也正好占满一屏
    <div className="relative w-screen h-[100dvh] overflow-hidden select-none" style={{ background: scene.page }}>
      {/* 3D 战场铺满整页；右键交给小人走路，不弹浏览器菜单 */}
      <div className="absolute inset-0" onContextMenu={(event) => event.preventDefault()}>
        <Suspense fallback={null}>
          <BattleScene
            scene={scene}
            sceneReadyKey={sceneReadyKey}
            onSceneReady={receiveSceneReady}
            mySlots={me.slots}
            theirSlots={them.slots}
            catalog={catalog}
            skillIntros={skillIntros}
            myKind={myKind}
            theirKind={theirKind}
            myTable={myTable}
            myRound={round}
            mySealed={match.committed[seat] && !match.revealed[seat]}
            myTossed={match.revealed[seat]}
            myReplay={myReplay}
            theirTable={theirTable}
            theirRound={theirEntry?.round ?? round}
            theirSealed={!shownEntry && match.committed[opp] && !match.revealed[opp]}
            canPick={canPick}
            blockedReason={blockedReason}
            onDeliver={deliverCard}
            onTakeBack={takeBackCard}
            onHint={(text) => notify('info', text)}
            onInspect={setInspect}
            hits={hits}
            cast={cast}
            ending={ending}
            insets={insets}
            frameDiscard={!touchDevice}
            walkInsets={walkInsets}
            remoteRef={remoteRef}
            onMyState={sendMyState}
            myEffects={me.effects}
            theirEffects={them.effects}
            round={round}
          />
        </Suspense>
      </div>

      {/* 回合开始横幅（11-01）：画面正中拉开一条横幅，写第几回合、盖牌期还剩几秒；不挡鼠标。
          11-12（UI 重构 3.4）：横幅、结算特效、胜负画面换成 hud/ 下面的新样子（展开的手卷、盖印的绢签、黑漆金字匾），
          所以多传 scene（颜色）和 layout（界面的大小）。11-17 起先等 3D 首帧，再按原来的回合和回放条件播放。 */}
      {showBanner && (
        <RoundBanner
          key={round}
          scene={scene}
          layout={layout}
          round={round}
          seconds={Math.max(0, match.commitDeadline - now)}
          onDone={() => setBannerDone((current) => Math.max(current, round))}
        />
      )}

      {/* 结算特效（11-02 五行玩法 3.5）：回放的时候冒出这回合的相生、克制、组合（v1 的对局没有明细，不显示）；不挡鼠标 */}
      {cast && <CardCastCaption cast={cast} onSkip={skip} myKind={myKind} theirKind={theirKind} />}
      {playback && !showingCasts && shownEntry?.details && (
        <ClashEffects
          key={playback.key}
          scene={scene}
          layout={layout}
          entry={shownEntry}
          seat={seat}
          decks={match.decks}
          catalog={catalog}
          skillEffects={config?.skillEffects}
        />
      )}

      {/* 界面（11-10 换成仙山那一版，components/battle/hud/BattleHud）：左上我、右上对方、顶部正中回合轴、
          右边出牌面板和主按钮、左边「战报 / 五行 / 规则」；窄屏是上面一排 + 底部抽屉。提示条、认输、换场景也在里面。
          受伤特效的位置（myBoxRef、oppBoxRef）挂在双方的玉璧那一块上 */}
      <BattleHud
        scene={scene}
        layout={layout}
        touchDevice={touchDevice}
        matchName={match.name}
        round={round}
        phase={phase}
        countdown={countdown}
        phaseTotal={phaseTotal}
        urgent={urgent}
        active={active}
        training={training}
        me={{
          name: training ? match.nicknames[seat] : player.nickname,
          hp: me.hp,
          mana: me.mana,
          effects: me.effects,
          timeouts: match.timeouts[seat],
          status: sideStatus(seat),
          boxRef: myBoxRef,
        }}
        them={{
          name: theirName,
          hp: them.hp,
          mana: them.mana,
          effects: them.effects,
          timeouts: match.timeouts[opp],
          status: sideStatus(opp),
          boxRef: oppBoxRef,
        }}
        timeoutLimit={match.timeoutLimit}
        startHp={config?.settings?.startHp}
        desk={{
          plays,
          setPlays,
          slots: me.slots,
          catalog,
          config,
          mana: me.mana,
          effects: me.effects,
          round,
          canCommit,
          busy,
          committed: match.committed[seat],
          revealed: match.revealed[seat],
          committedText,
          needReveal,
          canSettle,
          missedMyReveal,
          onCommit: commit,
          onReveal: revealByHand,
          onSettle: settleByHand,
          autoCommitLeft: AUTO_COMMIT_LEFT,
        }}
        report={{ log, seat, names: ['你', theirName], decks: match.decks }}
        discard={{ mySlots: me.slots, theirSlots: them.slots, theirName, usedUpCount }}
        drawer={drawer}
        onToggleDrawer={toggleDrawer}
        onForfeit={active ? forfeit : undefined}
        forfeiting={busy === 'forfeit'}
        alert={showAlert?.status && alertCurrent ? showAlert : null}
        // 放大的卡牌说明（10-31）：鼠标指着的牌（没有就看小人拿着、要去拿的那张），卡面上的小字看不清时看这里。
        // 11-11（UI 重构 3.3）：原来在这个页面里单独画，现在交给界面那一层画（同一套黑漆金线板）
        detail={inspect && {
          slot: (inspect.side === 'me' ? me : them).slots[inspect.index],
          index: inspect.index,
          owner: inspect.side === 'me' ? '我的牌' : `${theirName}的牌`,
          skillIntros,
          style: detailStyle,
        }}
      />

      {/* 对局结束：胜负、原因、双方最后的 HP。11-01 换成带进场动画的胜负画面；
          看着打完的，等最后一回合回放完、小人播了胜负动作才弹（finale = 2） */}
      {outcome && finale >= 2 && (
        <EndScreen
          scene={scene}
          layout={layout}
          outcome={outcome}
          detail={endDetail}
          onBack={() => navigate(backPath)}
          backTitle={backTitle}
          extra={training ? { title: '再练一局', onClick: trainAgain } : null}
        />
      )}
    </div>
  );
};

/** 两种对局都按编号重新挂载，上一局的施法队列、胜负画面及读链快照不会串到新局。 */
const BattleRoute = ({ training = false }) => {
  const { matchId } = useParams();
  return <Battle key={matchId} training={training} />;
};

/** 训练入口复用同一个战场和出牌回放。 */
export const TrainingBattle = () => <BattleRoute training />;

export default BattleRoute;
