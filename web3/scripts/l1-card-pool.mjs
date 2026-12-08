// 三项调整第 7 步（11-03）：真链上把卡池开起来。卡池合约先用 Ignition 部署好
// （ignition/modules/CardPool.ts，部署 id cardsL1-card-pool），地址从部署记录读。然后这个脚本按需要发：
//   1. 卡牌合约 setTransfersEnabled(true)：打开「玩家之间转让」（卡池把卡转给玩家要它开着；已经开着就不发）
//   2. 卡牌合约 mint(卡池, 卡种, 张数)：--stock 卡种:张数 表示「卡池里补到这么多张」，已经够了就不发（可以写多个）
//   3. 给水龙头账户转 02：--faucet 个数 表示「水龙头账户补到这么多个 02」，已经够了就不发
// 用法（在 web3/ 下）：
//   node scripts/l1-card-pool.mjs --stock 1:200 --faucet 500          → 只模拟，列出要发的交易和 gas，不发
//   node scripts/l1-card-pool.mjs --stock 1:200 --faucet 500 --send   → 真发
// 可以重跑：已经做到的不再发。用 web3/.env 的 PRIVATE_KEY 在本机签名（不打印），必须是卡牌合约的 owner；
// 环境变量里已经有 PRIVATE_KEY 时用环境变量的。
// 本机演练：L1_RPC_URL=http://127.0.0.1:8546 PRIVATE_KEY=<本机测试账户的私钥> CARDS_ADDRESS=<本机卡牌合约>
//   DEPLOYMENT_ID=<演练用的部署 id> FAUCET_ADDRESS=<本机的一个账户> node scripts/l1-card-pool.mjs …
import { existsSync, readFileSync } from 'node:fs';

import { createPublicClient, createWalletClient, defineChain, formatEther, http, parseEther } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const envFile = new URL('../.env', import.meta.url);
if (existsSync(envFile) && !process.env.PRIVATE_KEY) process.loadEnvFile(envFile);

// 和 hardhat.config.ts 的 cardsL1 一样：默认连本机 Docker 节点，节点换地方时设 L1_RPC_URL
const RPC = process.env.L1_RPC_URL
  ?? 'http://127.0.0.1:9650/ext/bc/4AvstMu2f8w7WM3LuUdjH5H1KiCQThVtaTJXEF1Mjn51zRan2/rpc';

const CHAIN_ID = 20261017;
const CARDS = process.env.CARDS_ADDRESS ?? '0x510d224f9D2496d82a82b98a7973A8F028f581A5';
const DEPLOYMENT_ID = process.env.DEPLOYMENT_ID ?? 'cardsL1-card-pool';
const FAUCET = process.env.FAUCET_ADDRESS ?? '0x18FFFc99698eca2d67dC2C8357B14b93fC278660'; // 资源服务水龙头的账户

const chain = defineChain({
  id: CHAIN_ID,
  name: '02CardPlayTestChain',
  nativeCurrency: { name: '02', symbol: '02', decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
});

/** 读编译好的合约 ABI */
const abiOf = (name) => (
  JSON.parse(readFileSync(new URL(`../artifacts/contracts/${name}.sol/${name}.json`, import.meta.url), 'utf8')).abi
);

/** 从 Ignition 的部署记录读卡池合约的地址 */
const deployedPool = () => {
  const file = new URL(`../ignition/deployments/${DEPLOYMENT_ID}/deployed_addresses.json`, import.meta.url);
  if (!existsSync(file)) throw new Error(`没有部署记录 ${DEPLOYMENT_ID}，先用 Ignition 部署 CardPool`);
  return JSON.parse(readFileSync(file, 'utf8'))['CardPoolModule#CardPool'];
};

/** 读命令行参数：--stock 卡种:张数（可以多个）、--faucet 个数、--send */
const parseArgs = (argv) => {
  const stocks = [];
  let faucet = null;

  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--stock') {
      const [cardId, amount] = (argv[i + 1] ?? '').split(':').map(Number);

      if (!Number.isInteger(cardId) || cardId < 1 || !Number.isInteger(amount) || amount < 1) {
        throw new Error('--stock 要写成 卡种:张数，比如 --stock 1:200');
      }

      stocks.push({ cardId: BigInt(cardId), amount: BigInt(amount) });
      i += 1;
    } else if (argv[i] === '--faucet') {
      faucet = parseEther(argv[i + 1] ?? '');
      i += 1;
    }
  }

  return { stocks, faucet, send: argv.includes('--send') };
};

