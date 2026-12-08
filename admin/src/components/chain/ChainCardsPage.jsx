/**
 * 「链上卡牌」页面（链改造阶段 D）：连钱包，读写卡牌合约 AvaxGodsCards。
 * 读：不连钱包也能看（直接连读链 RPC）。写：要连管理员钱包、钱包在 02CardPlayTestChain 上；合约本身也只认管理员。
 * 三项调整第 4 步（11-03）加「卡池」面板（在「玩家」后面）。
 */
import { CARDS_ADDRESS, L1_CHAIN_ID, L1_CHAIN_NAME, L1_RPC_URL, POOL_ADDRESS } from '../../chain/config';
import { sameAddress, ZERO_ADDRESS } from '../../chain/format';
import { useCardsData } from '../../chain/useCardsData';
import { useTxRunner } from '../../chain/useTxRunner';
import { useWallet } from '../../chain/useWallet';
import BattleRulesPanel from './BattleRulesPanel';
import BattleSettingsPanel from './BattleSettingsPanel';
import CardPoolPanel from './CardPoolPanel';
import CardTypesPanel from './CardTypesPanel';
import CatalogPanel from './CatalogPanel';
import HandoverPanel from './HandoverPanel';
import MatchesPanel from './MatchesPanel';
import OverviewPanel from './OverviewPanel';
import PlayersPanel from './PlayersPanel';
import WalletBar from './WalletBar';

/** 链上卡牌页面：钱包栏、概览、卡种、属性和技能、对战设置、对战规则、对局（对战改造第 3 步加）、玩家（含锁卡）、卡池、管理员交接 */
const ChainCardsPage = ({ notify }) => {
  const wallet = useWallet();
  const { data, loading, error, refresh } = useCardsData();
  const tx = useTxRunner({ walletClient: wallet.walletClient, notify, refresh });

  const { account } = wallet;
  const isAdmin = !!data && sameAddress(data.owner, account);
  const isPending = !!data && data.pendingOwner !== ZERO_ADDRESS && sameAddress(data.pendingOwner, account);
  const isPlayer = !!data && data.players.some((item) => sameAddress(item.account, account));
  let role = null;
  if (account && data) role = isAdmin ? 'admin' : isPending ? 'pending' : isPlayer ? 'player' : 'none';

  const canSend = !!wallet.walletClient && wallet.onTargetChain; // 钱包连着、在对的网络上
  const canWrite = canSend && isAdmin; // 管理员操作

  return (
    <div className="space-y-6">
      <details className="panel p-4 text-sm">
        <summary className="cursor-pointer font-semibold">链：{L1_CHAIN_NAME}（chainId {L1_CHAIN_ID}）</summary>
        <div className="mt-2 space-y-1">
          <p className="break-all"><span className="text-siteWhite">RPC：</span>{L1_RPC_URL}</p>
          <p className="break-all"><span className="text-siteWhite">卡牌合约：</span>{CARDS_ADDRESS}</p>
          <p className="break-all"><span className="text-siteWhite">卡池合约：</span>{POOL_ADDRESS || '没配置（卡池还没开放）'}</p>
        </div>
      </details>

      <WalletBar wallet={wallet} role={role} />

      {error && <p className="panel p-4 text-red-400 text-sm">{error}（检查本机节点是否在运行：docker start avago）</p>}
      {!data && !error && <p className="text-siteWhite text-sm">正在读链…</p>}

      {data && (
        <>
          {account && !isAdmin && !isPending && (
            <p className="text-amber-400 text-sm">当前钱包不是管理员，只能查看。要管理卡牌，请在钱包里切换到管理员账户。</p>
          )}
          <OverviewPanel
            data={data}
            account={account}
            canWrite={canWrite}
            tx={tx}
            onRefresh={refresh}
            loading={loading}
          />
          <CardTypesPanel data={data} canWrite={canWrite} tx={tx} notify={notify} />
          <CatalogPanel data={data} canWrite={canWrite} tx={tx} />
          <BattleSettingsPanel data={data} canWrite={canWrite} tx={tx} />
          <BattleRulesPanel data={data} canWrite={canWrite} tx={tx} />
          <MatchesPanel data={data} canSend={canSend} tx={tx} />
          <PlayersPanel data={data} canWrite={canWrite} tx={tx} />
          <CardPoolPanel data={data} canWrite={canWrite} tx={tx} />
          <HandoverPanel
            data={data}
            account={account}
            isAdmin={isAdmin}
            isPending={isPending}
            canSend={canSend}
            tx={tx}
          />
        </>
      )}
    </div>
  );
};

export default ChainCardsPage;
