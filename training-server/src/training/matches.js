/**
 * 训练局（训练场第 5 步，11-06）：存在内存里，流程照对战合约 CardBattle，规则数值照开局时读的链上快照。
 * 用户 11-06 定的（docs/训练场-进度.md 第 1、2 节）：
 *   - 玩家是 0 号座位、NPC 是 1 号；玩家的 8 张随便选（只要是能上场的卡种），NPC 的按预设组
 *   - 每回合盖牌期 30 秒（和真对局一样）；没有亮牌期：双方都盖了马上结算。盖牌就是把出牌内容交给训练服务，NPC 看不到
 *   - 盖牌期过了玩家还没盖 → 这回合玩家算没行动、超时 +1；连续超时到上限（链上对战合约的 timeoutLimit）判负；
 *     盖了牌超时就清零（和合约的 _resolveRound 一样）。NPC 每回合想 3 ~ 10 秒再盖，不会超时、不会认输
 *   - 出牌不用钱包：开局时给一把训练钥匙，盖牌、认输都要带上
 *   - 只存在内存里：训练服务重启就没了；打完的留 30 分钟（能回来看结果）
 * 读对局（view）返回的样子和游戏前端从链上读出来的一样（chain/data.js 的 loadMatch / loadMatchConfig / loadMatchLog），
 * 对战页的显示部分基本不用改。
 *
 * 时间都按服务器的时钟：now() 是毫秒；对局里的期限和链上一样用秒。计时器用传进来的 schedule / cancel（测试时换成假的）。
 */
import { randomBytes } from 'node:crypto';

import { TrainingError } from '../errors.js';
import { chooseMove } from '../npc/strategy.js';
import { createRuleTables, OUTCOME, resolveRound, startMatch, VALUE_SCALE } from '../rules/engine.js';
import { decodeMove, toClientPlays } from '../rules/move.js';
import { buildNpcDeck, DECK_SIZE } from './presets.js';

export const COMMIT_WINDOW = 30; // 盖牌期（秒），和对战合约一样
export const NPC_THINK_MS = [3000, 10000]; // NPC 每回合想多久（毫秒，随机）
export const KEEP_FINISHED_MS = 30 * 60 * 1000; // 打完的对局留多久
export const MAX_MATCHES = 200; // 同时最多存多少局（防止被刷爆内存）

// 对局状态、结束原因（和对战合约的 Status、EndReason 一样）
export const STATUS = { ACTIVE: 2, FINISHED: 3 };
export const END_REASON = { NONE: 0, RULES: 1, TIMEOUT: 2, FORFEIT: 4 };

// 玩家、NPC 在对局里的「地址」：训练局不上链，只是给前端认座位用（玩家连了钱包就用他的地址）
export const NPC_ADDRESS = '0x000000000000000000000000000000000000c0de';
const GUEST_ADDRESS = '0x0000000000000000000000000000000000000001';
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

export const NPC_NAME = '训练师';
const AVATARS = ['ember', 'bubble', 'pebble', 'starfox']; // 小人的编号（和游戏前端 avatars/catalog.js 一样）

/** 按万分之一记的数 → 页面上的数（可能有小数） */
const scaled = (value) => value / VALUE_SCALE;

/** 一局的数值状态 → 前端用的样子（HP 换算成页面上的数） */
const stateView = (state) => ({
  configVersion: state.configVersion,
  round: state.round,
  players: state.players.map((player) => ({
    hp: scaled(player.hp),
    mana: player.mana,
    slots: player.slots.map((slot) => ({
      cardId: slot.cardId,
      pointsLeft: slot.pointsLeft,
      usesLeft: [...slot.usesLeft],
    })),
    effects: player.effects.map((effect) => ({ ...effect })),
  })),
});

