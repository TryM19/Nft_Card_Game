// 本机模拟链初始化（链改造阶段 D 测后台页面用；对战改造第 3 步改成部署 v2 三个合约）：
// 在 hardhat-node-l1（127.0.0.1:8546，chainId 20261017）上用 0 号测试账户依次部署
//   卡牌合约 v2 AvaxGodsCardsV2（管理员 = 0 号账户）→ 对战合约 CardBattle → 规则合约 BattleRulesV1，
// 再把三个合约互相登记（battle.setRules、cards.setBattleContract），最后让 1 ~ 3 号测试账户注册成玩家。
// 用法：先 npx hardhat build（要用 artifacts/ 里的编译结果），启动 launch.json 的 hardhat-node-l1（全新的链），
// 再在 web3/ 下运行 node scripts/local-l1-setup.mjs
// 只连本机模拟链，用 Hardhat 自带的测试账户（节点替它们签名），不碰真链、不用 .env 私钥。
import { existsSync, readFileSync } from 'node:fs';

import { createPublicClient, createWalletClient, defineChain, http } from 'viem';

const RPC = process.env.LOCAL_L1_RPC_URL ?? 'http://127.0.0.1:8546';
const CHAIN_ID = Number(process.env.LOCAL_L1_CHAIN_ID || 20261017);

const chain = defineChain({
  id: CHAIN_ID,
  name: '本机模拟链（测试）',
  nativeCurrency: { name: '02', symbol: '02', decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
});

const NICKNAMES = ['玩家一号🔥', 'Bob', '测试玩家三'];

/** 读 npx hardhat build 编译出来的合约（ABI + 字节码），没编译就提示先编译 */
const artifact = (name) => {
  const url = new URL(`../artifacts/contracts/${name}.sol/${name}.json`, import.meta.url);
  if (!existsSync(url)) throw new Error(`没找到 ${name} 的编译结果，先在 web3/ 下运行 npx hardhat build`);
  return JSON.parse(readFileSync(url, 'utf8'));
};

const cardsArtifact = artifact('AvaxGodsCardsV2');
const battleArtifact = artifact('CardBattle');
const rulesArtifact = artifact('BattleRulesV1');

const publicClient = createPublicClient({ chain, transport: http(RPC), pollingInterval: 100 });

/** 用节点上的测试账户 address 发一笔交易并等它确认，返回回执；失败就抛异常 */
const send = async (address, request) => {
  const wallet = createWalletClient({ account: address, chain, transport: http(RPC) });
  const hash = request.bytecode ? await wallet.deployContract(request) : await wallet.writeContract(request);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error(`交易失败：${hash}`);
  return receipt;
};

/** 主流程：检查是全新的本机模拟链 → 部署三个合约并互相登记 → 注册 3 个玩家 → 打印结果 */
const main = async () => {
  const chainId = await publicClient.getChainId();
  if (chainId !== CHAIN_ID) throw new Error(`chainId 是 ${chainId}，不是 ${CHAIN_ID}。先启动 launch.json 的 hardhat-node-l1`);
  const accounts = await publicClient.request({ method: 'eth_accounts' });
  const [admin, ...others] = accounts;
  const nonce = await publicClient.getTransactionCount({ address: admin });
  if (nonce !== 0) throw new Error('这条模拟链已经初始化过了（0 号账户发过交易）。要重来就重启 hardhat-node-l1');

  // 0 号账户的第一笔交易部署卡牌合约，所以地址固定是 0x5FbDB…0aa3（admin/.env.l1test 里写的就是它）
  const { contractAddress: cards } = await send(admin, {
    abi: cardsArtifact.abi,
    bytecode: cardsArtifact.bytecode,
    args: [admin],
  });

  const { contractAddress: battle } = await send(admin, {
    abi: battleArtifact.abi,
    bytecode: battleArtifact.bytecode,
    args: [cards],
  });

  const { contractAddress: rules } = await send(admin, {
    abi: rulesArtifact.abi,
    bytecode: rulesArtifact.bytecode,
    args: [cards, battle],
  });

  await send(admin, { address: battle, abi: battleArtifact.abi, functionName: 'setRules', args: [rules] });
  await send(admin, { address: cards, abi: cardsArtifact.abi, functionName: 'setBattleContract', args: [battle] });
  console.log(`卡牌合约 v2：${cards}（管理员 = 0 号账户 ${admin}）`);
  console.log(`对战合约：${battle}`);
  console.log(`规则合约 v1：${rules}`);

  for (const [i, nickname] of NICKNAMES.entries()) {
    await send(others[i], { address: cards, abi: cardsArtifact.abi, functionName: 'registerPlayer', args: [nickname] });
    console.log(`玩家 ${i + 1}：${others[i]}（${nickname}）`);
  }

  console.log(
    'owner =',
    await publicClient.readContract({ address: cards, abi: cardsArtifact.abi, functionName: 'owner' }),
  );

  console.log(
    'cards.battleContract =',
    await publicClient.readContract({ address: cards, abi: cardsArtifact.abi, functionName: 'battleContract' }),
  );

  console.log(
    'battle.rules =',
    await publicClient.readContract({ address: battle, abi: battleArtifact.abi, functionName: 'rules' }),
  );
};

await main();
