/**
 * 游戏前端的链配置（对战改造第 4 步：从 Fuji 上的旧合约换到我们自己的链 02CardPlayTestChain）。
 * 都是构建时环境变量（写进打包后的代码），默认是本机节点上的 02CardPlayTestChain 和对战改造第 5 步部署的卡牌合约 v2。
 * 本机模拟链上测试时用 .env.l1test 覆盖（npm run dev -- --mode l1test，launch.json 的 client-l1test）。
 *
 * 只配卡牌合约地址：对战合约从卡牌合约的 battleContract() 读，每局的规则合约用这局记下的 rules。
 * 10-27 第 5 步把卡牌合约 v2 部署到了真链，CARDS_ADDRESS 的默认值从空改成 v2 的地址。
 * 五行玩法第 3 步（11-02）起规则合约用 v2 的 ABI：v1 有的函数、事件 v2 都有、写法一样，所以 v1、v2 的对局都能用它读；
 * 一局用的是哪一版看那局规则合约的 RULES_VERSION()（v1 没有这个函数，调用失败就是 v1）。
 *
 * 三项调整第 5 步（11-03）加卡池合约：地址用 VITE_POOL_ADDRESS 配置（和卡牌合约一样），
 * 11-03 第 7 步部署到了真链，默认值从空（卡池页写「卡池还没开放」）换成真地址；本机测试用 .env.l1test 覆盖。
 *
 * 11-05 加管理后台的地址 VITE_ADMIN_URL：管理员的钱包连上后，顶栏多一个「管理后台」按钮（components/AdminButton.jsx），
 * 点了打开这个地址。默认是 Docker 里后台的地址（docker-compose.yml 的 8081 端口）。
 *
 * 11-06 加训练服务的地址 VITE_TRAINING_API_URL（训练场第 6 步，docs/训练场-进度.md）：训练局不上链，开局、盖牌、认输都发给训练服务。
 * 默认是本机的训练服务（4100 端口）。
 */
import { createPublicClient, defineChain, http } from 'viem';

import cardsAbi from './abi/AvaxGodsCardsV2.abi.json';
import battleAbi from './abi/CardBattle.abi.json';
import rulesAbi from './abi/BattleRulesV2.abi.json';
import poolAbi from './abi/CardPool.abi.json';

export const L1_RPC_URL = (import.meta.env.VITE_L1_RPC_URL
  || 'http://127.0.0.1:9650/ext/bc/4AvstMu2f8w7WM3LuUdjH5H1KiCQThVtaTJXEF1Mjn51zRan2/rpc').replace(/\/+$/, '');

export const L1_CHAIN_ID = Number(import.meta.env.VITE_L1_CHAIN_ID || 20261017);
export const L1_CHAIN_NAME = import.meta.env.VITE_L1_CHAIN_NAME || '02CardPlayTestChain';
export const CARDS_ADDRESS = import.meta.env.VITE_CARDS_ADDRESS || '0x510d224f9D2496d82a82b98a7973A8F028f581A5';
export const POOL_ADDRESS = import.meta.env.VITE_POOL_ADDRESS || '0xEA4ee06d66a7105b4C2e46DfBC1b43f69587bf59'; // 卡池合约（三项调整第 7 步部署）
export const ADMIN_URL = import.meta.env.VITE_ADMIN_URL || 'http://localhost:8081'; // 管理后台（11-05，管理员顶栏的「管理后台」按钮打开它）
export const TRAINING_API_URL = (import.meta.env.VITE_TRAINING_API_URL || 'http://localhost:4100').replace(/\/+$/, ''); // 训练服务（11-06 训练场）

// viem 用的链定义；gas 币叫 02（链改造 B1 定的）
export const l1Chain = defineChain({
  id: L1_CHAIN_ID,
  name: L1_CHAIN_NAME,
  nativeCurrency: { name: '02', symbol: '02', decimals: 18 },
  rpcUrls: { default: { http: [L1_RPC_URL] } },
});

// 读链用的客户端：直接连 RPC，不经过钱包（钱包有自己的区块缓存，经过它看到新块要慢很多）。
// 链没交易不出块、有交易 0.1 秒出块，每 0.5 秒查一次新块就够了
export const publicClient = createPublicClient({
  chain: l1Chain,
  transport: http(L1_RPC_URL),
  pollingInterval: 500,
});

// 卡牌合约 v2：地址 + ABI（ABI 从 web3/artifacts/contracts/ 复制，只保留 abi，和后台的一样）
export const cardsContract = { address: CARDS_ADDRESS, abi: cardsAbi };

/** 对战合约（地址从卡牌合约读出来） */
export const battleContractAt = (address) => ({ address, abi: battleAbi });

/** 规则合约（每局开房时记下的地址） */
export const rulesContractAt = (address) => ({ address, abi: rulesAbi });

// 卡池合约：地址 + ABI；没配置地址时是 null（三项调整第 5 步）
export const poolContract = POOL_ADDRESS ? { address: POOL_ADDRESS, abi: poolAbi } : null;
