// 本机模拟链的五行测试卡（五行玩法第 3 步：测游戏前端用）。
// 先跑 local-l1-setup.mjs、local-l1-testdata.mjs、local-l1-rules-v2.mjs，再跑这个：
//   - 管理员建技能「强攻」（加攻击 3，持续 2 回合）、「坚守」（加防御 4，1 回合）、「聚气」（回 Mana 2）
//   - 卡种「木灵」（木，原生值 12，聚气 3 次、不耗 Mana）、「金卫」（金，原生值 12，坚守 3 次、每次 1 Mana）、
//     「土偶」（土，原生值 12，强攻 3 次、每次 1 Mana）；卡面用真链上「火人」的元数据（和 local-l1-testdata.mjs 一样）
//   - 在现在的规则合约（要是 v2）里配好这三个技能的效果
//   - 给 1 ~ 3 号测试账户各铸造 4 张木灵、2 张金卫、2 张土偶
// 用法：在 web3/ 下运行 node scripts/local-l1-wuxing-cards.mjs
// 只连本机模拟链，用 Hardhat 自带的测试账户（节点替它们签名），不碰真链、不用 .env 私钥。
import { existsSync, readFileSync } from 'node:fs';

import { createPublicClient, createWalletClient, defineChain, http } from 'viem';

const RPC = process.env.LOCAL_L1_RPC_URL ?? 'http://127.0.0.1:8546';
const CHAIN_ID = Number(process.env.LOCAL_L1_CHAIN_ID || 20261017);
const CARDS = '0x5FbDB2315678afecb367f032d93F642f64180aa3'; // local-l1-setup.mjs 部署的卡牌合约 v2（地址固定）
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
const rulesAbi = abiOf('BattleRulesV2');

const publicClient = createPublicClient({ chain, transport: http(RPC), pollingInterval: 100 });

/** 用节点上的测试账户 account 调一个写函数并等确认；失败就抛异常 */
const send = async (account, request) => {
  const wallet = createWalletClient({ account, chain, transport: http(RPC) });
  const hash = await wallet.writeContract(request);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error(`交易失败：${hash}`);
  return receipt;
};

/** 读合约的一个只读函数（默认是卡牌合约） */
const read = (functionName, args = [], contract = cards) => (
  publicClient.readContract({ ...contract, functionName, args })
);

/** 主流程：检查规则合约是 v2、五行属性都在 → 建技能、卡种 → 配技能效果 → 铸造 → 打印结果 */
const main = async () => {
  if (await publicClient.getChainId() !== CHAIN_ID) throw new Error(`不是 chainId ${CHAIN_ID} 的本机模拟链`);
  const [admin, ...players] = await publicClient.request({ method: 'eth_accounts' });
  const battle = { address: await read('battleContract'), abi: battleAbi };
  const rules = { address: await read('rules', [], battle), abi: rulesAbi };
  const version = await read('RULES_VERSION', [], rules).catch(() => 1);
  if (Number(version) < 2) throw new Error('规则合约还不是 v2，先运行 node scripts/local-l1-rules-v2.mjs');

  const elements = await read('getAllElements');

  const elementId = (name) => {
    const index = elements.indexOf(name);
    if (index < 0) throw new Error(`没有属性「${name}」，先运行 node scripts/local-l1-rules-v2.mjs`);
    return index + 1;
  };

  // 技能：编号接在已有的后面
  const firstSkill = Number(await read('skillCount')) + 1;
  await send(admin, { ...cards, functionName: 'addSkill', args: ['强攻', '这回合起两回合，攻击更高'] });
  await send(admin, { ...cards, functionName: 'addSkill', args: ['坚守', '这回合防御更高'] });
  await send(admin, { ...cards, functionName: 'addSkill', args: ['聚气', '当场回一点 Mana'] });
  const [rage, guard, focus] = [firstSkill, firstSkill + 1, firstSkill + 2];

  // 卡种：编号接在已有的后面
  const firstCard = Number(await read('cardTypeCount')) + 1;

  const cardInput = (name, element, skill, manaCost) => ({
    name,
    elementId: elementId(element),
    nativePoints: 12,
    extraPlayCost: 0,
    manaFormulaId: 0,
    manaFormulaParams: [],
    skills: [{ skillId: skill, uses: 3, perRoundLimit: 0, manaCost, manaRestore: 0 }],
    maxSupply: 1000n,
    metadataCID: FIRE_MAN_CID,
  });

  await send(admin, { ...cards, functionName: 'createCardType', args: [cardInput('木灵', '木', focus, 0)] });
  await send(admin, { ...cards, functionName: 'createCardType', args: [cardInput('金卫', '金', guard, 1)] });
  await send(admin, { ...cards, functionName: 'createCardType', args: [cardInput('土偶', '土', rage, 1)] });

  // 技能效果（EffectKind：8 加攻击、9 加防御、10 回 Mana）
  await send(admin, { ...rules, functionName: 'setSkillEffects', args: [rage, [{ kind: 8, value: 3, duration: 2 }]] });
  await send(admin, { ...rules, functionName: 'setSkillEffects', args: [guard, [{ kind: 9, value: 4, duration: 1 }]] });

  await send(admin, {
    ...rules,
    functionName: 'setSkillEffects',
    args: [focus, [{ kind: 10, value: 2, duration: 0 }]],
  });

  // 给 3 个测试玩家铸造
  for (const player of players.slice(0, 3)) {
    await send(admin, { ...cards, functionName: 'mint', args: [player, BigInt(firstCard), 4n] });
    await send(admin, { ...cards, functionName: 'mint', args: [player, BigInt(firstCard + 1), 2n] });
    await send(admin, { ...cards, functionName: 'mint', args: [player, BigInt(firstCard + 2), 2n] });
    console.log(`${player}：木灵 4 张、金卫 2 张、土偶 2 张`);
  }

  console.log('卡种：', (await read('getAllCardTypes')).map((card, i) => `#${i + 1} ${card.name}`).join('、'));
  console.log('规则配置版本：', await read('configVersion', [], rules));
};

await main();
