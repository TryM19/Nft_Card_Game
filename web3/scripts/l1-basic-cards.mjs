// 基础卡牌第 8 步（11-05）：真链上建五张基础卡（金熔炼金水、木枝叶剑、水水牢、火星火、土黄土），换成规则合约 v3。
// 规则合约 v3 先用 Ignition 部署好（ignition/modules/BattleRulesV3.ts，部署 id cardsL1-rules-v3），地址从部署记录读。然后这个脚本按需要发：
//   1. 把现在的规则合约（v2）配过的表搬到 v3：技能效果、出牌加成、技能组合、规则设置、克制表、相生表、属性组合（v3 里已经一样的不发）
//   2. 五张卡，每张：卡面传到 IPFS 并 pin 住 → 卡牌合约 addSkill（技能名和卡名一样）→ 按真链的属性、技能编号生成元数据并 pin 住
//      → createCardType → v3 setSkillEffects（已经有的技能、卡种跳过，效果已经一样的不发）
//   3. --pool 张数：卡池里每种基础卡补到这么多张；--give 地址:张数：给这个地址每种基础卡补到这么多张（可以写多个，对方要是注册玩家）
//   4. --switch：对战合约 setRules(v3)，之后新开的对局用 v3（要先重建 Docker 的后台和资源服务；只做这一笔）
// 卡的数值见 docs/基础卡牌-进度.md 第 1.1 节，和本机脚本 local-l1-basic-cards.mjs 的 BASIC_CARDS 一样（改一边要改另一边）。
// 用法（在 web3/ 下；资源服务的代码会顺带加载 node:sqlite，所以加 --disable-warning=ExperimentalWarning）：
//   node --disable-warning=ExperimentalWarning scripts/l1-basic-cards.mjs --pool 200          → 只列出要发的交易，不发交易、不传 IPFS
//   node --disable-warning=ExperimentalWarning scripts/l1-basic-cards.mjs --pool 200 --send   → 真发第 1 ~ 3 项
//   node --disable-warning=ExperimentalWarning scripts/l1-basic-cards.mjs --switch --send     → 第 4 项
// 可以重跑：已经做到的不再发。用 web3/.env 的 PRIVATE_KEY 在本机签名（不打印），必须是卡牌合约的 owner；
// 环境变量里已经有 PRIVATE_KEY 时用环境变量的。IPFS 节点默认是 Docker 里的 127.0.0.1:5001（IPFS_API_URL 可改）。
// 本机演练：L1_RPC_URL=http://127.0.0.1:8546 PRIVATE_KEY=<本机测试账户的私钥> CARDS_ADDRESS=<本机卡牌合约> POOL_ADDRESS=<本机卡池>
//   DEPLOYMENT_ID=<演练用的部署 id> node … scripts/l1-basic-cards.mjs …
import { existsSync, readFileSync } from 'node:fs';

import { createPublicClient, createWalletClient, defineChain, getAddress, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

import { createIpfsClient } from '../../asset-server/src/ipfs.js';
import { buildCardMetadata } from '../../asset-server/src/routes/ipfs.js';

const envFile = new URL('../.env', import.meta.url);
if (existsSync(envFile) && !process.env.PRIVATE_KEY) process.loadEnvFile(envFile);

// 和 hardhat.config.ts 的 cardsL1 一样：默认连本机 Docker 节点，节点换地方时设 L1_RPC_URL
const RPC = process.env.L1_RPC_URL
  ?? 'http://127.0.0.1:9650/ext/bc/4AvstMu2f8w7WM3LuUdjH5H1KiCQThVtaTJXEF1Mjn51zRan2/rpc';

const CHAIN_ID = 20261017;
const CARDS = process.env.CARDS_ADDRESS ?? '0x510d224f9D2496d82a82b98a7973A8F028f581A5';
const POOL = process.env.POOL_ADDRESS ?? '0xEA4ee06d66a7105b4C2e46DfBC1b43f69587bf59'; // 卡池合约（三项调整第 7 步部署）
const DEPLOYMENT_ID = process.env.DEPLOYMENT_ID ?? 'cardsL1-rules-v3';
const IPFS_API_URL = process.env.IPFS_API_URL ?? 'http://127.0.0.1:5001';
const MAX_SUPPLY = 10_000; // 每种基础卡的发行上限（和火人一样，进度文件第 2 节第 2 条）

// 规则合约 v3 的效果种类编号（BattleRulesV3.sol 的 EffectKind）
const BURN = 2; // 持续掉血
const STUN = 6; // 不能行动
const DIRECT_DAMAGE = 11; // 直接扣血
const DELAYED_HEAL = 12; // 几回合后治疗（duration 填几回合后）
const DELAYED_GAIN_MANA = 13; // 几回合后回 Mana（同上）

// 五张基础卡（和 local-l1-basic-cards.mjs 一样）：技能名和卡名一样；技能说明是用户的原话去掉数字。
// skill 里是写进卡种、建了就改不了的数：一局几次、每回合最多几次（没注明的默认 1）、每次几 Mana；effects 是规则合约里的效果（后台能改）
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
  name: '02CardPlayTestChain',
  nativeCurrency: { name: '02', symbol: '02', decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
});

