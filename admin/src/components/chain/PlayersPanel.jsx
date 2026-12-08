/**
 * 玩家（链改造阶段 D）：注册玩家列表 + 给玩家铸造卡牌。对战改造起列表多一列「对局 / 锁住的卡」。
 * 10-22 用户定：只有管理员能铸造，一次只铸造一种卡（合约的 mint，不用 mintBatch）。
 * 玩家自己在合约里注册（registerPlayer），后台不能替玩家注册。
 * 三项调整第 4 步（11-03）：卡池合约部署时自己注册成了玩家，列表里在昵称后面标出来。
 */
import { useState } from 'react';

import { POOL_ADDRESS } from '../../chain/config';
import { formatTime, sameAddress, shortAddress } from '../../chain/format';
import { deckCounts, statusLabel } from '../../chain/matches';

/** 玩家所在的对局和锁住的卡（对战改造第 3 步补充）：等人加入、进行中的对局里带的卡都锁着，不能转出 */
const LockCell = ({ data, account }) => {
  const match = data.activeMatchByPlayer?.[account];
  if (!match) return <span className="text-siteWhite">—</span>;
  const cardName = (id) => data.cardTypes.find((card) => card.id === id)?.name ?? `#${id}`;

  return (
    <span>
      #{match.id} {statusLabel(match.status)}
      <span className="text-siteWhite"> · 锁 {deckCounts(match, account).map(
        ({ cardId, count }) => `${cardName(cardId)} ×${count}`,
      ).join('、')}
      </span>
    </span>
  );
};

/** 玩家面板：上面是铸造表单，下面是玩家列表（点「给他铸造」会把玩家填进表单） */
const PlayersPanel = ({ data, canWrite, tx }) => {
  const [player, setPlayer] = useState('');
  const [cardId, setCardId] = useState('');
  const [amount, setAmount] = useState('1');

  const mintable = data.cardTypes.filter((card) => card.mintable);
  const card = data.cardTypes.find((item) => item.id === Number(cardId));
  const remaining = card ? card.maxSupply - card.totalSupply : 0;
  const count = Number(amount);
  const amountOk = Number.isInteger(count) && count >= 1 && count <= remaining;
  const target = data.players.find((item) => item.account === player);

  // 铸造：给选中的玩家发 count 张选中的卡种，成功后数量回到 1
  const mint = async (e) => {
    e.preventDefault();

    const ok = await tx.run(
      'mint',
      'mint',
      [player, BigInt(card.id), BigInt(count)],
      `已给「${target.nickname}」铸造 ${count} 张「${card.name}」`,
    );

    if (ok) setAmount('1');
  };

  return (
    <section className="panel p-4 text-sm space-y-4">
      <h2 className="font-semibold text-base">玩家（{data.players.length}）</h2>

      <form onSubmit={mint} className="space-y-2 border border-white/10 rounded-lg p-3">
        <h3 className="font-semibold">发放卡牌（铸造）</h3>
        <p className="text-xs text-siteWhite">只有管理员能铸造；一次只铸造一种卡；接收方必须是注册玩家；不能超过卡种的发行上限。</p>
        <div className="flex flex-wrap items-center gap-2">
          <select className="input" value={player} onChange={(e) => setPlayer(e.target.value)}>
            <option value="">选择玩家</option>
            {data.players.map((item) => (
              <option key={item.account} value={item.account}>{item.nickname}（{shortAddress(item.account)}）</option>
            ))}
          </select>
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
          <button
            type="submit"
            className="btn-primary"
            disabled={!canWrite || !target || !card || !amountOk || !!tx.pending}
          >
            {tx.pending === 'mint' ? '处理中…' : '铸造'}
          </button>
        </div>
        {card && remaining <= 0 && (
          <p className="text-amber-400 text-xs">「{card.name}」已经发满了（发行上限 {card.maxSupply} 张）</p>
        )}
        {card && remaining > 0 && !amountOk && <p className="text-amber-400 text-xs">数量要在 1 ~ {remaining} 之间</p>}
        {mintable.length === 0 && <p className="text-siteWhite text-xs">没有可以铸造的卡种（还没建卡种，或者都停止铸造了）。</p>}
      </form>

      {data.players.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="text-siteWhite">
              <tr>
                <th className="py-1 pr-4 font-normal">昵称</th>
                <th className="py-1 pr-4 font-normal">地址</th>
                <th className="py-1 pr-4 font-normal">注册时间</th>
                <th className="py-1 pr-4 font-normal">对局 / 锁住的卡</th>
                <th className="py-1 font-normal" />
              </tr>
            </thead>
            <tbody>
              {data.players.map((item) => (
                <tr key={item.account} className="border-t border-white/5">
                  <td className="py-1.5 pr-4">
                    {item.nickname}
                    {sameAddress(item.account, POOL_ADDRESS) && <span className="ml-2 text-xs text-sky-400">卡池合约</span>}
                  </td>
                  <td className="py-1.5 pr-4 font-mono" title={item.account}>{shortAddress(item.account)}</td>
                  <td className="py-1.5 pr-4">{formatTime(item.registeredAt)}</td>
                  <td className="py-1.5 pr-4 text-xs"><LockCell data={data} account={item.account} /></td>
                  <td className="py-1.5">
                    <button type="button" className="btn-ghost" onClick={() => setPlayer(item.account)}>给他铸造</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="text-siteWhite">还没有玩家注册。玩家要在游戏里连钱包注册，后台不能替玩家注册。</p>}
    </section>
  );
};

export default PlayersPanel;
