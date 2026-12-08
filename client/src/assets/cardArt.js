import { cardFaceOf } from './assetStore';
import firePortrait from './cards/card-fire-person-portrait.webp';
import fireBattle from './cards/card-fire-person-battle.webp';
import metalPortrait from './cards/card-molten-metal-portrait.webp';
import metalBattle from './cards/card-molten-metal-battle.webp';
import swordPortrait from './cards/card-leaf-sword-portrait.webp';
import swordBattle from './cards/card-leaf-sword-battle.webp';
import prisonPortrait from './cards/card-water-prison-portrait.webp';
import prisonBattle from './cards/card-water-prison-battle.webp';
import sparkPortrait from './cards/card-spark-portrait.webp';
import sparkBattle from './cards/card-spark-battle.webp';
import earthPortrait from './cards/card-earth-portrait.webp';
import earthBattle from './cards/card-earth-battle.webp';

// 合约保证卡种名称唯一。不同部署的建卡顺序可以不同，例如本机的 2 号卡是水灵。
const basicCardArt = new Map([
  ['火人', { portrait: firePortrait, battle: fireBattle }],
  ['熔炼金水', { portrait: metalPortrait, battle: metalBattle }],
  ['枝叶剑', { portrait: swordPortrait, battle: swordBattle }],
  ['水牢', { portrait: prisonPortrait, battle: prisonBattle }],
  ['星火', { portrait: sparkPortrait, battle: sparkBattle }],
  ['黄土', { portrait: earthPortrait, battle: earthBattle }],
]);

/** 先取后台为该编号设置的替换图，再按卡名选内置竖图或棋盘横图，其余交给元数据。 */
export const gameCardArtUrl = (cardId, view, name) => (
  cardFaceOf(cardId) ?? basicCardArt.get(name)?.[view] ?? null
);
