/**
 * CardPool —— 卡池页（路由 "/card-pool"，三项调整第 5 步，11-03）
 * 管理员把铸造好的卡投放进卡池，玩家在这里免费领：每人每个卡种累计最多领「领取上限」张（暂定 8 张，后台能改），
 * 管理员另外铸造给你的不算。领卡要发一笔交易（卡池合约的 claim，花一点 02 手续费）。
 * 每出一个新块重新读一次卡池（别人领走了、管理员又投放了都能马上看到）；领到的卡下一个块就出现在大厅的卡组里。
 *
 * 页面本体只负责内容，外层的 Logo、标题、背景图、连钱包按钮由 PageHOC 统一提供。
 */
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { CardFace, PageHOC } from '../components';
import styles from '../styles';
import { useGlobalContext } from '../context';
import { poolContract } from '../chain/config';
import { loadPool } from '../chain/data';
import { sendContractTx } from '../chain/tx';

/** 一个卡种在卡池里的情况；卡池里没出现过的卡种按「没有、没领过」算 */
const entryOf = (pool, cardId) => pool.entries[cardId] ?? { available: 0, claimed: 0 };

/** 一个卡种这次最多能领几张：剩下的额度和卡池库存里小的那个（不会小于 0） */
const claimableOf = (pool, cardId) => {
  const entry = entryOf(pool, cardId);
  return Math.max(0, Math.min(pool.claimLimit - entry.claimed, entry.available));
};

/** 卡池现在能不能领：转让开关关着、领取上限是 0 时都领不了，返回原因；能领时返回空字符串 */
const closedReason = (pool) => {
  if (!pool.transfersEnabled) return '卡池暂时关闭（管理员还没打开卡牌转让），现在领不了';
  if (pool.claimLimit === 0) return '卡池暂停领取，等管理员重新开放';
  return '';
};

