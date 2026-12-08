// 本机模拟链的卡池（三项调整第 3 步，11-03）。先跑 local-l1-setup.mjs、local-l1-testdata.mjs，再跑这个：
//   - 9 号测试账户在这条链上的第一笔交易部署卡池合约 CardPool，所以地址固定（游戏和后台的 .env.l1test 写的就是它）
//   - 管理员（0 号测试账户）往卡池里投放火人 20 张、水灵 20 张，打开卡牌合约「玩家之间转让」的开关
// 用法：先 npx hardhat build，再在 web3/ 下运行 node scripts/local-l1-pool.mjs
// 只连本机模拟链，用 Hardhat 自带的测试账户（节点替它们签名），不碰真链、不用 .env 私钥。
import { existsSync, readFileSync } from 'node:fs';

import { createPublicClient, createWalletClient, defineChain, http } from 'viem';

const RPC = process.env.LOCAL_L1_RPC_URL ?? 'http://127.0.0.1:8546';
const CHAIN_ID = Number(process.env.LOCAL_L1_CHAIN_ID || 20261017);
const CARDS = '0x5FbDB2315678afecb367f032d93F642f64180aa3'; // local-l1-setup.mjs 部署的卡牌合约 v2（地址固定）

const DROPS = [
  [1n, 20n], // 火人
  [2n, 20n], // 水灵
];

const chain = defineChain({
  id: CHAIN_ID,
  name: '本机模拟链（测试）',
  nativeCurrency: { name: '02', symbol: '02', decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
});

/** 读 npx hardhat build 编译出来的合约（ABI + 字节码），没编译就提示先编译 */
const artifact = (name) => {
  const url = new URL(`../artifacts/contracts/${name}.sol/${name}.json`, import.meta.url);
  if (!existsSync(url)) throw new Error(`没找到 ${name} 的编译结果，先在 web3/ 下运行 npx hardhat build`);
  return JSON.parse(readFileSync(url, 'utf8'));
};

const cardsArtifact = artifact('AvaxGodsCardsV2');
const poolArtifact = artifact('CardPool');

const publicClient = createPublicClient({ chain, transport: http(RPC), pollingInterval: 100 });

/** 用节点上的测试账户 address 发一笔交易并等它确认，返回回执；失败就抛异常 */
const send = async (address, request) => {
  const wallet = createWalletClient({ account: address, chain, transport: http(RPC) });
  const hash = request.bytecode ? await wallet.deployContract(request) : await wallet.writeContract(request);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error(`交易失败：${hash}`);
  return receipt;
};

/** 主流程：检查 9 号账户没发过交易 → 部署卡池 → 投放 → 打开转让 → 打印结果 */
const main = async () => {
  const chainId = await publicClient.getChainId();
  if (chainId !== CHAIN_ID) throw new Error(`chainId 是 ${chainId}，不是 ${CHAIN_ID}。先启动 launch.json 的 hardhat-node-l1`);
  const accounts = await publicClient.request({ method: 'eth_accounts' });
  const admin = accounts[0];
  const deployer = accounts[9];
  const nonce = await publicClient.getTransactionCount({ address: deployer });
  if (nonce !== 0) throw new Error('9 号账户已经发过交易，卡池地址就不是固定的那个了。要重来就重启 hardhat-node-l1');

  const cards = { address: CARDS, abi: cardsArtifact.abi };

  const { contractAddress: pool } = await send(deployer, {
    abi: poolArtifact.abi,
    bytecode: poolArtifact.bytecode,
    args: [CARDS],
  });

  console.log(`卡池合约：${pool}（9 号账户 ${deployer} 部署）`);

  for (const [cardId, amount] of DROPS) {
    await send(admin, { ...cards, functionName: 'mint', args: [pool, cardId, amount] });
  }

  await send(admin, { ...cards, functionName: 'setTransfersEnabled', args: [true] });

  const entries = await publicClient.readContract({
    address: pool,
    abi: poolArtifact.abi,
    functionName: 'getPool',
    args: [admin],
  });

  for (const entry of entries) console.log(`卡种 ${entry.cardId}：卡池里 ${entry.available} 张`);

  console.log(
    '领取上限 =',
    await publicClient.readContract({ address: pool, abi: poolArtifact.abi, functionName: 'claimLimit' }),
  );

  console.log('转让开关 =', await publicClient.readContract({ ...cards, functionName: 'transfersEnabled' }));
};

await main();
