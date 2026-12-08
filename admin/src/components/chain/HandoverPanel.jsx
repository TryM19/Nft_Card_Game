/**
 * 管理员交接（链改造阶段 D）：合约用两步交接（Ownable2Step）。
 * 管理员先指定一位注册玩家做继任者（可以撤回或改指定别人）→ 继任者用自己的钱包确认 → 原管理员失去全部权限。
 * 三项调整第 4 步（11-03）：卡池合约也是注册玩家，但它是合约、确认不了接任，所以不放进继任者的候选。
 */
import { useState } from 'react';

import { POOL_ADDRESS } from '../../chain/config';
import { sameAddress, shortAddress, ZERO_ADDRESS } from '../../chain/format';

/** 交接面板。isAdmin / isPending 是当前钱包的身份；canSend 表示钱包连着、在对的网络上 */
const HandoverPanel = ({ data, account, isAdmin, isPending, canSend, tx }) => {
  const [successor, setSuccessor] = useState('');
  const hasPending = data.pendingOwner && data.pendingOwner !== ZERO_ADDRESS;
  const pendingPlayer = data.players.find((item) => sameAddress(item.account, data.pendingOwner));

  const candidates = data.players.filter((item) => (
    !sameAddress(item.account, data.owner)
    && !sameAddress(item.account, POOL_ADDRESS)
  ));

  const chosen = candidates.find((item) => item.account === successor);

  return (
    <section className="panel p-4 text-sm space-y-3">
      <h2 className="font-semibold text-base">管理员交接</h2>
      <p className="text-xs text-siteWhite">
        两步交接：管理员指定一位注册玩家做继任者，对方用自己的钱包确认后才生效；确认前管理员可以撤回或改指定别人。
        交接后原管理员失去全部权限（建卡种、铸造、各种开关）。管理员不能直接放弃。
      </p>

      <p>
        <span className="text-siteWhite">待确认的继任者：</span>
        {hasPending ? (
          <span className="font-mono" title={data.pendingOwner}>
            {pendingPlayer ? `${pendingPlayer.nickname}（${shortAddress(data.pendingOwner)}）` : shortAddress(
              data.pendingOwner,
            )}
          </span>
        ) : '无'}
      </p>

      {isAdmin && (
        <div className="flex flex-wrap items-center gap-2">
          <select className="input" value={successor} onChange={(e) => setSuccessor(e.target.value)}>
            <option value="">选择继任者（注册玩家）</option>
            {candidates.map((item) => (
              <option key={item.account} value={item.account}>{item.nickname}（{shortAddress(item.account)}）</option>
            ))}
          </select>
          <button
            type="button"
            className="btn-primary"
            disabled={!canSend || !chosen || !!tx.pending}
            onClick={async () => {
              if (await tx.run(
                'handover',
                'transferOwnership',
                [chosen.account],
                `已指定「${chosen.nickname}」为继任者，等对方确认`,
              )) {
                setSuccessor('');
              }
            }}
          >
            {tx.pending === 'handover' ? '处理中…' : '指定为继任者'}
          </button>
          {hasPending && (
            <button
              type="button"
              className="btn-danger"
              disabled={!canSend || !!tx.pending}
              onClick={() => tx.run('cancel', 'transferOwnership', [ZERO_ADDRESS], '已撤回继任者')}
            >
              {tx.pending === 'cancel' ? '处理中…' : '撤回'}
            </button>
          )}
        </div>
      )}

      {isPending && (
        <div className="flex flex-wrap items-center gap-2 border border-amber-500/40 rounded-lg p-3">
          <span>你（{shortAddress(account)}）被指定为继任者。确认后你就是新的管理员。</span>
          <button
            type="button"
            className="btn-primary"
            disabled={!canSend || !!tx.pending}
            onClick={() => tx.run('accept', 'acceptOwnership', [], '你已成为管理员')}
          >
            {tx.pending === 'accept' ? '处理中…' : '确认接任'}
          </button>
        </div>
      )}

      {!isAdmin && !isPending && <p className="text-siteWhite text-xs">连上管理员或继任者的钱包后才能操作。</p>}
    </section>
  );
};

export default HandoverPanel;
