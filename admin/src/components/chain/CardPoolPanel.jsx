/**
 * 卡池（三项调整第 4 步，11-03）：管理员把铸造好的卡投放进卡池，玩家在游戏里限量领取。
 * 投放 = 用卡牌合约的 mint 铸造给卡池合约；领取上限（每人每个卡种累计最多领几张）在卡池合约里，改成 0 就暂停领取。
 * 玩家领卡是卡池把卡转给玩家，所以卡牌合约「玩家之间转让」的开关要开着（在「概览」里开关）。
 * 投放进去的卡收不回来（卡池合约没有取回）。
 */
import { useState } from 'react';

import { poolContract } from '../../chain/config';
import { shortAddress } from '../../chain/format';

/** 卡池面板：状态（地址、转让开关、领取上限）、改上限、投放表单、每个卡种的库存表 */
const CardPoolPanel = ({ data, canWrite, tx }) => {
  const [limit, setLimit] = useState('');
  const [cardId, setCardId] = useState('');
  const [amount, setAmount] = useState('1');

  const { pool } = data;

  // 没配置卡池地址：真链还没部署卡池
  if (!pool) {
    return (
      <section className="panel p-4 text-sm space-y-2">
        <h2 className="font-semibold text-base">卡池</h2>
        <p className="text-siteWhite">卡池还没开放：没配置卡池合约地址（构建时的环境变量 VITE_POOL_ADDRESS）。</p>
      </section>
    );
  }

  // 地址配错了：读不出来，或者卡池登记的不是这个卡牌合约
  if (pool.error || !pool.cardsMatch) {
    return (
      <section className="panel p-4 text-sm space-y-2">
        <h2 className="font-semibold text-base">卡池</h2>
        <p className="break-all"><span className="text-siteWhite">卡池合约：</span>{pool.address}</p>
        <p className="text-red-400">{pool.error || '这个卡池合约登记的卡牌合约不是现在这个，检查 VITE_POOL_ADDRESS 是不是配错了。'}</p>
      </section>
    );
  }

  const mintable = data.cardTypes.filter((card) => card.mintable);
  const card = data.cardTypes.find((item) => item.id === Number(cardId));
  const remaining = card ? card.maxSupply - card.totalSupply : 0;
  const count = Number(amount);
  const amountOk = Number.isInteger(count) && count >= 1 && count <= remaining;
  const newLimit = Number(limit);
  const limitOk = limit !== '' && Number.isInteger(newLimit) && newLimit >= 0 && newLimit !== pool.claimLimit;

  // 投放：用卡牌合约的 mint 给卡池铸造 count 张选中的卡种，成功后数量回到 1
  const drop = async (e) => {
    e.preventDefault();

    const ok = await tx.run(
      'poolDrop',
      'mint',
      [pool.address, BigInt(card.id), BigInt(count)],
      `已往卡池投放 ${count} 张「${card.name}」`,
    );

    if (ok) setAmount('1');
  };

  // 改领取上限：调卡池合约的 setClaimLimit，成功后清空输入框
  const saveLimit = async (e) => {
    e.preventDefault();
    const message = newLimit === 0 ? '已暂停领取（领取上限改成 0）' : `领取上限已改成每人每个卡种 ${newLimit} 张`;
    const ok = await tx.run('poolLimit', 'setClaimLimit', [BigInt(newLimit)], message, poolContract);
    if (ok) setLimit('');
  };

  return (
    <section className="panel p-4 text-sm space-y-4">
      <h2 className="font-semibold text-base">卡池</h2>
      <p className="text-xs text-siteWhite">
        管理员把卡投放进卡池，玩家在游戏里限量领取（每人每个卡种累计最多领「领取上限」张，管理员另外铸造给他的不算）。
        投放进去的卡收不回来。
      </p>

      <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-2">
        <div>
          <dt className="text-siteWhite">卡池合约</dt>
          <dd className="font-mono" title={pool.address}>{shortAddress(pool.address)}</dd>
        </div>
        <div>
          <dt className="text-siteWhite">玩家之间转让</dt>
          <dd className={data.transfersEnabled ? 'text-emerald-400' : 'text-amber-400'}>
            {data.transfersEnabled ? '已打开' : '已关闭（玩家现在领不了，在「概览」里打开）'}
          </dd>
        </div>
        <div>
          <dt className="text-siteWhite">领取上限</dt>
          <dd className={pool.claimLimit === 0 ? 'text-amber-400' : ''}>
            {pool.claimLimit === 0 ? '0（暂停领取）' : `每人每个卡种 ${pool.claimLimit} 张`}
          </dd>
        </div>
      </dl>

      <form onSubmit={saveLimit} className="space-y-2 border border-white/10 rounded-lg p-3">
        <h3 className="font-semibold">改领取上限</h3>
        <p className="text-xs text-siteWhite">改成 0 就暂停领取；改小了，已经领超过新上限的玩家不会被收回，只是不能再领。</p>
        <div className="flex flex-wrap items-center gap-2">
          <input
            className="input w-24"
            type="number"
            min="0"
            placeholder={String(pool.claimLimit)}
            value={limit}
            onChange={(e) => setLimit(e.target.value)}
          />
          <span className="text-siteWhite">张</span>
          <button type="submit" className="btn-primary" disabled={!canWrite || !limitOk || !!tx.pending}>
            {tx.pending === 'poolLimit' ? '处理中…' : '修改'}
          </button>
        </div>
      </form>

      <form onSubmit={drop} className="space-y-2 border border-white/10 rounded-lg p-3">
        <h3 className="font-semibold">投放（铸造给卡池）</h3>
        <p className="text-xs text-siteWhite">一次投放一种卡；不能超过卡种的发行上限。</p>
        <div className="flex flex-wrap items-center gap-2">
          <select className="input" value={cardId} onChange={(e) => setCardId(e.target.value)}>
            <option value="">选择卡种</option>
            {mintable.map((item) => (
              <option key={item.id} value={item.id} disabled={item.totalSupply >= item.maxSupply}>
                #{item.id} {item.name}（{item.totalSupply >= item.maxSupply ? '已发满' : `剩 ${item.maxSupply - item.totalSupply} 张`}）
              </option>
            ))}
          </select>
          <input
            className="input w-24"
            type="number"
            min="1"
            max={remaining || undefined}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <span className="text-siteWhite">张</span>
          <button type="submit" className="btn-primary" disabled={!canWrite || !card || !amountOk || !!tx.pending}>
            {tx.pending === 'poolDrop' ? '处理中…' : '投放'}
          </button>
        </div>
        {card && remaining <= 0 && (
          <p className="text-amber-400 text-xs">「{card.name}」已经发满了（发行上限 {card.maxSupply} 张）</p>
        )}
        {card && remaining > 0 && !amountOk && <p className="text-amber-400 text-xs">数量要在 1 ~ {remaining} 之间</p>}
        {mintable.length === 0 && <p className="text-siteWhite text-xs">没有可以铸造的卡种（还没建卡种，或者都停止铸造了）。</p>}
      </form>

      {data.cardTypes.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="text-siteWhite">
              <tr>
                <th className="py-1 pr-4 font-normal">卡种</th>
                <th className="py-1 pr-4 font-normal">卡池里还有</th>
                <th className="py-1 pr-4 font-normal">一共被领走</th>
                <th className="py-1 font-normal">已发行 / 发行上限</th>
              </tr>
            </thead>
            <tbody>
              {data.cardTypes.map((item) => {
                const stock = pool.stock[item.id] ?? { available: 0, totalClaimed: 0 };

                return (
                  <tr key={item.id} className="border-t border-white/5">
                    <td className="py-1.5 pr-4">#{item.id} {item.name}</td>
                    <td className={`py-1.5 pr-4 ${stock.available === 0 ? 'text-siteWhite' : ''}`}>
                      {stock.available} 张
                    </td>
                    <td className="py-1.5 pr-4">{stock.totalClaimed} 张</td>
                    <td className="py-1.5">{item.totalSupply} / {item.maxSupply}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : <p className="text-siteWhite">还没有卡种。</p>}
    </section>
  );
};

export default CardPoolPanel;