/** 卡池页：领取规则、每个卡种一行（卡面、名字、库存、已领、持有、领几张、领取按钮）、回大厅 */
const CardPool = () => {
  const { walletClient, player, catalog, catalogError, blockNumber, setShowAlert } = useGlobalContext();
  const [pool, setPool] = useState(null); // 卡池的数据，第一次读完之前是 null
  const [poolError, setPoolError] = useState('');
  const [amounts, setAmounts] = useState({}); // 每个卡种这次要领几张 { 卡种编号: 张数 }，没选过的按 1 算
  const [busy, setBusy] = useState(0); // 正在领的卡种编号，0 = 没在领
  const navigate = useNavigate();
  const account = player?.account ?? null;

  // 没注册就去注册（只有注册玩家能领）
  useEffect(() => {
    if (player && !player.registered) navigate('/register');
  }, [player]);

  // 每出一个新块重新读一次卡池；换了钱包地址也重新读（「你已领」跟着换）
  useEffect(() => {
    if (!poolContract) return undefined;
    let alive = true;

    loadPool(account).then(
      (data) => {
        if (!alive) return;
        setPool(data);
        setPoolError('');
      },
      (error) => alive && setPoolError(`读卡池失败：${error.shortMessage ?? error.message}`),
    );

    return () => { alive = false; };
  }, [account, blockNumber]);

  // 某个卡种这次要领的张数加 delta（不能小于 1、不能超过这次最多能领的张数）
  const change = (cardId, delta, max) => {
    const current = amounts[cardId] ?? 1;
    setAmounts({ ...amounts, [cardId]: Math.max(1, Math.min(max, current + delta)) });
  };

  // 点「领取」：调卡池合约的 claim（先模拟，合约会拒绝的不弹钱包）→ 等确认，成功后张数回到 1
  const claim = async (card, count) => {
    if (!walletClient) {
      setShowAlert({ status: true, type: 'info', message: '请先点右上角的 Connect Wallet 连接钱包' });
      return;
    }

    setBusy(card.id);

    try {
      await sendContractTx(walletClient, poolContract, 'claim', [BigInt(card.id), BigInt(count)]);
      setShowAlert({ status: true, type: 'success', message: `领到 ${count} 张「${card.name}」，回大厅就能选进卡组` });
      setAmounts({ ...amounts, [card.id]: 1 });
    } catch (error) {
      setShowAlert({ status: true, type: 'failure', message: error.message });
    } finally {
      setBusy(0);
    }
  };

  const backToLobby = <p className={`${styles.infoText} mt-6`} onClick={() => navigate('/create-battle')}>回大厅</p>;

  // 没配置卡池地址：真链还没部署卡池
  if (!poolContract) {
    return (
      <>
        <p className="font-rajdhani text-white text-xl">卡池还没开放。卡不够的话，请把地址发给管理员铸造。</p>
        {backToLobby}
      </>
    );
  }

  if (poolError || catalogError) {
    return (
      <>
        <p className="font-rajdhani text-red-400 text-lg">{poolError || catalogError}</p>
        {backToLobby}
      </>
    );
  }

  if (!pool || !catalog) return <p className="font-rajdhani text-siteWhite text-lg">正在读卡池…</p>;

  const reason = closedReason(pool);

  // 卡池里有的、或者自己领过的卡种（都没有的不显示）
  const cards = catalog.cardTypeList.filter((card) => {
    const entry = entryOf(pool, card.id);
    return entry.available > 0 || entry.claimed > 0;
  });

  return (
    <>
      <div className="font-rajdhani text-lg mb-4">
        {reason
          ? <p className="text-amber-400">{reason}</p>
          : <p className="text-white">每个卡种每人累计最多领 <span className="font-bold">{pool.claimLimit}</span> 张，管理员另外发给你的不算。领卡要付一点 02 手续费。</p>}
        {!player && <p className="text-siteWhite">连上钱包后能看到你领了几张。</p>}
      </div>

      {cards.length === 0 && <p className="font-rajdhani text-siteWhite text-lg">卡池里现在没有卡，等管理员投放。</p>}

      <div className="flex flex-col gap-2 max-h-[50vh] overflow-y-auto pr-2">
        {cards.map((card) => {
          const entry = entryOf(pool, card.id);
          const max = claimableOf(pool, card.id);
          const count = Math.min(amounts[card.id] ?? 1, max);
          const full = entry.claimed >= pool.claimLimit;

          return (
            <div key={card.id} className="flex flex-wrap items-center gap-3 bg-siteDimBlack rounded-md p-2">
              <CardFace metadataCID={card.metadataCID} cardId={card.id} name={card.name} className="w-14 shrink-0" />
              <div className="flex-1 min-w-[10rem] font-rajdhani text-white">
                <p className="text-xl font-bold">
                  {card.name}
                  <span className="text-siteWhite text-base font-normal">　{catalog.elements[card.elementId] ?? ''} · 原生值 {card.nativePoints}</span>
                </p>
                <p className="text-siteWhite text-sm">
                  卡池里还有 {entry.available} 张
                  {player && `　你已领 ${entry.claimed} / ${pool.claimLimit}　持有 ${player.owned[card.id] ?? 0} 张`}
                </p>
              </div>
              {player && !reason && full && <span className="font-rajdhani text-siteWhite">已领满</span>}
              {player && !reason && !full && entry.available === 0 && (
                <span className="font-rajdhani text-siteWhite">卡池里没有了</span>
              )}
              {!reason && max > 0 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="w-8 h-8 rounded bg-siteViolet text-white font-bold"
                    onClick={() => change(card.id, -1, max)}
                  >
                    −
                  </button>
                  <span className="w-6 text-center font-rajdhani text-white text-xl">{count}</span>
                  <button
                    type="button"
                    className="w-8 h-8 rounded bg-siteViolet text-white font-bold"
                    onClick={() => change(card.id, 1, max)}
                  >
                    +
                  </button>
                  <button
                    type="button"
                    className="ml-2 px-4 h-8 rounded bg-siteViolet text-white font-rajdhani font-bold disabled:opacity-50"
                    disabled={!!busy}
                    onClick={() => claim(card, count)}
                  >
                    {busy === card.id ? '领取中…' : '领取'}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {backToLobby}
    </>
  );
};

// 用 PageHOC 包装：第 2、3 个参数分别是页面大标题与描述文字
export default PageHOC(
  CardPool,
  <>Card <br /> Pool</>,
  <>管理员投放的卡在这里免费领，每个卡种限量领取</>,
);