/** 读编译好的合约 ABI */
const abiOf = (name) => (
  JSON.parse(readFileSync(new URL(`../artifacts/contracts/${name}.sol/${name}.json`, import.meta.url), 'utf8')).abi
);

/** 从 Ignition 的部署记录读规则合约 v3 的地址；还没部署返回 null */
const deployedRulesV3 = () => {
  const file = new URL(`../ignition/deployments/${DEPLOYMENT_ID}/deployed_addresses.json`, import.meta.url);
  if (!existsSync(file)) return null;
  return JSON.parse(readFileSync(file, 'utf8'))['BattleRulesV3Module#BattleRulesV3'] ?? null;
};

/** 读命令行参数：--send、--switch、--pool 张数、--give 地址:张数（可以写多个） */
const parseArgs = (argv) => {
  const options = { send: argv.includes('--send'), switch: argv.includes('--switch'), pool: null, give: [] };

  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--pool') options.pool = BigInt(argv[i + 1]);

    if (argv[i] === '--give') {
      const [address, count] = (argv[i + 1] ?? '').split(':');
      options.give.push({ address: getAddress(address), count: BigInt(count) });
    }
  }

  return options;
};

/** 两组效果是不是一样（都是 [{ kind, value, duration }]） */
const sameEffects = (a, b) => JSON.stringify(a.map((e) => [Number(e.kind), Number(e.value), Number(e.duration)]))
  === JSON.stringify(b.map((e) => [Number(e.kind), Number(e.value), Number(e.duration)]));

