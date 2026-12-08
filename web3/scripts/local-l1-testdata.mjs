// 本机模拟链的对战测试数据（对战改造第 4 步：测游戏前端用）。先跑 local-l1-setup.mjs 部署好三个合约，再跑这个：
//   - 管理员（0 号测试账户）建属性「火」「水」、技能「点火」「回魔」，
//     卡种「火人」（原生值 10，点火 3 次、每次 2 Mana）和「水灵」（原生值 8，额外出牌消耗 1，回魔 2 次、每回合最多 1 次、
//     每次 1 Mana、全防御时每次多回 2 Mana）；卡面都用真链上「火人」的元数据（IPFS 上已有，CID 见下面）
//   - 规则合约里配技能效果：点火 = 持续掉血 2 点、2 回合；回魔 = 治疗 2
//   - 给 1 ~ 3 号测试账户（local-l1-setup.mjs 注册的 3 个玩家）各铸造 6 张火人、4 张水灵
// 用法：在 web3/ 下运行 node scripts/local-l1-testdata.mjs
// 只连本机模拟链，用 Hardhat 自带的测试账户（节点替它们签名），不碰真链、不用 .env 私钥。
import { existsSync, readFileSync } from 'node:fs';

import { createPublicClient, createWalletClient, defineChain, http } from 'viem';

const RPC = process.env.LOCAL_L1_RPC_URL ?? 'http://127.0.0.1:8546';
const CHAIN_ID = Number(process.env.LOCAL_L1_CHAIN_ID || 20261017);
const CARDS = '0x5FbDB2315678afecb367f032d93F642f64180aa3'; // local-l1-setup.mjs 部署的卡牌合约 v2（地址固定）
// 真链上「火人」的元数据 CID（10-27 从旧卡牌合约读的，pin 在我们的 IPFS 节点上，资源服务能直接读）
const FIRE_MAN_CID = process.env.LOCAL_FIRE_METADATA_CID || 'bafkreict3he7gbfdlgmr36rp5iwub6u4cbj53sut7bofp5l42tmgj6v3nm';

const chain = defineChain({
  id: CHAIN_ID,
  name: '本机模拟链（测试）',
  nativeCurrency: { name: '02', symbol: '02', decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
});

/** 读 npx hardhat build 编译出来的合约 ABI，没编译就提示先编译 */
const abiOf = (name) => {
  const url = new URL(`../artifacts/contracts/${name}.sol/${name}.json`, import.meta.url);
  if (!existsSync(url)) throw new Error(`没找到 ${name} 的编译结果，先在 web3/ 下运行 npx hardhat build`);
  return JSON.parse(readFileSync(url, 'utf8')).abi;
};

const cards = { address: CARDS, abi: abiOf('AvaxGodsCardsV2') };
const battleAbi = abiOf('CardBattle');
const rulesAbi = abiOf('BattleRulesV1');

const publicClient = createPublicClient({ chain, transport: http(RPC), pollingInterval: 100 });

/** 用节点上的测试账户 account 调一个写函数并等确认；失败就抛异常 */
const send = async (account, request) => {
  const wallet = createWalletClient({ account, chain, transport: http(RPC) });
  const hash = await wallet.writeContract(request);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error(`交易失败：${hash}`);
  return receipt;
};

/** 主流程：检查合约已部署、还没建过测试数据 → 建属性、技能、卡种 → 配技能效果 → 铸造 → 打印结果 */
const main = async () => {
  if (await publicClient.getChainId() !== CHAIN_ID) throw new Error(`不是 chainId ${CHAIN_ID} 的本机模拟链`);

  if ((await publicClient.getCode({ address: CARDS })) === undefined) {
    throw new Error('卡牌合约还没部署，先运行 node scripts/local-l1-setup.mjs');
  }

  // 读合约的一个只读函数（默认是卡牌合约）
  const read = (functionName, args = [], contract = cards) => (
    publicClient.readContract({ ...contract, functionName, args })
  );

  if (await read('cardTypeCount') !== 0n) throw new Error('已经建过卡种了。要重来就重启 hardhat-node-l1，再跑 local-l1-setup.mjs');

  const [admin, ...players] = await publicClient.request({ method: 'eth_accounts' });
  const battle = { address: await read('battleContract'), abi: battleAbi };
  const rules = { address: await read('rules', [], battle), abi: rulesAbi };

  // 属性、技能：编号按创建顺序从 1 开始
  await send(admin, { ...cards, functionName: 'addElement', args: ['火'] });
  await send(admin, { ...cards, functionName: 'addElement', args: ['水'] });
  await send(admin, { ...cards, functionName: 'addSkill', args: ['点火', '让对手着火，每回合掉血'] });
  await send(admin, { ...cards, functionName: 'addSkill', args: ['回魔', '全防御时多回 Mana，还能回一点 HP'] });

  // 卡种：火人（1 号）、水灵（2 号）
  const cardInput = (name, elementId, nativePoints, extraPlayCost, skills) => ({
    name, elementId, nativePoints, extraPlayCost, manaFormulaId: 0, manaFormulaParams: [], skills, maxSupply: 1000n, metadataCID: FIRE_MAN_CID,
  });

  await send(admin, {
    ...cards,
    functionName: 'createCardType',
    args: [cardInput('火人', 1, 10, 0, [{ skillId: 1, uses: 3, perRoundLimit: 0, manaCost: 2, manaRestore: 0 }])],
  });

  await send(admin, {
    ...cards,
    functionName: 'createCardType',
    args: [cardInput('水灵', 2, 8, 1, [{ skillId: 2, uses: 2, perRoundLimit: 1, manaCost: 1, manaRestore: 2 }])],
  });

  // 技能效果（EffectKind：1 治疗、2 持续掉血）
  await send(admin, { ...rules, functionName: 'setSkillEffects', args: [1, [{ kind: 2, value: 2, duration: 2 }]] });
  await send(admin, { ...rules, functionName: 'setSkillEffects', args: [2, [{ kind: 1, value: 2, duration: 0 }]] });

  // 给 3 个测试玩家铸造
  for (const player of players.slice(0, 3)) {
    await send(admin, { ...cards, functionName: 'mint', args: [player, 1n, 6n] });
    await send(admin, { ...cards, functionName: 'mint', args: [player, 2n, 4n] });
    console.log(`${player}：火人 6 张、水灵 4 张`);
  }

  console.log('卡种：', (await read('getAllCardTypes')).map((card) => card.name).join('、'));
  console.log('规则配置版本：', await read('configVersion', [], rules));
};

await main();
