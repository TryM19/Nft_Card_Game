/**
 * 选卡组（对战改造第 4 步）：开房、加入对局前从自己的卡牌库里选 8 张。
 * 同一卡种可以带多张，但不能超过持有的张数；管理员禁止上场的卡种不能选。
 * 卡不够 8 张时提示找管理员铸造（用户 10-27 定：卡牌由管理员在后台铸造），并显示地址方便复制。
 * 三项调整第 5 步（11-03）：配置了卡池地址时，卡不够 8 张的提示里先让玩家去卡池免费领。
 * 11-04 用户定：每局开始前都要重新选 8 张，不记在浏览器里（原来记在 localStorage 的 avaxgods:deck，换了账户也带着上一个账户的选择，问题集第 18 条）；
 *   选好的 8 张随开房 / 加入的交易写上链（对战合约记着每局双方带的卡，并锁住）。
 * 11-06（训练场第 6 步）：unlimited 为 true 时是训练场用的——能上场的卡种都能选、每种最多 8 张，不看持有、不用连钱包
 *   （训练局不上链，用户 11-06 定「随便选，不用持有」）；不传就和原来一样。
 */
import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import CardFace from './CardFace';
import { poolContract } from '../chain/config';
import { format02 } from '../chain/format';
import { DECK_SIZE } from '../chain/matches';

/** 卡组 { 卡种编号: 张数 } 一共几张 */
export const deckTotal = (deck) => Object.values(deck).reduce((sum, count) => sum + count, 0);

/** 卡组 → 合约要的 8 个卡种编号（uint256[8]，按编号排好，同一卡种重复几次） */
export const deckToIds = (deck) => Object.entries(deck)
  .flatMap(([cardId, count]) => Array(count).fill(BigInt(cardId)))
  .sort((a, b) => (a < b ? -1 : Number(a > b)));

/**
 * 能上场的、自己有的卡种：[{ card, owned }]，按卡种编号排。
 * unlimited（训练场，11-06）：能上场的卡种都算，每种当作有 8 张，不看 player
 */
const usableCards = (catalog, player, unlimited = false) => {
  if (unlimited) {
    return catalog
      ? catalog.cardTypeList.filter((card) => card.playable).map((card) => ({ card, owned: DECK_SIZE }))
      : [];
  }

  return catalog && player
    ? catalog.cardTypeList
      .filter((card) => card.playable && player.owned[card.id] > 0)
      .map((card) => ({ card, owned: player.owned[card.id] }))
    : [];
};

/**
 * 选卡组的状态，返回 [deck, setDeck]。deck 是按持有张数修正过的（持有的卡变少了、卡种被禁止上场了，多出来的自动不算）。
 * 每次进页面都从空的开始选，只记在这个页面里（11-04 用户定，不存浏览器）。unlimited 见 usableCards（训练场用）
 */
export const useDeck = (catalog, player, unlimited = false) => {
  const [saved, setDeck] = useState({});

  const deck = useMemo(() => {
    const limits = Object.fromEntries(
      usableCards(catalog, player, unlimited).map(({ card, owned }) => [card.id, owned]),
    );

    return Object.fromEntries(Object.entries(saved)
      .map(([cardId, count]) => [cardId, Math.min(count, limits[cardId] ?? 0)])
      .filter(([, count]) => count > 0));
  }, [saved, catalog, player, unlimited]);

  return [deck, setDeck];
};

/**
 * 选卡组的界面：每个卡种一行（卡面、名字、属性、原生值、技能、持有张数、带几张的加减按钮），上面是合计和自动选。
 * unlimited（训练场，11-06）：不显示玩家那一行和「卡不够」的提示，每行写「最多 8」而不是「持有 N」，没连钱包也显示
 */