/** 主流程：检查身份和合约 → 第 4 项（--switch）或者第 1 ~ 3 项 → 打印结果 */
const main = async () => {
  const options = parseArgs(process.argv.slice(2));
  const key = process.env.PRIVATE_KEY;
  if (!key) throw new Error('web3/.env 里没有 PRIVATE_KEY');
  const account = privateKeyToAccount(key.startsWith('0x') ? key : `0x${key}`);
  const publicClient = createPublicClient({ chain, transport: http(RPC), pollingInterval: 200 });
  const wallet = createWalletClient({ account, chain, transport: http(RPC) });
  if (await publicClient.getChainId() !== CHAIN_ID) throw new Error(`连的不是 chainId ${CHAIN_ID}`);

  const cards = { address: CARDS, abi: abiOf('AvaxGodsCardsV2') };
  const pool = { address: POOL, abi: abiOf('CardPool') };

  /** 读合约的一个只读函数 */
  const read = (contract, functionName, args = []) => publicClient.readContract({ ...contract, functionName, args });

  const sent = [];

  /**
   * 一笔交易：--send 时发出去并等确认（失败就停），记下块号和 gas；不加 --send 只记下要发什么。
   * 返回回执（只模拟时是 null）
   */
  const act = async (contract, functionName, args, note) => {
    if (!options.send) {
      sent.push({ note });
      console.log(`（只模拟）${note}`);
      return null;
    }

    const hash = await wallet.writeContract({ ...contract, functionName, args });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== 'success') throw new Error(`${note} 失败：${hash}`);
    sent.push({ note, block: receipt.blockNumber, gas: receipt.gasUsed });
    console.log(`✓ ${note}（块 ${receipt.blockNumber}，gas ${receipt.gasUsed}，${hash}）`);
    return receipt;
  };

  // 检查：签名的是管理员；对战合约、现在的规则合约是 v2；部署记录里的 v3 记的卡牌合约、对战合约和现在的一样
  if ((await read(cards, 'owner')).toLowerCase() !== account.address.toLowerCase()) {
    throw new Error('PRIVATE_KEY 不是卡牌合约的管理员');
  }

  const battle = { address: await read(cards, 'battleContract'), abi: abiOf('CardBattle') };
  const oldRules = { address: await read(battle, 'rules'), abi: abiOf('BattleRulesV3') };
  const rulesV3Address = deployedRulesV3();
  const rulesV3 = rulesV3Address ? { address: rulesV3Address, abi: abiOf('BattleRulesV3') } : null;

  if (rulesV3) {
    if (Number(await read(rulesV3, 'RULES_VERSION')) !== 3) throw new Error('部署记录里的合约不是规则合约 v3');

    if ((await read(rulesV3, 'battle')).toLowerCase() !== battle.address.toLowerCase()) {
      throw new Error('v3 记的对战合约和卡牌合约登记的不一样');
    }

    if ((await read(rulesV3, 'cards')).toLowerCase() !== CARDS.toLowerCase()) throw new Error('v3 记的卡牌合约不对');
  } else if (options.send) {
    throw new Error(`没有部署记录 ${DEPLOYMENT_ID}，先用 Ignition 部署 BattleRulesV3`);
  }

  console.log(
    `管理员 ${account.address}；对战合约 ${battle.address}；现在的规则合约 ${oldRules.address}；v3 ${rulesV3Address ?? '（还没部署）'}`,
  );

  // ---------------------------------------------------------------------------
  // 第 4 项：切换（单独一笔，要先确认五张卡都建好了）
  // ---------------------------------------------------------------------------
  if (options.switch) {
    if (!rulesV3) throw new Error(`没有部署记录 ${DEPLOYMENT_ID}`);

    for (const card of BASIC_CARDS) {
      if (await read(cards, 'cardIdByName', [card.name]) === 0n) throw new Error(`还没建「${card.name}」，先跑第 1 ~ 3 项`);
    }

    if ((await read(battle, 'rules')).toLowerCase() === rulesV3.address.toLowerCase()) {
      console.log('对战合约已经在用规则合约 v3，不用切');
    } else {
      await act(battle, 'setRules', [rulesV3.address], '对战合约 setRules(规则合约 v3)');
    }

    return;
  }

  const oldVersion = Number(await read(oldRules, 'RULES_VERSION').catch(() => 1));
  if (oldVersion !== 2) throw new Error(`现在的规则合约是 v${oldVersion}，这个脚本只从 v2 搬`);

  // ---------------------------------------------------------------------------
  // 第 1 项：搬配置（和 v3 里现在的比，一样的不发；v3 还没部署时按全空比）
  // ---------------------------------------------------------------------------
  const oldConfigVersion = await read(oldRules, 'configVersion');
  const v3ConfigVersion = rulesV3 ? await read(rulesV3, 'configVersion') : 0n;
  /** 读 v3 的一个只读函数；v3 还没部署时返回 fallback */
  const readV3 = (functionName, args, fallback) => (rulesV3 ? read(rulesV3, functionName, args) : fallback);

  // 技能效果（现有的技能）
  const skillCount = Number(await read(cards, 'skillCount'));

  for (let id = 1; id <= skillCount; id += 1) {
    const effects = await read(oldRules, 'getSkillEffects', [id]);
    if (!effects.length || sameEffects(effects, await readV3('getSkillEffects', [id], []))) continue;
    await act(rulesV3, 'setSkillEffects', [id, effects], `v3 搬技能 #${id} 的效果`);
  }

  // 出牌加成
  const cardTypeCount = Number(await read(cards, 'cardTypeCount'));

  for (let id = 1; id <= cardTypeCount; id += 1) {
    const bonus = await read(oldRules, 'getCardBonus', [BigInt(id)]);
    if (!bonus.hp && !bonus.mana && !bonus.attack && !bonus.defense) continue;
    const now = await readV3('getCardBonus', [BigInt(id)], { hp: 0, mana: 0, attack: 0, defense: 0 });
    if (JSON.stringify(now) === JSON.stringify(bonus)) continue;
    await act(rulesV3, 'setCardBonus', [BigInt(id), bonus], `v3 搬卡种 #${id} 的出牌加成`);
  }

  // 技能组合
  for (const pair of await read(oldRules, 'getComboPairs')) {
    const effects = await read(oldRules, 'getComboEffects', [pair.skillA, pair.skillB]);

    if (!effects.length || sameEffects(effects, await readV3('getComboEffects', [pair.skillA, pair.skillB], []))) {
      continue;
    }

    await act(
      rulesV3,
      'setComboEffects',
      [pair.skillA, pair.skillB, effects],
      `v3 搬技能组合 #${pair.skillA} + #${pair.skillB}`,
    );
  }

  // 规则设置
  const settings = await read(oldRules, 'getSettingsAt', [oldConfigVersion]);

  const v3Settings = await readV3(
    'getSettingsAt',
    [v3ConfigVersion],
    { startHp: 100, supportMax: 10, supportTotalMax: 13 },
  );

  if (JSON.stringify(settings) !== JSON.stringify(v3Settings)) {
    await act(rulesV3, 'setSettings', [settings], `v3 搬规则设置（开局 HP ${settings.startHp}）`);
  }

  // 克制表、相生表：按 n × n 比，不一样的格子一次设好
  const [n, attackBonus, defenseCut, generation] = await read(oldRules, 'getElementTablesAt', [oldConfigVersion]);
  const size = Number(n);
  const empty = new Array(size * size).fill(0);

  const [, v3Attack, v3Cut, v3Generation] = await readV3(
    'getElementTablesAt',
    [v3ConfigVersion],
    [n, empty, empty, empty],
  );

  const counters = [];
  const generations = [];

  for (let a = 1; a <= size; a += 1) {
    for (let b = 1; b <= size; b += 1) {
      const i = (a - 1) * size + (b - 1);

      if (attackBonus[i] !== v3Attack[i] || defenseCut[i] !== v3Cut[i]) {
        counters.push({ attacker: a, defender: b, attackBonus: attackBonus[i], defenseCut: defenseCut[i] });
      }

      if (generation[i] !== v3Generation[i]) generations.push({ supporter: a, target: b, perPoint: generation[i] });
    }
  }

  if (counters.length) await act(rulesV3, 'setCounters', [counters], `v3 搬克制表（${counters.length} 格）`);
  if (generations.length) await act(rulesV3, 'setGenerations', [generations], `v3 搬相生表（${generations.length} 格）`);

  // 属性组合：只有 a < b 的格子
  const [, comboEffects] = await read(oldRules, 'getElementCombosAt', [oldConfigVersion]);
  const [, v3Combos] = await readV3('getElementCombosAt', [v3ConfigVersion], [n, new Array(size * size).fill([])]);

  for (let a = 1; a <= size; a += 1) {
    for (let b = a + 1; b <= size; b += 1) {
      const i = (a - 1) * size + (b - 1);
      if (!comboEffects[i].length || sameEffects(comboEffects[i], v3Combos[i])) continue;
      await act(rulesV3, 'setElementComboEffects', [a, b, comboEffects[i]], `v3 搬属性组合 #${a} + #${b}`);
    }
  }

  // ---------------------------------------------------------------------------
  // 第 2 项：五张卡（技能、卡面、元数据、卡种、效果）
  // ---------------------------------------------------------------------------
  const elementNames = await read(cards, 'getAllElements');
  const ipfs = options.send ? createIpfsClient(IPFS_API_URL) : null;
  if (ipfs) console.log(`IPFS 节点 ${IPFS_API_URL}：Kubo ${await ipfs.version()}`);
  let nextSkillId = skillCount + 1; // 只模拟时，还没建的技能、卡种按顺序预计会拿到的编号
  let nextCardId = cardTypeCount + 1;
  const created = [];

  for (const card of BASIC_CARDS) {
    const elementId = elementNames.indexOf(card.element) + 1;
    if (!elementId) throw new Error(`卡牌合约里没有属性「${card.element}」`);

    // 技能：名字和卡名一样，已经有就用现有的编号
    const skills = await read(cards, 'getAllSkills');
    let skillId = skills.findIndex((skill) => skill.name === card.name) + 1;

    if (!skillId) {
      await act(cards, 'addSkill', [card.name, card.skill.description], `卡牌合约 addSkill「${card.name}」`);
      skillId = options.send ? Number(await read(cards, 'skillCount')) : nextSkillId;
      nextSkillId += 1;
    }

    // 卡种：已经有就跳过；没有就先传卡面、生成元数据（都 pin 在 IPFS 上），再上链
    let cardId = Number(await read(cards, 'cardIdByName', [card.name]));

    if (!cardId) {
      const skill = {
        uses: card.skill.uses,
        perRoundLimit: card.skill.perRoundLimit,
        manaCost: card.skill.manaCost,
        manaRestore: 0,
      };

      let metadataCid = '（发的时候生成）';

      if (ipfs) {
        const imagePath = new URL(`../card-art/png/${card.image}`, import.meta.url);
        const imageCid = await ipfs.add(readFileSync(imagePath), card.image);

        const metadata = buildCardMetadata(
          {
            name: card.name,
            imageCid,
            element: { id: elementId, name: card.element },
            nativePoints: card.nativePoints,
            maxSupply: MAX_SUPPLY,
            extraPlayCost: 0,
            manaFormula: { id: 0, params: [] },
            skills: [{ id: skillId, name: card.name, description: card.skill.description, ...skill }],
          },
          (cid) => cid === imageCid,
        );

        metadataCid = await ipfs.add(Buffer.from(JSON.stringify(metadata, null, 2), 'utf8'), 'metadata.json');
        console.log(`  「${card.name}」卡面 ${imageCid}，元数据 ${metadataCid}`);
      }

      const input = {
        name: card.name,
        elementId,
        nativePoints: card.nativePoints,
        extraPlayCost: 0,
        manaFormulaId: 0,
        manaFormulaParams: [],
        skills: [{ skillId, ...skill }],
        maxSupply: BigInt(MAX_SUPPLY),
        metadataCID: metadataCid,
      };

      await act(
        cards,
        'createCardType',
        [input],
        `卡牌合约 createCardType「${card.name}」（${card.element}、原生值 ${card.nativePoints}、技能 #${skillId}）`,
      );

      cardId = options.send ? Number(await read(cards, 'cardTypeCount')) : nextCardId;
      nextCardId += 1;
    }

    // 效果：v3 里已经一样就不发（v3 里没配过的技能读出来是空的）
    const nowEffects = await readV3('getSkillEffects', [skillId], []);

    if (!sameEffects(card.effects, nowEffects)) {
      await act(
        rulesV3,
        'setSkillEffects',
        [skillId, card.effects],
        `v3 setSkillEffects「${card.name}」（技能 #${skillId}）`,
      );
    }

    created.push({ ...card, cardId, skillId });
  }

  // ---------------------------------------------------------------------------
  // 第 3 项：往卡池投放、给指定的地址铸造（都是「补到这么多张」）
  // ---------------------------------------------------------------------------
  /** 卡种 cardId 还没建（只模拟时）就当作谁都是 0 张 */
  const balanceOf = async (address, cardId) => (
    cardId <= cardTypeCount || options.send
      ? read(cards, 'balanceOf', [address, BigInt(cardId)])
      : 0n
  );

  const targets = [];
  if (options.pool !== null) targets.push({ address: POOL, count: options.pool, label: '卡池' });

  for (const item of options.give) {
    if (!(await read(cards, 'isPlayer', [item.address]))) throw new Error(`${item.address} 不是注册玩家，铸造不了`);
    targets.push({ ...item, label: item.address });
  }

  for (const target of targets) {
    for (const card of created) {
      const have = await balanceOf(target.address, card.cardId);
      if (have >= target.count) continue;

      await act(
        cards,
        'mint',
        [target.address, BigInt(card.cardId), target.count - have],
        `铸造「${card.name}」${target.count - have} 张给${target.label}`,
      );
    }
  }

  // 打印结果
  console.log(`\n${options.send ? '发了' : '要发'} ${sent.length} 笔${options.send ? '' : '（加 --send 才真发）'}`);

  if (options.send) {
    const totalGas = sent.reduce((sum, item) => sum + item.gas, 0n);
    console.log(`gas 合计 ${totalGas}`);
  }

  console.log('五张卡：', created.map((card) => `#${card.cardId} ${card.name}（技能 #${card.skillId}）`).join('、'));
  console.log('对战合约现在用的规则合约：', await read(battle, 'rules'), '（切到 v3 要加 --switch）');
};

await main();
