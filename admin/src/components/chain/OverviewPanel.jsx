/**
 * 概览（链改造阶段 D）：管理员、待确认的继任者、玩家之间的转让开关、玩家数、卡种数。
 */
import { sameAddress, shortAddress, ZERO_ADDRESS } from '../../chain/format';

/** 概览面板。data 是 useCardsData() 读到的数据；canWrite 表示当前钱包能不能发管理员交易 */
const OverviewPanel = ({ data, account, canWrite, tx, onRefresh, loading }) => {
  const hasPending = data.pendingOwner && data.pendingOwner !== ZERO_ADDRESS;

  return (
    <section className="panel p-4 text-sm space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold text-base">概览</h2>
        <button type="button" className="btn-ghost" onClick={onRefresh} disabled={loading}>
          {loading ? '读取中…' : '刷新'}
        </button>
      </div>
      <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-2">
        <div>
          <dt className="text-siteWhite">管理员</dt>
          <dd className="font-mono" title={data.owner}>
            {shortAddress(data.owner)}
            {sameAddress(data.owner, account) && <span className="ml-2 text-emerald-400 font-sans">（你）</span>}
          </dd>
        </div>
        <div>
          <dt className="text-siteWhite">待确认的继任者</dt>
          <dd className="font-mono" title={hasPending ? data.pendingOwner : ''}>
            {hasPending ? shortAddress(data.pendingOwner) : '无'}
          </dd>
        </div>
        <div>
          <dt className="text-siteWhite">玩家之间转让</dt>
          <dd className="flex items-center gap-2">
            <span className={data.transfersEnabled ? 'text-emerald-400' : 'text-amber-400'}>
              {data.transfersEnabled ? '已打开' : '已关闭'}
            </span>
            <button
              type="button"
              className="btn-ghost"
              disabled={!canWrite || !!tx.pending}
              onClick={() => tx.run(
                'transfers',
                'setTransfersEnabled',
                [!data.transfersEnabled],
                data.transfersEnabled ? '已关闭玩家之间的转让' : '已打开玩家之间的转让',
              )}
            >
              {tx.pending === 'transfers' ? '处理中…' : data.transfersEnabled ? '关闭' : '打开'}
            </button>
          </dd>
        </div>
        <div>
          <dt className="text-siteWhite">注册玩家</dt>
          <dd>{data.players.length} 个</dd>
        </div>
        <div>
          <dt className="text-siteWhite">卡种</dt>
          <dd>{data.cardTypes.length} 个</dd>
        </div>
        <div>
          <dt className="text-siteWhite">属性 / 技能</dt>
          <dd>{data.elements.length} 个 / {data.skills.length} 个</dd>
        </div>
      </dl>
    </section>
  );
};

export default OverviewPanel;
