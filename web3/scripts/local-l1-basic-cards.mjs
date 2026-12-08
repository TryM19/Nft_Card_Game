// 本机模拟链的基础卡牌（基础卡牌第 4 步，11-04；也是第 8 步上真链的演练）。
// 先依次跑 local-l1-setup.mjs → local-l1-testdata.mjs → local-l1-rules-v2.mjs → local-l1-wuxing-cards.mjs → local-l1-pool.mjs，再跑这个：
//   1. 部署规则合约 v3 BattleRulesV3（卡牌合约、对战合约用现有的）
//   2. 把现在的规则合约（v2）里配过的表全部搬到 v3：技能效果、出牌加成、技能组合、规则设置、克制表、相生表、属性组合（空的不搬）
//   3. web3/card-art/png 下的五张卡面传到 IPFS 节点并 pin 住（参数和资源服务上传卡面一样，同样的图片总是同一个 CID）
//   4. 卡牌合约里建五个技能（技能名和卡名一样）；按资源服务同一个函数生成元数据（pin 住）；建五个卡种
//   5. v3 里配这五个技能的效果
//   6. 给 1 ~ 3 号测试账户每种各铸造 4 张；本机卡池（local-l1-pool.mjs 部署的）里每种投放 20 张
//   7. 对战合约 setRules 切到 v3（之后新开的对局用 v3，已经开的照旧用原来的规则合约）
// 卡的数值见 docs/基础卡牌-进度.md 第 1.1 节、第 2 节（没注明一回合能用几次的技能，默认每回合最多 1 次）。
// 用法：先 npx hardhat build、开着 Docker 的 IPFS（IPFS_API_URL 可改），再在 web3/ 下运行
//   node --disable-warning=ExperimentalWarning scripts/local-l1-basic-cards.mjs
//   （资源服务的代码会顺带加载 node:sqlite，不加 --disable-warning 会打印一行「实验功能」的提示）
// 只连本机模拟链，用 Hardhat 自带的测试账户（节点替它们签名），不碰真链、不用 .env 私钥。
import { existsSync, readFileSync } from 'node:fs';

import { createPublicClient, createWalletClient, defineChain, http } from 'viem';

import { createIpfsClient } from '../../asset-server/src/ipfs.js';
import { buildCardMetadata } from '../../asset-server/src/routes/ipfs.js';

const RPC = process.env.LOCAL_L1_RPC_URL ?? 'http://127.0.0.1:8546';
const CHAIN_ID = Number(process.env.LOCAL_L1_CHAIN_ID || 20261017);
const IPFS_API_URL = process.env.IPFS_API_URL ?? 'http://127.0.0.1:5001';
const CARDS = '0x5FbDB2315678afecb367f032d93F642f64180aa3'; // local-l1-setup.mjs 部署的卡牌合约 v2（地址固定）
const POOL = '0x700b6a60ce7eaaea56f065753d8dcb9653dbad35'; // local-l1-pool.mjs 部署的卡池（地址固定）
const PLAYER_COPIES = 4n; // 每个测试玩家每种卡几张
const POOL_COPIES = 20n; // 卡池里每种卡投放几张

// 规则合约 v3 的效果种类编号（BattleRulesV3.sol 的 EffectKind）
const BURN = 2; // 持续掉血
const STUN = 6; // 不能行动
const DIRECT_DAMAGE = 11; // 直接扣血
const DELAYED_HEAL = 12; // 几回合后治疗（duration 填几回合后）
const DELAYED_GAIN_MANA = 13; // 几回合后回 Mana（同上）

