/** 从公开结算记录编排出牌演出。落点使用出牌次序和座位，不依赖某次部署的卡种编号。 */

import { effectKind } from '../../../chain/effects.js';
import { SKILL_MOTION } from './skillMotion.js';

// 墨色用于标题和实体暗部，主色与高光用于轨迹、落点和粒子。
const LOOKS = new Map(Object.entries({
  火人: ['flame', '#481e22', '#fa6337', '#ffe399'],
  熔炼金水: ['metal', '#463322', '#e79d39', '#fff1bb'],
  枝叶剑: ['leaf', '#153b35', '#29b98a', '#e5ffae'],
  水牢: ['water', '#163653', '#429fcf', '#c4f8ff'],
  星火: ['stars', '#392042', '#ed7344', '#ffed98'],
  黄土: ['earth', '#44341d', '#ba8647', '#cef19b'],
}));

const ELEMENT_COLORS = { 火: '#f38260', 金: '#dfb258', 木: '#60c899', 水: '#6cbde0', 土: '#c6a367' };

// 卡与技能都按目录名称匹配，本机演练和正式链的编号可以不同。
const SKILL_FILMS = new Map([
  ['火人/点火', 'ignite'],
  ['熔炼金水/熔炼金水', 'molten-metal'],
  ['枝叶剑/枝叶剑', 'leaf-sword'],
  ['水牢/水牢', 'water-prison'],
  ['星火/星火', 'starfire'],
  ['黄土/黄土', 'loess'],
]);

/** 卡名决定专属造型；以后加入的卡使用自己的名字、卡面和属性色。 */
const lookOf = (name, element) => {
  const [form, ink, color, light] = LOOKS.get(name) ?? ['sigil', '#26343a', ELEMENT_COLORS[element] ?? '#91bdbe', '#fff1c1'];
  return { form, ink, color, light };
};

/** 只给结算确认行动的一方取牌。无效盖牌、眩晕、未亮牌和跳过回合均没有施法者。 */
const validMoves = (entry, side) => (
  entry.result?.acted?.[side] && Array.isArray(entry.moves?.[side]) ? entry.moves[side] : []
);

/** 优先指向真正的辅助对象或技能对象。普攻遇到防牌时在防牌上交锋，其余落在小人或己方阵地。 */
const targetOf = ({ play, position, support, enemies, form, skill, skillSide, side }) => {
  const opposite = side === 'me' ? 'them' : 'me';
  if (skillSide === '自己' || (skill && !skillSide && form === 'earth')) {
    return { kind: 'avatar', side, label: form === 'earth' ? '蓄养灵气' : '技能发动' };
  }
  if (skillSide === '对方' || (skill && !skillSide && form !== 'sigil')) {
    return { kind: 'avatar', side: opposite, label: '技能发动' };
  }
  if (support >= 0) return { kind: 'card', side, position: support, label: '辅助同伴' };
  if (play.defense > 0 && !play.attack) return { kind: 'ground', side, label: '守阵' };
  const guards = enemies.map((other, index) => ({ other, index })).filter(({ other }) => other.defense > 0 && other.supportSlot == null);

  if (guards.length) return { kind: 'card', side: opposite, position: guards[position % guards.length].index, label: '攻向防牌' };
  return { kind: 'avatar', side: opposite, label: skill ? '技能发动' : '出击' };
};

/** 按技能槽和发动次数展开，同一张牌上不同技能分别读取自己的效果与目标。 */
const skillCasts = (play, type, catalog, skillEffects) => {
  const activations = [];

  for (const [index, raw] of (play.skillUses ?? []).entries()) {
    const uses = Number(raw);
    if (!Number.isInteger(uses) || uses < 1 || uses > 255) continue;
    const id = type?.skills?.[index]?.skillId;
    const name = catalog.skills?.[id]?.name ?? type?.skills?.[index]?.name ?? (id == null ? '技能' : `技能 #${id}`);
    const sides = (skillEffects?.[id] ?? []).map((effect) => effectKind(effect.kind)?.target);
    const target = sides.includes('对方') ? '对方' : sides.find((side) => side === '自己');
    const film = SKILL_FILMS.get(`${type?.name}/${name}`);

    for (let use = 1; use <= uses; use += 1) {
      activations.push({ id, name, index, use, uses, target, film });
    }
  }

  return activations;
};

/** 两边按同一出牌序号交替展示，两个玩家看到一致的顺序。相同卡种的不同出牌保留各自镜头。 */
export const castsOfRound = ({ entry, decks, catalog, seat, skillEffects }) => {
  if (!entry?.result || !catalog?.cardTypes || !decks || seat < 0 || seat > 1) return [];
  const moves = [validMoves(entry, 0), validMoves(entry, 1)];
  const shots = [];

  for (let position = 0; position < Math.max(moves[0].length, moves[1].length); position += 1) {
    for (const player of [0, 1]) {
      const play = moves[player][position];
      if (!play) continue;
      const id = decks[player]?.[play.slot];
      if (id == null) continue;
      const type = catalog.cardTypes[id];
      const name = type?.name ?? `卡种 #${id}`;
      const look = lookOf(name, catalog.elements?.[type?.elementId]);
      const side = player === seat ? 'me' : 'them';
      const support = moves[player].findIndex((other) => other.slot === play.supportSlot);
      const key = `${entry.round}-${player}-${position}-${play.slot}`;
      const activations = skillCasts(play, type, catalog, skillEffects);

      for (const activation of activations.length ? activations : [null]) {
        const skill = Boolean(activation);
        const target = targetOf({
          play, position, support, enemies: moves[1 - player], form: look.form, skill,
          skillSide: activation?.target, side,
        });
        const targetPlayer = target.side === side ? player : 1 - player;
        const targetSlot = target.kind === 'card' ? moves[targetPlayer][target.position]?.slot : undefined;
        const targetCardId = targetSlot == null ? undefined : decks[targetPlayer]?.[targetSlot];
        shots.push({
          ...look, id, name, metadataCID: type?.metadataCID, skill, side, slot: play.slot, position, target,
          targetSlot, targetCardName: catalog.cardTypes[targetCardId]?.name,
          assist: support >= 0 && target.kind !== 'card' ? support : null,
          activation, film: activation?.film, round: entry.round,
          key: activation ? `${key}/${activation.index}/${activation.use}` : key,
        });
      }
    }
  }

  return shots;
};

/** 每次施法独立计时。减少动态效果时保留三秒受术定格，普通出牌沿用整轮节奏。 */
export const castDuration = (count, reduced, shot) => {
  if (shot?.skill) return reduced ? 3000 : (SKILL_MOTION[shot.film]?.durationMs ?? 4000);
  if (reduced) return 900;
  if (count === 1) return 2200;
  return count <= 3 ? 1830 : 1510;
};