/** 主流程：查身份和卡池 → 算出要发的交易 → 只模拟就列出来；带 --send 就逐笔发 → 打印结果 */
const main = async () => {
  const { stocks, faucet, send } = parseArgs(process.argv.slice(2));
  const key = process.env.PRIVATE_KEY;
  if (!key) throw new Error('web3/.env 里没有 PRIVATE_KEY');
  const account = privateKeyToAccount(key.startsWith('0x') ? key : `0x${key}`);
  const publicClient = createPublicClient({ chain, transport: http(RPC) });
  const walletClient = createWalletClient({ account, chain, transport: http(RPC) });
  const cards = { address: CARDS, abi: abiOf('AvaxGodsCardsV2') };
  const pool = { address: deployedPool(), abi: abiOf('CardPool') };
  const read = (contract, functionName, args = []) => publicClient.readContract({ ...contract, functionName, args });

  if ((await publicClient.getChainId()) !== CHAIN_ID) throw new Error(`chainId 不是 ${CHAIN_ID}`);

  if ((await read(cards, 'owner')).toLowerCase() !== account.address.toLowerCase()) {
    throw new Error('PRIVATE_KEY 不是卡牌合约的管理员');
  }

  if ((await read(pool, 'cards')).toLowerCase() !== CARDS.toLowerCase()) throw new Error('卡池合约登记的卡牌合约不是这个');
  if (!(await read(cards, 'isPlayer', [pool.address]))) throw new Error('卡池合约没有注册成玩家');
  console.log(`管理员 ${account.address}，卡池 ${pool.address}，${send ? '真发' : '只模拟（加 --send 才真发）'}`);

  // 算出要发的交易：每笔是 { note, contract 调用 } 或 { note, 转账 }
  const plan = [];

  if (!(await read(cards, 'transfersEnabled'))) {
    plan.push({
      note: '卡牌合约 setTransfersEnabled(true)：打开玩家之间转让',
      call: { ...cards, functionName: 'setTransfersEnabled', args: [true] },
    });
  }

  for (const { cardId, amount } of stocks) {
    const card = await read(cards, 'getCardType', [cardId]);
    const have = await read(cards, 'balanceOf', [pool.address, cardId]);

    if (have >= amount) {
      console.log(`卡池里「${card.name}」已经有 ${have} 张，不用补到 ${amount} 张`);
      continue;
    }

    const left = card.maxSupply - (await read(cards, 'totalSupply', [cardId]));
    if (amount - have > left) throw new Error(`「${card.name}」只能再发 ${left} 张，补不到 ${amount} 张`);

    plan.push({
      note: `卡牌合约 mint(卡池, #${cardId} ${card.name}, ${amount - have})：卡池里 ${have} → ${amount} 张`,
      call: { ...cards, functionName: 'mint', args: [pool.address, cardId, amount - have] },
    });
  }

  if (faucet !== null) {
    const have = await publicClient.getBalance({ address: FAUCET });

    if (have >= faucet) console.log(`水龙头账户已经有 ${formatEther(have)} 个 02，不用补到 ${formatEther(faucet)} 个`);
    else plan.push({
      note: `给水龙头 ${FAUCET} 转 ${formatEther(faucet - have)} 个 02：${formatEther(have)} → ${formatEther(faucet)} 个`,
      transfer: { to: FAUCET, value: faucet - have },
    });
  }

  if (plan.length === 0) console.log('没有要发的交易');

  // 逐笔：先模拟、估 gas；真发时签名发送并等确认
  const gasPrice = await publicClient.getGasPrice();

  for (const [i, item] of plan.entries()) {
    const gas = item.call
      ? await publicClient.estimateContractGas({ ...item.call, account })
      : await publicClient.estimateGas({ account, ...item.transfer });

    console.log(`${i + 1}. ${item.note}（估算 gas ${gas}，约 ${formatEther(gas * gasPrice)} 个 02）`);
    if (!send) continue;
    let hash;

    if (item.call) {
      const { request } = await publicClient.simulateContract({ ...item.call, account });
      hash = await walletClient.writeContract(request);
    } else {
      hash = await walletClient.sendTransaction(item.transfer);
    }

    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== 'success') throw new Error(`交易失败：${hash}`);
    console.log(`   ✓ 块 ${receipt.blockNumber}，gas ${receipt.gasUsed}，${hash}`);
  }

  // 打印现在的样子
  const entries = await read(pool, 'getPool', ['0x0000000000000000000000000000000000000000']);
  console.log('转让开关 =', await read(cards, 'transfersEnabled'), '，领取上限 =', await read(pool, 'claimLimit'));
  for (const entry of entries) console.log(`卡池：卡种 #${entry.cardId} 有 ${entry.available} 张，被领走 ${entry.totalClaimed} 张`);
  console.log('水龙头账户余额 =', formatEther(await publicClient.getBalance({ address: FAUCET })), '个 02');
};

await main();