const DeckPicker = ({ catalog, player, deck, setDeck, onCopyAddress, unlimited = false }) => {
  const cards = usableCards(catalog, player, unlimited);
  const total = deckTotal(deck);
  const ownedTotal = cards.reduce((sum, { owned }) => sum + owned, 0);

  // 某个卡种带的张数加 delta（不能小于 0、不能超过持有的张数、总数不能超过 8）
  const change = (cardId, delta, owned) => {
    const current = deck[cardId] ?? 0;
    const next = Math.max(0, Math.min(owned, current + delta));
    if (next - current > DECK_SIZE - total) return;
    setDeck({ ...deck, [cardId]: next });
  };

  // 自动选：在现在的基础上按卡种顺序补满 8 张。训练场（11-06）每种轮流加一张，组出来比较均衡
  const autoFill = () => {
    const next = { ...deck };
    let left = DECK_SIZE - total;

    if (unlimited) {
      for (let i = 0; left > 0 && i < cards.length * DECK_SIZE; i += 1) {
        const { card, owned } = cards[i % cards.length];

        if ((next[card.id] ?? 0) < owned) {
          next[card.id] = (next[card.id] ?? 0) + 1;
          left -= 1;
        }
      }

      setDeck(next);
      return;
    }

    cards.forEach(({ card, owned }) => {
      const add = Math.min(left, owned - (next[card.id] ?? 0));

      if (add > 0) {
        next[card.id] = (next[card.id] ?? 0) + add;
        left -= add;
      }
    });

    setDeck(next);
  };

  if (!player && !unlimited) return null;
  if (!catalog) return null;
  // 技能编号 → 名字
  const skillName = (skillId) => catalog.skills[skillId]?.name ?? `技能 #${skillId}`;

  return (
    <div className="flex flex-col gap-3 mb-6">
      {!unlimited && (
        <p className="font-rajdhani text-siteWhite text-lg">
          玩家：<span className="text-white font-bold">{player.nickname}</span>
          　02 余额：<span className="text-white font-bold">{format02(player.balance02)}</span>
          　能上场的卡：<span className="text-white font-bold">{ownedTotal}</span> 张
        </p>
      )}

      {!unlimited && ownedTotal < DECK_SIZE ? (
        <div className="font-rajdhani text-white text-lg bg-siteDimBlack rounded-md p-4">
          <p>
            你的卡不够 {DECK_SIZE} 张（现在 {ownedTotal} 张），
            {poolContract ? '可以先去卡池免费领；还不够的话，' : ''}请把地址发给管理员铸造：
          </p>
          <p className="font-mono text-siteWhite text-sm break-all my-2">{player.account}</p>
          <div className="flex gap-6">
            {poolContract && <Link to="/card-pool" className="text-siteViolet font-bold">去卡池领卡</Link>}
            <button type="button" className="text-siteViolet font-bold" onClick={onCopyAddress}>复制地址</button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-4">
            <p className="font-rajdhani font-semibold text-2xl text-white">选 {DECK_SIZE} 张卡：已选 {total} / {DECK_SIZE}</p>
            <button type="button" className="font-rajdhani text-siteViolet font-bold text-lg" onClick={autoFill}>
              自动补满
            </button>
            <button type="button" className="font-rajdhani text-siteWhite text-lg" onClick={() => setDeck({})}>
              清空
            </button>
          </div>
          <div className="flex flex-col gap-2 max-h-[40vh] overflow-y-auto pr-2">
            {cards.map(({ card, owned }) => (
              <div key={card.id} className="flex items-center gap-3 bg-siteDimBlack rounded-md p-2">
                <CardFace metadataCID={card.metadataCID} cardId={card.id} name={card.name} className="w-14 shrink-0" />
                <div className="flex-1 font-rajdhani text-white">
                  <p className="text-xl font-bold">
                    {card.name}
                    <span className="text-siteWhite text-base font-normal">　{catalog.elements[card.elementId] ?? ''} · 原生值 {card.nativePoints}{card.extraPlayCost ? ` · 额外出牌消耗 ${card.extraPlayCost}` : ''}</span>
                  </p>
                  <p className="text-siteWhite text-sm">
                    {card.skills.length
                      ? card.skills
                        .map((skill) => `${skillName(skill.skillId)}（${skill.uses} 次，每次 ${skill.manaCost} Mana${skill.manaRestore ? `，全防御时回 ${skill.manaRestore}` : ''}${skill.perRoundLimit ? `，每回合最多 ${skill.perRoundLimit} 次` : ''}）`)
                        .join('、')
                      : '没有技能'}
                  </p>
                </div>
                <span className="font-rajdhani text-siteWhite">{unlimited ? `最多 ${owned}` : `持有 ${owned}`}</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="w-8 h-8 rounded bg-siteViolet text-white font-bold"
                    onClick={() => change(card.id, -1, owned)}
                  >
                    −
                  </button>
                  <span className="w-6 text-center font-rajdhani text-white text-xl">{deck[card.id] ?? 0}</span>
                  <button
                    type="button"
                    className="w-8 h-8 rounded bg-siteViolet text-white font-bold"
                    onClick={() => change(card.id, 1, owned)}
                  >
                    +
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

export default DeckPicker;