/** 一回合的结算结果 → 前端记录里的样子（和 loadMatchLog 一样：result、details 里的数换算成页面上的数） */
const logEntry = (result, moves) => ({
  round: result.round,
  moves,
  result: {
    acted: [...result.acted],
    damageTaken: result.damageTaken.map(scaled),
    hp: result.hp.map(scaled),
    mana: [...result.mana],
    outcome: result.outcome,
  },
  details: result.details.map((detail) => ({
    attack: detail.attack.map(scaled),
    defense: detail.defense.map(scaled),
    multiplier: [...detail.multiplier],
    counter: [...detail.counter],
    countered: [...detail.countered],
    totalAttack: scaled(detail.totalAttack),
    totalDefense: scaled(detail.totalDefense),
  })),
  combos: result.combos.map((combo) => ({ ...combo })),
});

/** 这局的规则配置 → 前端用的样子（和 loadMatchConfig 一样） */
const configView = (snapshot) => ({
  version: snapshot.rules.rulesVersion,
  settings: { ...snapshot.rules.settings },
  counter: snapshot.rules.counter,
  generation: snapshot.rules.generation,
  elementCombos: snapshot.rules.elementCombos,
  bonuses: snapshot.rules.bonuses,
  skillEffects: snapshot.rules.skillEffects,
});

/** 检查玩家带的 8 张：都是链上能上场的卡种编号 */
const checkDeck = (deck, catalog) => {
  if (!Array.isArray(deck) || deck.length !== DECK_SIZE) throw new TrainingError(`要带 ${DECK_SIZE} 张卡`);

  for (const id of deck) {
    const card = Number.isInteger(id) ? catalog.cardTypes[id] : null;
    if (!card) throw new TrainingError(`没有卡种 #${id}`);
    if (!card.playable) throw new TrainingError(`「${card.name}」现在不能上场`);
  }
};

/** 玩家的昵称：去掉首尾空格，最多 32 个字，没填就是「玩家」（对战页会在自己的名字后面加「（你）」，第 6 步从「你」改的） */
const cleanNickname = (nickname) => {
  const text = typeof nickname === 'string' ? nickname.trim() : '';
  return text ? [...text].slice(0, 32).join('') : '玩家';
};

/**
 * 创建训练局的管理对象：{ create, view, commit, forfeit, sweep, size }。
 *   reader：读链（取快照）；rand：随机数；now：现在（毫秒）；schedule(fn, ms) / cancel(handle)：计时器；
 *   thinkMs：NPC 想多久的范围 [最少, 最多]（毫秒）
 */
