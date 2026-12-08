/**
 * 出牌内容的编码（训练场第 2 步，11-06）：和规则合约 v2 / v3 的 Move 一样（abi.encode(Move)），也和游戏前端 chain/move.js 的
 * encodeMove / decodeMove 一样。训练局里玩家盖牌时交的就是这个编码，训练服务解开后交给结算（engine.js）。
 *
 * 合约格式的一张出牌：{ slot, attack, defense, support, skillUses[] }，support 是 0（普通出牌）或「辅助本回合第几张」（从 1 数）。
 * 前端显示用的格式把 support 换成 supportSlot（辅助的是第几张携带的牌，不是辅助是 null），见 toClientPlays。
 */
import { decodeAbiParameters, encodeAbiParameters } from 'viem';

import { MAX_PLAYS_PER_ROUND, MAX_SKILLS_PER_CARD } from './engine.js';

export const MAX_MOVE_BYTES = 2048; // 和合约一样：亮牌内容最多 2048 字节

// Move = { plays: Play[] }，Play 的字段顺序和合约的结构体一样
const MOVE_PARAMS = [{
  type: 'tuple',
  components: [{
    name: 'plays',
    type: 'tuple[]',
    components: [
      { name: 'slot', type: 'uint8' },
      { name: 'attack', type: 'uint8' },
      { name: 'defense', type: 'uint8' },
      { name: 'support', type: 'uint8' },
      { name: 'skillUses', type: 'uint8[]' },
    ],
  }],
}];

/** 是不是 0 ~ 255 的整数（uint8） */
const isUint8 = (value) => Number.isInteger(value) && value >= 0 && value <= 255;

/** 合约格式的出牌 → 编码（hex）。不出牌是 0x */
export const encodeMove = (plays) => {
  if (plays.length === 0) return '0x';
  return encodeAbiParameters(MOVE_PARAMS, [{ plays }]);
};

/**
 * 编码（hex）→ 合约格式的出牌，照合约的 checkMoveFormat + abi.decode：
 *   0x 是不出牌（[]）；超过 2048 字节、解不开、数字不是 uint8、超过 3 张、一张牌超过 5 个技能 → null（格式不对，链上按「没出牌」算）
 */
export const decodeMove = (move) => {
  if (move === '0x' || move === '') return [];
  if (typeof move !== 'string' || !/^0x([0-9a-fA-F]{2})*$/.test(move)) return null;
  if ((move.length - 2) / 2 > MAX_MOVE_BYTES) return null;

  let plays;

  try {
    [{ plays }] = decodeAbiParameters(MOVE_PARAMS, move);
  } catch {
    return null;
  }

  if (plays.length > MAX_PLAYS_PER_ROUND) return null;

  const decoded = plays.map((play) => ({
    slot: Number(play.slot),
    attack: Number(play.attack),
    defense: Number(play.defense),
    support: Number(play.support),
    skillUses: play.skillUses.map(Number),
  }));

  const wellFormed = decoded.every((play) => (
    [play.slot, play.attack, play.defense, play.support, ...play.skillUses].every(isUint8)
    && play.skillUses.length <= MAX_SKILLS_PER_CARD
  ));

  return wellFormed ? decoded : null;
};

/**
 * 合约格式的出牌 → 前端显示用的格式（和游戏前端 decodeMove 的结果一样）：每张牌带 supportSlot（辅助的是第几张携带的牌），
 * 去掉 support。null（格式不对）原样返回 null
 */
export const toClientPlays = (plays) => {
  if (plays === null) return null;

  return plays.map(({ support, ...play }) => ({
    ...play,
    supportSlot: support ? plays[support - 1]?.slot ?? null : null,
  }));
};
