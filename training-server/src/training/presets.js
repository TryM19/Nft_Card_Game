/**
 * NPC 的卡组预设（训练场第 5 步，11-06；docs/训练场-进度.md 第 2 节第 6 条）。按链上能上场的卡种自动算，以后加了新卡自动进去：
 *   - 「均衡」：每种卡尽量平均，凑满 8 张（种数不够 8 就随机补几种）
 *   - 每个属性一套（「火」「金」……）：这个属性的卡 5 张（这个属性有几种卡就轮流放）+ 别的卡随机 3 张；
 *     不全放一个属性，因为有的属性只有一种卡（比如只用黄土打不起来）
 *   - 「和我一样」：和玩家带的 8 张一样
 *   - 「随机」：从所有能上场的卡里随机 8 张
 * 预设里有随机的部分，所以每次开局按预设现组一套（buildNpcDeck）。
 */
import { TrainingError } from '../errors.js';

export const DECK_SIZE = 8;
const ELEMENT_CARDS = 5; // 属性预设里这个属性的卡放几张

/** 链上能上场的卡种 */
const playableCards = (catalog) => catalog.cardTypeList.filter((card) => card.playable);

/** 从列表里随机挑一个 */
const pickOne = (list, rand) => list[Math.floor(rand() * list.length)];

/** 随机打乱（不改原数组） */
const shuffled = (list, rand) => {
  const copy = [...list];

  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }

  return copy;
};

/**
 * 全部预设：[{ id, name, description }]。属性预设只列有能上场的卡的属性；
 * 属性的名字从卡牌合约读（「火」「金」……），id 是 element-属性编号
 */
export const listPresets = (catalog) => {
  const cards = playableCards(catalog);
  const elementIds = [...new Set(cards.map((card) => card.elementId))].sort((a, b) => a - b);

  return [
    { id: 'balanced', name: '均衡', description: '每种卡尽量平均，凑满 8 张' },
    ...elementIds.map((elementId) => {
      const name = catalog.elements[elementId] ?? `属性 #${elementId}`;
      const names = cards.filter((card) => card.elementId === elementId).map((card) => card.name).join('、');
      return { id: `element-${elementId}`, name, description: `${names} 5 张，别的卡随机 3 张` };
    }),
    { id: 'mirror', name: '和我一样', description: '和你带的 8 张一样' },
    { id: 'random', name: '随机', description: '从所有能上场的卡里随机 8 张' },
  ];
};

/** 「均衡」：每种卡尽量平均（打乱后轮流放），凑满 8 张 */
const balancedDeck = (cards, rand) => {
  const order = shuffled(cards, rand);
  return Array.from({ length: DECK_SIZE }, (_, i) => order[i % order.length].id);
};

/** 属性预设：这个属性的卡 5 张（轮流放）+ 别的卡随机 3 张（别的卡没有就全用这个属性的） */
const elementDeck = (cards, elementId, rand) => {
  const own = cards.filter((card) => card.elementId === elementId);
  const others = cards.filter((card) => card.elementId !== elementId);
  const deck = Array.from({ length: ELEMENT_CARDS }, (_, i) => own[i % own.length].id);
  while (deck.length < DECK_SIZE) deck.push(pickOne(others.length ? others : own, rand).id);
  return shuffled(deck, rand);
};

/**
 * 按预设给 NPC 组一套 8 张。presetId 不认识、属性没有能上场的卡时抛 400。
 * playerDeck 是玩家带的 8 张（「和我一样」用）
 */
export const buildNpcDeck = ({ presetId, playerDeck, catalog, rand = Math.random }) => {
  const cards = playableCards(catalog);
  if (cards.length === 0) throw new TrainingError('链上还没有能上场的卡种', 503);

  if (presetId === 'balanced') return balancedDeck(cards, rand);
  if (presetId === 'mirror') return [...playerDeck];
  if (presetId === 'random') return Array.from({ length: DECK_SIZE }, () => pickOne(cards, rand).id);

  const match = /^element-(\d+)$/.exec(presetId ?? '');
  const elementId = match ? Number(match[1]) : 0;
  if (!cards.some((card) => card.elementId === elementId)) throw new TrainingError(`不认识的对手卡组：${presetId}`);
  return elementDeck(cards, elementId, rand);
};
