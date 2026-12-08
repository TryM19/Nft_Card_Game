// 五行玩法第 4 步（11-02）：真链上把规则合约 v2 配好，最后切换过去。规则合约 v2 先用 Ignition 部署好
// （ignition/modules/BattleRulesV2.ts，部署 id cardsL1-rules-v2），地址从部署记录读。
//   node scripts/l1-rules-v2.mjs            → 第 2 ~ 8 笔：搬旧规则合约的技能效果（和出牌加成、技能组合，有才搬）、
//                                              卡牌合约加金木水土（名字已有的跳过）、填克制表（各 +20% / −15%）、相生表（每点 10%）
//   node scripts/l1-rules-v2.mjs --switch   → 第 9 笔：对战合约 setRules(规则合约 v2)（要先重建 Docker 的游戏和后台）
// 可以重跑：已经一样的配置不再发。用 web3/.env 的 PRIVATE_KEY 在本机签名（不打印），必须是卡牌合约的 owner。
import { existsSync, readFileSync } from 'node:fs';

import { createPublicClient, createWalletClient, defineChain, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const envFile = new URL('../.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

// 和 hardhat.config.ts 的 cardsL1 一样：默认连本机 Docker 节点，节点换地方时设 L1_RPC_URL
const RPC = process.env.L1_RPC_URL
  ?? 'http://127.0.0.1:9650/ext/bc/4AvstMu2f8w7WM3LuUdjH5H1KiCQThVtaTJXEF1Mjn51zRan2/rpc';

const CHAIN_ID = 20261017;
const CARDS = process.env.CARDS_ADDRESS ?? '0x510d224f9D2496d82a82b98a7973A8F028f581A5';
const DEPLOYMENT_ID = process.env.DEPLOYMENT_ID ?? 'cardsL1-rules-v2';
const ELEMENTS = ['金', '木', '水', '土']; // 火已经有了（#1）
const COUNTERS = [['木', '土'], ['土', '水'], ['水', '火'], ['火', '金'], ['金', '木']]; // 五行相克：前一个克后一个
const GENERATIONS = [['木', '火'], ['火', '土'], ['土', '金'], ['金', '水'], ['水', '木']]; // 五行相生：前一个生后一个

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

/** 从 Ignition 的部署记录读规则合约 v2 的地址 */
const deployedRulesV2 = () => {
  const file = new URL(`../ignition/deployments/${DEPLOYMENT_ID}/deployed_addresses.json`, import.meta.url);
  if (!existsSync(file)) throw new Error(`没有部署记录 ${DEPLOYMENT_ID}，先用 Ignition 部署 BattleRulesV2`);
  return JSON.parse(readFileSync(file, 'utf8'))['BattleRulesV2Module#BattleRulesV2'];
};

/** 两组效果是不是一样（都是 [{ kind, value, duration }]） */
const sameEffects = (a, b) => JSON.stringify(a.map((e) => [Number(e.kind), Number(e.value), Number(e.duration)]))
  === JSON.stringify(b.map((e) => [Number(e.kind), Number(e.value), Number(e.duration)]));

/** 主流程：检查身份 → 搬配置、加属性、填表（第 2 ~ 8 笔），或者只切换规则合约（--switch，第 9 笔）→ 打印结果 */
const main = async () => {
  const key = process.env.PRIVATE_KEY;
  if (!key) throw new Error('web3/.env 里没有 PRIVATE_KEY');
  const account = privateKeyToAccount(key.startsWith('0x') ? key : `0x${key}`);
  const publicClient = createPublicClient({ chain, transport: http(RPC), pollingInterval: 200 });
  const wallet = createWalletClient({ account, chain, transport: http(RPC) });
  if (await publicClient.getChainId() !== CHAIN_ID) throw new Error(`连的不是 chainId ${CHAIN_ID}`);

  const cards = { address: CARDS, abi: abiOf('AvaxGodsCardsV2') };
  // 读合约的一个只读函数
  const read = (contract, functionName, args = []) => publicClient.readContract({ ...contract, functionName, args });

  // 发一笔交易并等确认，失败就停
  const send = async (contract, functionName, args, note) => {
    const hash = await wallet.writeContract({ ...contract, functionName, args });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== 'success') throw new Error(`${note} 失败：${hash}`);
    console.log(`✓ ${note}（块 ${receipt.blockNumber}，${hash}）`);
  };

  if ((await read(cards, 'owner')).toLowerCase() !== account.address.toLowerCase()) {
    throw new Error('PRIVATE_KEY 不是卡牌合约的管理员');
  }

  const battle = { address: await read(cards, 'battleContract'), abi: abiOf('CardBattle') };
  const rulesV2 = { address: deployedRulesV2(), abi: abiOf('BattleRulesV2') };
  if (Number(await read(rulesV2, 'RULES_VERSION')) !== 2) throw new Error('部署记录里的合约不是规则合约 v2');

  if ((await read(rulesV2, 'battle')).toLowerCase() !== battle.address.toLowerCase()) {
    throw new Error('规则合约 v2 记的对战合约和卡牌合约登记的不一样');
  }

  if (process.argv.includes('--switch')) {
    if ((await read(battle, 'rules')).toLowerCase() === rulesV2.address.toLowerCase()) {
      console.log('对战合约已经在用规则合约 v2，不用切');
    } else {
      await send(battle, 'setRules', [rulesV2.address], '第 9 笔：对战合约 setRules(规则合约 v2)');
    }

    console.log('battle.rules =', await read(battle, 'rules'));
    return;
  }

  // 第 2 笔：搬旧规则合约的技能效果（出牌加成、技能组合有才搬）
  const oldRules = { address: await read(battle, 'rules'), abi: abiOf('BattleRulesV2') };
  const skillCount = Number(await read(cards, 'skillCount'));

  for (let id = 1; id <= skillCount; id += 1) {
    const effects = await read(oldRules, 'getSkillEffects', [id]);
    if (!effects.length || sameEffects(effects, await read(rulesV2, 'getSkillEffects', [id]))) continue;
    await send(rulesV2, 'setSkillEffects', [id, effects], `搬技能 #${id} 的效果`);
  }

  const cardTypeCount = Number(await read(cards, 'cardTypeCount'));

  for (let id = 1; id <= cardTypeCount; id += 1) {
    const bonus = await read(oldRules, 'getCardBonus', [BigInt(id)]);

    if (bonus.hp || bonus.mana || bonus.attack || bonus.defense) {
      await send(rulesV2, 'setCardBonus', [BigInt(id), bonus], `搬卡种 #${id} 的出牌加成`);
    }
  }

  if ((await read(oldRules, 'getComboPairs')).length) console.log('⚠️ 旧规则合约里有技能组合，这个脚本没搬，要手动处理');

  // 第 3 ~ 6 笔：加金木水土
  for (const name of ELEMENTS) {
    if ((await read(cards, 'getAllElements')).includes(name)) continue;
    await send(cards, 'addElement', [name], `加属性「${name}」`);
  }

  const names = await read(cards, 'getAllElements');
  const elementId = Object.fromEntries(names.map((name, i) => [name, i + 1]));

  // 第 7、8 笔：填克制表、相生表（已经一样就不发）
  const version = await read(rulesV2, 'configVersion');
  const [n, attackBonus, defenseCut, generation] = await read(rulesV2, 'getElementTablesAt', [version]);
  const index = (a, b) => (a - 1) * Number(n) + (b - 1);

  const counters = COUNTERS.map(([a, b]) => ({
    attacker: elementId[a],
    defender: elementId[b],
    attackBonus: 20,
    defenseCut: 15,
  }));

  const generations = GENERATIONS.map(([a, b]) => ({ supporter: elementId[a], target: elementId[b], perPoint: 10 }));

  const countersDone = counters.every(
    (c) => attackBonus[index(c.attacker, c.defender)] === 20 && defenseCut[index(c.attacker, c.defender)] === 15,
  );

  const generationsDone = generations.every((g) => generation[index(g.supporter, g.target)] === 10);
  if (!countersDone) await send(rulesV2, 'setCounters', [counters], '填克制表（五行相克，各 +20% / −15%）');
  if (!generationsDone) await send(rulesV2, 'setGenerations', [generations], '填相生表（五行相生，每点 10%）');

  console.log('属性：', names.map((name, i) => `#${i + 1} ${name}`).join('、'));
  console.log('规则合约 v2：', rulesV2.address, '配置版本', await read(rulesV2, 'configVersion'));
  console.log('对战合约现在用的规则合约：', await read(battle, 'rules'), '（第 9 笔要加 --switch）');
};

await main();
