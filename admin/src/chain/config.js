/**
 * 「链上卡牌」页面的链配置（链改造阶段 D）。
 * 都是构建时环境变量（写进打包后的代码），默认是本机节点上的 02CardPlayTestChain 和对战改造第 5 步部署的卡牌合约 v2。
 * 本机模拟链上测试时用 .env.l1test 覆盖（npm run dev -- --mode l1test）。
 *
 * 对战改造（10-26）起用卡牌合约 v2 的 ABI。对战合约、规则合约的地址不用配置：
 * 从卡牌合约的 battleContract() 读对战合约，再从对战合约的 rules() 读规则合约。
 * 10-27 第 5 步把 v2 部署到了真链，CARDS_ADDRESS 的默认值从旧合约 v1（0x9864…15c3，B4 部署，以后不用）换成 v2。
 * 五行玩法第 2 步（11-02）起规则合约用 v2 的 ABI：v1 有的函数 v2 都有、写法一样，所以 v1、v2 的规则合约都能用它读写；
 * 是哪一版看 RULES_VERSION()（v1 没有这个函数，调用失败就是 v1）。
 *
 * 三项调整第 4 步（11-03）加卡池合约：地址用 VITE_POOL_ADDRESS 配置（和卡牌合约一样），
 * 11-03 第 7 步部署到了真链，默认值从空（页面写「卡池还没开放」）换成真地址；本机测试用 .env.l1test 覆盖。
 */
import { createPublicClient, defineChain, http } from 'viem';

import rulesAbi from '../contracts/BattleRulesV2.abi.json';
import cardsAbi from '../contracts/AvaxGodsCardsV2.abi.json';
import battleAbi from '../contracts/CardBattle.abi.json';
import poolAbi from '../contracts/CardPool.abi.json';

export const L1_RPC_URL = (import.meta.env.VITE_L1_RPC_URL
  || 'http://127.0.0.1:9650/ext/bc/4AvstMu2f8w7WM3LuUdjH5H1KiCQThVtaTJXEF1Mjn51zRan2/rpc').replace(/\/+$/, '');

export const L1_CHAIN_ID = Number(import.meta.env.VITE_L1_CHAIN_ID || 20261017);
export const L1_CHAIN_NAME = import.meta.env.VITE_L1_CHAIN_NAME || '02CardPlayTestChain';
export const CARDS_ADDRESS = import.meta.env.VITE_CARDS_ADDRESS || '0x510d224f9D2496d82a82b98a7973A8F028f581A5';
export const POOL_ADDRESS = import.meta.env.VITE_POOL_ADDRESS || '0xEA4ee06d66a7105b4C2e46DfBC1b43f69587bf59'; // 卡池合约（三项调整第 7 步部署）

// viem 用的链定义；gas 币叫 02（B1 定的）
export const l1Chain = defineChain({
  id: L1_CHAIN_ID,
  name: L1_CHAIN_NAME,
  nativeCurrency: { name: '02', symbol: '02', decimals: 18 },
  rpcUrls: { default: { http: [L1_RPC_URL] } },
});

// 读链用的客户端：直接连 RPC，不经过钱包。链 0.1 秒出块，所以每 0.2 秒查一次（viem 默认 4 秒，界面会慢）
export const publicClient = createPublicClient({
  chain: l1Chain,
  transport: http(L1_RPC_URL),
  pollingInterval: 200,
});

// 卡牌合约：地址 + ABI（ABI 从 web3/artifacts/contracts/ 复制，只保留 abi）
export const cardsContract = { address: CARDS_ADDRESS, abi: cardsAbi };

/** 对战合约（地址从卡牌合约读出来） */
export const battleContractAt = (address) => ({ address, abi: battleAbi });

/** 规则合约（地址从对战合约读出来） */
export const rulesContractAt = (address) => ({ address, abi: rulesAbi });

// 卡池合约：地址 + ABI；没配置地址时是 null（三项调整第 4 步）
export const poolContract = POOL_ADDRESS ? { address: POOL_ADDRESS, abi: poolAbi } : null;
