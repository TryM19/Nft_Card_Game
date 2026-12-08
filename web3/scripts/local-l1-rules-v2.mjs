// 本机模拟链换成规则合约 v2（五行玩法第 2 步：测后台用；也是第 4 步上真链的演练）。
// 先跑 local-l1-setup.mjs（部署三个合约，规则合约是 v1），要测对战再跑 local-l1-testdata.mjs，然后跑这个：
//   1. 部署规则合约 v2 BattleRulesV2（卡牌合约、对战合约用现有的）
//   2. 把现在的规则合约里配过的技能效果、出牌加成、技能组合搬到 v2（按它现在的配置读，空的不搬）
//   3. 卡牌合约里补上五行属性（金、木、水、火、土；名字已经有的跳过）
//   4. 填克制表（五行相克，各攻击 +20%、防御 −15%）、相生表（五行相生，每点 0.1）
//   5. 对战合约 setRules 切到 v2（之后新开的对局用 v2，已经开的照旧用原来的规则合约）
// 用法：先 npx hardhat build，再在 web3/ 下运行 node scripts/local-l1-rules-v2.mjs（重跑会再部署一个新的 v2 并切过去）
// 只连本机模拟链，用 Hardhat 自带的测试账户（节点替它们签名），不碰真链、不用 .env 私钥。
import { existsSync, readFileSync } from 'node:fs';

import { createPublicClient, createWalletClient, defineChain, http } from 'viem';

const RPC = process.env.LOCAL_L1_RPC_URL ?? 'http://127.0.0.1:8546';
const CHAIN_ID = Number(process.env.LOCAL_L1_CHAIN_ID || 20261017);
const CARDS = '0x5FbDB2315678afecb367f032d93F642f64180aa3'; // local-l1-setup.mjs 部署的卡牌合约 v2（地址固定）
const ELEMENTS = ['金', '木', '水', '火', '土'];
const COUNTERS = [['木', '土'], ['土', '水'], ['水', '火'], ['火', '金'], ['金', '木']]; // 五行相克：前一个克后一个
const GENERATIONS = [['木', '火'], ['火', '土'], ['土', '金'], ['金', '水'], ['水', '木']]; // 五行相生：前一个生后一个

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

const rulesV2Artifact = artifact('BattleRulesV2');
const cards = { address: CARDS, abi: artifact('AvaxGodsCardsV2').abi };
const battleAbi = artifact('CardBattle').abi;

const publicClient = createPublicClient({ chain, transport: http(RPC), pollingInterval: 100 });

/** 用节点上的测试账户 account 发一笔交易（部署或调写函数）并等确认，返回回执；失败就抛异常 */
const send = async (account, request) => {
  const wallet = createWalletClient({ account, chain, transport: http(RPC) });
  const hash = request.bytecode ? await wallet.deployContract(request) : await wallet.writeContract(request);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error(`交易失败：${hash}`);
  return receipt;
};

/** 读合约的一个只读函数（默认是卡牌合约） */
const read = (functionName, args = [], contract = cards) => (
  publicClient.readContract({ ...contract, functionName, args })
);

/** 第 2 步：把旧规则合约现在的技能效果、出牌加成、技能组合搬到 v2（v2 的这几个查询和 v1 一样，用 v2 的 ABI 读就行） */
const copyConfig = async (admin, oldRules, rulesV2) => {
  const skillCount = Number(await read('skillCount'));

  for (let id = 1; id <= skillCount; id += 1) {
    const effects = await read('getSkillEffects', [id], oldRules);
    if (effects.length) await send(admin, { ...rulesV2, functionName: 'setSkillEffects', args: [id, effects] });
  }

  const cardTypeCount = Number(await read('cardTypeCount'));

  for (let id = 1; id <= cardTypeCount; id += 1) {
    const bonus = await read('getCardBonus', [BigInt(id)], oldRules);

    if (bonus.hp || bonus.mana || bonus.attack || bonus.defense) {
      await send(admin, { ...rulesV2, functionName: 'setCardBonus', args: [BigInt(id), bonus] });
    }
  }

  for (const pair of await read('getComboPairs', [], oldRules)) {
    const effects = await read('getComboEffects', [pair.skillA, pair.skillB], oldRules);

    if (effects.length) {
      await send(admin, { ...rulesV2, functionName: 'setComboEffects', args: [pair.skillA, pair.skillB, effects] });
    }
  }
};

/** 第 3 步：补上五行属性（已经有的按名字跳过），返回 属性名 → 编号 */
const ensureElements = async (admin) => {
  const existing = await read('getAllElements');

  for (const name of ELEMENTS) {
    if (!existing.includes(name)) await send(admin, { ...cards, functionName: 'addElement', args: [name] });
  }

  const names = await read('getAllElements');
  return Object.fromEntries(names.map((name, i) => [name, i + 1]));
};

/** 主流程：检查环境 → 部署 v2 → 搬配置 → 补属性 → 填克制表、相生表 → 切换规则合约 → 打印结果 */
const main = async () => {
  if (await publicClient.getChainId() !== CHAIN_ID) throw new Error(`不是 chainId ${CHAIN_ID} 的本机模拟链`);

  if ((await publicClient.getCode({ address: CARDS })) === undefined) {
    throw new Error('卡牌合约还没部署，先运行 node scripts/local-l1-setup.mjs');
  }

  const [admin] = await publicClient.request({ method: 'eth_accounts' });
  const battle = { address: await read('battleContract'), abi: battleAbi };
  const oldRules = { address: await read('rules', [], battle), abi: rulesV2Artifact.abi };

  // 1. 部署
  const { contractAddress } = await send(admin, {
    abi: rulesV2Artifact.abi,
    bytecode: rulesV2Artifact.bytecode,
    args: [CARDS, battle.address],
  });

  const rulesV2 = { address: contractAddress, abi: rulesV2Artifact.abi };
  console.log(`规则合约 v2：${contractAddress}（原来的规则合约 ${oldRules.address}）`);

  // 2. ~ 4. 搬配置、补属性、填表
  await copyConfig(admin, oldRules, rulesV2);
  const elementId = await ensureElements(admin);

  const counters = COUNTERS.map(([attacker, defender]) => ({
    attacker: elementId[attacker],
    defender: elementId[defender],
    attackBonus: 20,
    defenseCut: 15,
  }));

  const generations = GENERATIONS.map(([supporter, target]) => ({
    supporter: elementId[supporter],
    target: elementId[target],
    perPoint: 10,
  }));

  await send(admin, { ...rulesV2, functionName: 'setCounters', args: [counters] });
  await send(admin, { ...rulesV2, functionName: 'setGenerations', args: [generations] });

  // 5. 切换
  await send(admin, { ...battle, functionName: 'setRules', args: [contractAddress] });

  console.log('属性：', Object.entries(elementId).map(([name, id]) => `#${id} ${name}`).join('、'));
  console.log('v2 配置版本：', await read('configVersion', [], rulesV2));
  console.log('battle.rules =', await read('rules', [], battle));
};

await main();