// 五张基础卡：技能名和卡名一样；技能说明是用户的原话去掉数字（数字在规则合约里，页面会把这局的数值接在说明后面）。
// skill 里是写进卡种、建了就改不了的数：一局几次、每回合最多几次、每次几 Mana；effects 是规则合约里的效果（后台能改）
const BASIC_CARDS = [
  {
    name: '熔炼金水',
    element: '金',
    image: 'smelted-gold.png',
    nativePoints: 5,
    skill: { description: '向敌方施加高温金水，造成灼伤，无视防御扣除敌方 HP', uses: 3, perRoundLimit: 1, manaCost: 2 },
    effects: [{ kind: DIRECT_DAMAGE, value: 3, duration: 0 }],
  },
  {
    name: '枝叶剑',
    element: '木',
    image: 'branch-sword.png',
    nativePoints: 5,
    skill: { description: '将枝叶化为锐利的剑，刺向敌方，无法躲避，扣除敌方 HP', uses: 5, perRoundLimit: 1, manaCost: 1 },
    effects: [{ kind: DIRECT_DAMAGE, value: 2, duration: 0 }],
  },
  {
    name: '水牢',
    element: '水',
    image: 'water-prison.png',
    nativePoints: 3,
    skill: { description: '限制敌方无法行动', uses: 2, perRoundLimit: 1, manaCost: 5 },
    effects: [{ kind: STUN, value: 0, duration: 1 }],
  },
  {
    name: '星火',
    element: '火',
    image: 'star-fire.png',
    nativePoints: 5,
    skill: { description: '点燃对方，造成持续伤害', uses: 3, perRoundLimit: 1, manaCost: 3 },
    effects: [{ kind: BURN, value: 3, duration: 2 }],
  },
  {
    name: '黄土',
    element: '土',
    image: 'yellow-earth.png',
    nativePoints: 1,
    skill: { description: '使用后要等几回合才生效，恢复自己的 HP 和 Mana', uses: 1, perRoundLimit: 1, manaCost: 0 },
    effects: [
      { kind: DELAYED_HEAL, value: 5, duration: 2 },
      { kind: DELAYED_GAIN_MANA, value: 5, duration: 2 },
    ],
  },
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

const rulesV3Artifact = artifact('BattleRulesV3');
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

/**
 * 第 2 步：把旧规则合约（v2）现在的配置搬到 v3（v3 的这些查询和设置跟 v2 一样，用 v3 的 ABI 读就行）。
 * 搬：技能效果、出牌加成、技能组合（v1 就有的表），规则设置、克制表、相生表、属性组合（v2 加的表）。空的不搬
 */
const copyConfig = async (admin, oldRules, rulesV3) => {
  const version = await read('configVersion', [], oldRules);

  // 技能效果
  const skillCount = Number(await read('skillCount'));

  for (let id = 1; id <= skillCount; id += 1) {
    const effects = await read('getSkillEffects', [id], oldRules);
    if (effects.length) await send(admin, { ...rulesV3, functionName: 'setSkillEffects', args: [id, effects] });
  }

  // 出牌加成
  const cardTypeCount = Number(await read('cardTypeCount'));

  for (let id = 1; id <= cardTypeCount; id += 1) {
    const bonus = await read('getCardBonus', [BigInt(id)], oldRules);

    if (bonus.hp || bonus.mana || bonus.attack || bonus.defense) {
      await send(admin, { ...rulesV3, functionName: 'setCardBonus', args: [BigInt(id), bonus] });
    }
  }

  // 技能组合
  for (const pair of await read('getComboPairs', [], oldRules)) {
    const effects = await read('getComboEffects', [pair.skillA, pair.skillB], oldRules);

    if (effects.length) {
      await send(admin, { ...rulesV3, functionName: 'setComboEffects', args: [pair.skillA, pair.skillB, effects] });
    }
  }

  // 规则设置：和默认值（100 / 10 / 13）一样就不用设
  const settings = await read('getSettingsAt', [version], oldRules);

  if (settings.startHp !== 100 || settings.supportMax !== 10 || settings.supportTotalMax !== 13) {
    await send(admin, { ...rulesV3, functionName: 'setSettings', args: [settings] });
  }

  // 克制表、相生表：按 n × n 读出来，非 0 的格子一次设好
  const [n, attackBonus, defenseCut, generation] = await read('getElementTablesAt', [version], oldRules);
  const counters = [];
  const generations = [];

  for (let a = 1; a <= Number(n); a += 1) {
    for (let b = 1; b <= Number(n); b += 1) {
      const index = (a - 1) * Number(n) + (b - 1);

      if (attackBonus[index] || defenseCut[index]) {
        counters.push({ attacker: a, defender: b, attackBonus: attackBonus[index], defenseCut: defenseCut[index] });
      }

      if (generation[index]) generations.push({ supporter: a, target: b, perPoint: generation[index] });
    }
  }

  if (counters.length) await send(admin, { ...rulesV3, functionName: 'setCounters', args: [counters] });
  if (generations.length) await send(admin, { ...rulesV3, functionName: 'setGenerations', args: [generations] });

  // 属性组合：只填了 a < b 的格子
  const [comboN, comboEffects] = await read('getElementCombosAt', [version], oldRules);

  for (let a = 1; a <= Number(comboN); a += 1) {
    for (let b = a + 1; b <= Number(comboN); b += 1) {
      const effects = comboEffects[(a - 1) * Number(comboN) + (b - 1)];

      if (effects.length) {
        await send(admin, { ...rulesV3, functionName: 'setElementComboEffects', args: [a, b, effects] });
      }
    }
  }

  return { counters: counters.length, generations: generations.length };
};

/** 第 3、4 步的一张卡：传卡面、建技能、生成元数据、建卡种，返回 { cardId, skillId, imageCid, metadataCid } */
const createBasicCard = async (admin, ipfs, elementIds, card) => {
  // 卡面图片传到 IPFS 并 pin 住
  const imagePath = new URL(`../card-art/png/${card.image}`, import.meta.url);
  if (!existsSync(imagePath)) throw new Error(`没找到卡面 ${card.image}，先在 web3/ 下运行 node card-art/render.mjs`);
  const imageCid = await ipfs.add(readFileSync(imagePath), card.image);

  // 技能：名字和卡名一样
  await send(admin, { ...cards, functionName: 'addSkill', args: [card.name, card.skill.description] });
  const skillId = Number(await read('skillCount'));

  // 元数据：和后台建卡种时资源服务生成的一样（同样的内容总是同一个 CID）
  const elementId = elementIds[card.element];
  if (!elementId) throw new Error(`没有属性「${card.element}」，先运行 node scripts/local-l1-rules-v2.mjs`);

  const skill = {
    uses: card.skill.uses,
    perRoundLimit: card.skill.perRoundLimit,
    manaCost: card.skill.manaCost,
    manaRestore: 0,
  };

  const metadata = buildCardMetadata(
    {
      name: card.name,
      imageCid,
      element: { id: elementId, name: card.element },
      nativePoints: card.nativePoints,
      maxSupply: 10_000,
      extraPlayCost: 0,
      manaFormula: { id: 0, params: [] },
      skills: [{ id: skillId, name: card.name, description: card.skill.description, ...skill }],
    },
    (cid) => cid === imageCid,
  );

  const metadataCid = await ipfs.add(Buffer.from(JSON.stringify(metadata, null, 2), 'utf8'), 'metadata.json');

  // 卡种
  await send(admin, {
    ...cards,
    functionName: 'createCardType',
    args: [{
      name: card.name,
      elementId,
      nativePoints: card.nativePoints,
      extraPlayCost: 0,
      manaFormulaId: 0,
      manaFormulaParams: [],
      skills: [{ skillId, ...skill }],
      maxSupply: 10_000n,
      metadataCID: metadataCid,
    }],
  });

  const cardId = Number(await read('cardTypeCount'));
  return { cardId, skillId, imageCid, metadataCid };
};

/** 主流程：检查环境 → 部署 v3 → 搬配置 → 五张卡（卡面、技能、元数据、卡种、效果）→ 铸造、投放 → 切换 → 打印结果 */
const main = async () => {
  if (await publicClient.getChainId() !== CHAIN_ID) throw new Error(`不是 chainId ${CHAIN_ID} 的本机模拟链`);

  if ((await publicClient.getCode({ address: CARDS })) === undefined) {
    throw new Error('卡牌合约还没部署，先运行 node scripts/local-l1-setup.mjs');
  }

  if (await read('cardIdByName', [BASIC_CARDS[0].name]) !== 0n) {
    throw new Error('已经建过基础卡了。要重来就重启 hardhat-node-l1，再按顺序跑一遍');
  }

  const [admin, ...players] = await publicClient.request({ method: 'eth_accounts' });
  const battle = { address: await read('battleContract'), abi: battleAbi };
  const oldRules = { address: await read('rules', [], battle), abi: rulesV3Artifact.abi };
  const oldVersion = await read('RULES_VERSION', [], oldRules).catch(() => 1);
  if (Number(oldVersion) < 2) throw new Error('现在的规则合约还不是 v2，先运行 node scripts/local-l1-rules-v2.mjs');
  const ipfs = createIpfsClient(IPFS_API_URL);
  console.log(`IPFS 节点 ${IPFS_API_URL}：Kubo ${await ipfs.version()}`);

  // 1. 部署 v3
  const { contractAddress } = await send(admin, {
    abi: rulesV3Artifact.abi,
    bytecode: rulesV3Artifact.bytecode,
    args: [CARDS, battle.address],
  });

  const rulesV3 = { address: contractAddress, abi: rulesV3Artifact.abi };
  console.log(`规则合约 v3：${contractAddress}（原来的规则合约 ${oldRules.address}，v${oldVersion}）`);

  // 2. 搬配置
  const copied = await copyConfig(admin, oldRules, rulesV3);
  console.log(`搬过去的克制 ${copied.counters} 格、相生 ${copied.generations} 格`);

  // 3. ~ 5. 五张卡和它们的效果
  const elementNames = await read('getAllElements');
  const elementIds = Object.fromEntries(elementNames.map((name, i) => [name, i + 1]));
  const created = [];

  for (const card of BASIC_CARDS) {
    const result = await createBasicCard(admin, ipfs, elementIds, card);
    await send(admin, { ...rulesV3, functionName: 'setSkillEffects', args: [result.skillId, card.effects] });
    created.push({ ...card, ...result });
    console.log(`#${result.cardId} ${card.name}（${card.element}）：技能 #${result.skillId}，卡面 ${result.imageCid}，元数据 ${result.metadataCid}`);
  }

  // 6. 铸造给测试玩家、投放进卡池
  for (const { cardId } of created) {
    for (const player of players.slice(0, 3)) {
      await send(admin, { ...cards, functionName: 'mint', args: [player, BigInt(cardId), PLAYER_COPIES] });
    }

    if ((await publicClient.getCode({ address: POOL })) !== undefined) {
      await send(admin, { ...cards, functionName: 'mint', args: [POOL, BigInt(cardId), POOL_COPIES] });
    }
  }

  console.log(`1 ~ 3 号测试账户每种 ${PLAYER_COPIES} 张；卡池 ${POOL} 每种 ${POOL_COPIES} 张（卡池没部署就跳过）`);

  // 7. 切换
  await send(admin, { ...battle, functionName: 'setRules', args: [contractAddress] });
  console.log('v3 配置版本：', await read('configVersion', [], rulesV3));
  console.log('battle.rules =', await read('rules', [], battle));
};

await main();