export const createTrainingMatches = ({
  reader,
  rand = Math.random,
  now = () => Date.now(),
  schedule = (fn, ms) => setTimeout(fn, ms),
  cancel = (handle) => clearTimeout(handle),
  thinkMs = NPC_THINK_MS,
} = {}) => {
  const matches = new Map(); // 对局编号（随机的 12 位十六进制，第 6 步改的：训练服务重启后旧链接不会指到新开的另一局）→ 对局

  /** 现在（秒，整数，和链上的 block.timestamp 一样） */
  const nowSeconds = () => Math.floor(now() / 1000);

  /** 取一局；没有就抛 404 */
  const get = (id) => {
    const match = matches.get(String(id));
    if (!match) throw new TrainingError('没有这局训练（可能已经过期，或者训练服务重启过）', 404);
    return match;
  };

  /** 认训练钥匙：不对就抛 403 */
  const checkToken = (match, token) => {
    if (typeof token !== 'string' || token !== match.token) throw new TrainingError('训练钥匙不对，不能替这局出牌', 403);
  };

  /** 这局还在打：不然抛 409 */
  const requireActive = (match) => {
    if (match.status !== STATUS.ACTIVE) throw new TrainingError('这局训练已经结束了', 409);
  };

  /** 停掉这局的计时器（NPC 想牌、盖牌期到点） */
  const stopTimers = (match) => {
    if (match.npcTimer) cancel(match.npcTimer);
    if (match.deadlineTimer) cancel(match.deadlineTimer);
    match.npcTimer = null;
    match.deadlineTimer = null;
  };

  /** 结束这局：记下胜者座位（-1 = 平局）、原因、时间 */
  const finish = (match, winnerSeat, reason) => {
    stopTimers(match);
    match.status = STATUS.FINISHED;
    match.winnerSeat = winnerSeat;
    match.endReason = reason;
    match.endedAt = nowSeconds();
  };

  /** NPC 盖牌：按现在的状态挑一手（看不到玩家这回合的牌），双方都盖了就结算 */
  const npcCommit = (match) => {
    match.npcTimer = null;
    if (match.status !== STATUS.ACTIVE || match.committed[1]) return;

    match.moves[1] = chooseMove({
      state: match.state,
      seat: 1,
      cardTypes: match.cardTypes,
      tables: match.tables,
      rand,
    });

    match.committed[1] = true;
    if (match.committed[0]) settleRound(match);
  };

  /** 盖牌期到点：玩家还没盖就结算（玩家这回合超时） */
  const onDeadline = (match) => {
    match.deadlineTimer = null;
    if (match.status !== STATUS.ACTIVE) return;
    if (!match.committed[1]) npcCommit(match);
    if (match.status === STATUS.ACTIVE && !match.committed[0]) settleRound(match);
  };

  /** 开始一个新回合：清掉盖牌，盖牌期从现在开始；NPC 开始想牌，盖牌期到点时结算 */
  const startRound = (match) => {
    stopTimers(match);
    match.round = match.state.round;
    match.commitDeadline = nowSeconds() + COMMIT_WINDOW;
    match.committed = [false, false];
    match.moves = [undefined, undefined];

    const [low, high] = thinkMs;
    match.npcTimer = schedule(() => npcCommit(match), low + Math.floor(rand() * (high - low + 1)));
    // 到了「现在 > 盖牌截止」的那一秒（和合约一样：截止那一秒还能盖）
    match.deadlineTimer = schedule(() => onDeadline(match), (match.commitDeadline + 1) * 1000 - now());
  };

  /**
   * 结算本回合（照对战合约的 _resolveRound）：先记超时（没盖 +1，盖了清零），到上限就判负（双方都到算平局）；
   * 不然交给 JS 结算，记进回合记录；分出胜负就结束，没分出就开始下一回合
   */
  const settleRound = (match) => {
    match.updatedAt = now();

    for (let seat = 0; seat < 2; seat += 1) {
      match.timeouts[seat] = match.committed[seat] ? 0 : match.timeouts[seat] + 1;
    }

    const out = match.timeouts.map((count) => count >= match.timeoutLimit);
    const shown = match.moves.map((plays, seat) => (match.committed[seat] ? toClientPlays(plays) : undefined));

    if (out[0] || out[1]) {
      // 和链上一样：超时判负的那一回合不结算，只记下亮了的牌
      match.log.push({ round: match.round, moves: shown, result: null, details: [null, null], combos: [] });
      finish(match, out[0] && out[1] ? -1 : out[0] ? 1 : 0, END_REASON.TIMEOUT);
      return;
    }

    const plays = match.moves.map((list) => list ?? []);
    const result = resolveRound({ state: match.state, plays, cardTypes: match.cardTypes, tables: match.tables });
    match.log.push(logEntry(result, shown));

    if (result.outcome === OUTCOME.ONGOING) {
      startRound(match);
    } else if (result.outcome === OUTCOME.DRAW) {
      finish(match, -1, END_REASON.RULES);
    } else {
      finish(match, result.outcome === OUTCOME.PLAYER0_WINS ? 0 : 1, END_REASON.RULES);
    }
  };

  /** 删掉打完 30 分钟以上的对局；返回删了几局 */
  const sweep = () => {
    let removed = 0;

    for (const [id, match] of matches) {
      if (match.status === STATUS.FINISHED && now() - match.updatedAt > KEEP_FINISHED_MS) {
        matches.delete(id);
        removed += 1;
      }
    }

    return removed;
  };

  /**
   * 开局：deck 是玩家的 8 张卡种编号；npcPreset 是对手卡组的预设；nickname、avatar、address 是玩家的昵称、小人、钱包地址（都可以不填）。
   * 返回 { id, token }（训练钥匙只在这里给一次）
   */
  const create = async ({ deck, npcPreset, nickname, avatar, address } = {}) => {
    sweep();
    if (matches.size >= MAX_MATCHES) throw new TrainingError('训练场现在太多人了，请稍后再试', 503);

    const snapshot = await reader.getSnapshot();
    const { catalog } = snapshot;
    checkDeck(deck, catalog);
    const npcDeck = buildNpcDeck({ presetId: npcPreset, playerDeck: deck, catalog, rand });
    const tables = createRuleTables(snapshot.rules);
    const playerAvatar = AVATARS.includes(avatar) ? avatar : null;
    const others = AVATARS.filter((id) => id !== playerAvatar);

    let id = randomBytes(6).toString('hex');
    while (matches.has(id)) id = randomBytes(6).toString('hex');

    const match = {
      id,
      token: randomBytes(24).toString('hex'),
      snapshot,
      tables,
      cardTypes: catalog.cardTypes,
      decks: [[...deck], npcDeck],
      players: [/^0x[0-9a-fA-F]{40}$/.test(address ?? '') ? address : GUEST_ADDRESS, NPC_ADDRESS],
      nicknames: [cleanNickname(nickname), NPC_NAME],
      avatars: [playerAvatar, others[Math.floor(rand() * others.length)]],
      timeoutLimit: snapshot.timeoutLimit,
      state: startMatch({ deck0: deck, deck1: npcDeck, cardTypes: catalog.cardTypes, tables }),
      status: STATUS.ACTIVE,
      winnerSeat: null,
      endReason: END_REASON.NONE,
      createdAt: nowSeconds(),
      endedAt: 0,
      updatedAt: now(),
      timeouts: [0, 0],
      log: [],
      npcTimer: null,
      deadlineTimer: null,
    };

    matches.set(id, match);
    startRound(match);
    return { id, token: match.token };
  };

  /**
   * 盖牌：token 是训练钥匙，round 是盖哪一回合（防止页面还停在上一回合时误交），move 是出牌内容（和链上一样的编码）。
   * 格式不对的出牌和链上一样按「不出牌」算（但算盖了牌，不算超时）。NPC 也盖了就马上结算
   */
  const commit = (id, { token, round, move } = {}) => {
    const match = get(id);
    checkToken(match, token);
    requireActive(match);
    if (Number(round) !== match.round) throw new TrainingError(`现在是第 ${match.round} 回合，不是第 ${round} 回合`, 409);
    if (nowSeconds() > match.commitDeadline) throw new TrainingError('这回合的盖牌期已经过了', 409);
    if (match.committed[0]) throw new TrainingError('这回合已经盖过牌了', 409);

    match.updatedAt = now();
    match.moves[0] = decodeMove(move ?? '0x');
    match.committed[0] = true;
    if (match.committed[1]) settleRound(match);
  };

  /** 认输：NPC 直接获胜 */
  const forfeit = (id, { token } = {}) => {
    const match = get(id);
    checkToken(match, token);
    requireActive(match);
    match.updatedAt = now();
    finish(match, 1, END_REASON.FORFEIT);
  };

  /**
   * 读一局：{ match, config, log, serverNow }，样子和游戏前端从链上读出来的一样（见文件开头）。
   * 不带训练钥匙也能读：里面只有公开的信息（NPC 这回合盖了没有，但看不到它盖了什么）
   */
  const view = (id) => {
    const match = get(id);
    const winner = match.winnerSeat === null || match.winnerSeat < 0 ? ZERO_ADDRESS : match.players[match.winnerSeat];

    return {
      match: {
        id: match.id,
        training: true,
        name: '训练场',
        players: [...match.players],
        decks: match.decks.map((deck) => [...deck]),
        status: match.status,
        rules: match.snapshot.rules.address,
        rulesVersion: match.snapshot.rules.rulesVersion,
        round: match.round,
        commitDeadline: match.commitDeadline,
        revealDeadline: 0,
        committed: [...match.committed],
        revealed: [false, false],
        timeouts: [...match.timeouts],
        timeoutLimit: match.timeoutLimit,
        winner,
        endReason: match.endReason,
        createdAt: match.createdAt,
        endedAt: match.endedAt,
        nicknames: [...match.nicknames],
        avatars: [...match.avatars],
        state: stateView(match.state),
      },
      config: configView(match.snapshot),
      log: match.log,
      serverNow: now() / 1000,
    };
  };

  return { create, view, commit, forfeit, sweep, size: () => matches.size };
};
