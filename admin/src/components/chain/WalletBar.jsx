/**
 * 钱包状态栏（链改造阶段 D）：没连接时列出发现的钱包供选择；连上后显示账户、网络、身份，可以切换网络、断开。
 */
import { L1_CHAIN_ID, L1_CHAIN_NAME } from '../../chain/config';
import { shortAddress } from '../../chain/format';

/** 钱包状态栏。wallet 是 useWallet() 的返回值；role 是当前账户的身份：admin / pending / player / none */
const WalletBar = ({ wallet, role }) => {
  const {
    wallets,
    wallet: current,
    account,
    chainId,
    onTargetChain,
    busy,
    error,
    connect,
    disconnect,
    switchChain,
  } = wallet;

  const roleBadge = {
    admin: { text: '管理员', className: 'bg-emerald-600' },
    pending: { text: '待确认的继任者', className: 'bg-amber-600' },
    player: { text: '注册玩家（不是管理员）', className: 'bg-white/20' },
    none: { text: '不是管理员', className: 'bg-white/20' },
  }[role];

  return (
    <section className="panel p-4 text-sm space-y-3">
      <div className="flex flex-wrap items-center gap-3 justify-between">
        <h2 className="font-semibold text-base">钱包</h2>
        {current && (
          <button type="button" className="btn-ghost" onClick={disconnect}>断开</button>
        )}
      </div>

      {!current && (
        <div className="space-y-2">
          {wallets.length === 0 ? (
            <p className="text-siteWhite">没有检测到钱包扩展。请在浏览器里安装 MetaMask 或 Core，再刷新页面。</p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-siteWhite">连接：</span>
              {wallets.map((item) => (
                <button
                  key={item.info.uuid}
                  type="button"
                  className="btn-primary flex items-center gap-2"
                  disabled={busy}
                  onClick={() => connect(item)}
                >
                  {item.info.icon && <img src={item.info.icon} alt="" className="h-4 w-4" />}
                  {item.info.name}
                </button>
              ))}
            </div>
          )}
          <p className="text-xs text-siteWhite">只读的内容不用连钱包也能看；建卡种、铸造等操作要连上管理员的钱包。</p>
        </div>
      )}

      {current && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <span className="flex items-center gap-2">
            {current.info.icon && <img src={current.info.icon} alt="" className="h-4 w-4" />}
            {current.info.name}
          </span>
          <span title={account} className="font-mono">{shortAddress(account)}</span>
          {onTargetChain ? (
            <span className="text-emerald-400">✓ {L1_CHAIN_NAME}</span>
          ) : (
            <span className="flex items-center gap-2">
              <span className="text-amber-400">⚠ 钱包在 chainId {chainId} 上，不是 {L1_CHAIN_NAME}（{L1_CHAIN_ID}）</span>
              <button type="button" className="btn-primary" onClick={() => switchChain()}>切换网络</button>
            </span>
          )}
          {roleBadge && (
            <span className={`px-2 py-0.5 rounded text-xs font-semibold ${roleBadge.className}`}>{roleBadge.text}</span>
          )}
        </div>
      )}

      {error && <p className="text-red-400">{error}</p>}
    </section>
  );
};

export default WalletBar;
