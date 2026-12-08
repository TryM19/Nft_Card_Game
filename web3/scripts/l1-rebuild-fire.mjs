// 对战改造第 5 步：在卡牌合约 v2 上重建旧卡牌合约（v1，0x9864…15c3）里的属性「火」、技能「点火」、卡种「火人」，
// 再在规则合约 v1 里配「点火」的效果。名称、说明、原生值、发行上限、卡面照搬 v1（10-27 从真链读的）；
// v2 新加的对战数值见下面 FIRE_MAN 和 IGNITE_EFFECTS（10-27 列给用户确认）。
// 火人的元数据用资源服务同一个函数（asset-server 的 buildCardMetadata）生成，格式、CID 和后台建卡种时一样；卡面复用 v1 的图片。
// 用法（在 web3/ 下，先用 Ignition 部署好 ignition/modules/AvaxGodsBattle.ts）：
//   真链：node --disable-warning=ExperimentalWarning scripts/l1-rebuild-fire.mjs --pin
//   本机演练：L1_RPC_URL=http://127.0.0.1:8546 DEPLOYMENT_ID=<演练用的部署 id> node --disable-warning=ExperimentalWarning scripts/l1-rebuild-fire.mjs
//     不加 --pin 时只算元数据的 CID（Kubo 的 only-hash），不往 IPFS 节点上存
//   --disable-warning：资源服务的代码会顺带加载 node:sqlite，不加会打印一行「实验功能」的提示
// 用 web3/.env 的 PRIVATE_KEY 在本机签名（不打印），必须是卡牌合约的 owner。每一项先读链上状态，建过的就跳过，中途断了可以重跑。
import { existsSync, readFileSync } from 'node:fs';

import { createPublicClient, createWalletClient, defineChain, formatEther, getAddress, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

import { ADD_PARAMS, createIpfsClient } from '../../asset-server/src/ipfs.js';
import { buildCardMetadata } from '../../asset-server/src/routes/ipfs.js';

const envFile = new URL('../.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

// 和 hardhat.config.ts 的 cardsL1 一样：默认连本机 Docker 节点，节点换地方时设 L1_RPC_URL
const RPC = process.env.L1_RPC_URL
  ?? 'http://127.0.0.1:9650/ext/bc/4AvstMu2f8w7WM3LuUdjH5H1KiCQThVtaTJXEF1Mjn51zRan2/rpc';

const CHAIN_ID = 20261017;
const DEPLOYMENT_ID = process.env.DEPLOYMENT_ID ?? 'cardsL1-v2';
const IPFS_API_URL = process.env.IPFS_API_URL ?? 'http://127.0.0.1:5001';
const PIN = process.argv.includes('--pin');
const MODULE = 'AvaxGodsBattleModule';

// 照搬 v1 的
const ELEMENT = '火';
const SKILL = { name: '点火', description: '攻击会使敌人进入着火状态' };

const FIRE_MAN = {
  name: '火人',
  description: '一个火人',
  imageCid: 'bafybeidckk7zbk5dac265va5q44z5ahcfosnykln4f3fm2gdlucigprwxe',
  nativePoints: 5,
  maxSupply: 10000,
  // 下面是 v2 新加的（卡种建好后改不了）
  extraPlayCost: 0,
  manaFormula: { id: 0, params: [] }, // 默认的 Mana 回复公式
  skill: { uses: 3, perRoundLimit: 0, manaCost: 2, manaRestore: 0 }, // 点火：一局 3 次、每回合不限、每次 2 Mana
};

// 规则合约里点火的效果（EffectKind 2 = 持续掉血）：每回合掉 2 点 HP、持续 2 回合。以后可以在后台「对战规则」页改
const IGNITE_EFFECTS = [{ kind: 2, value: 2, duration: 2 }];

const chain = defineChain({
  id: CHAIN_ID,
  name: '02CardPlayTestChain',
  nativeCurrency: { name: '02', symbol: '02', decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
});

/** 读 Ignition 部署记录：合约名 → { address, abi }（ABI 用部署记录里存的那份，和链上的合约一定对得上） */
const loadDeployment = () => {
  const dir = new URL(`../ignition/deployments/${DEPLOYMENT_ID}/`, import.meta.url);
  const addressesFile = new URL('deployed_addresses.json', dir);

  if (!existsSync(addressesFile)) {
    throw new Error(`没找到部署记录 ignition/deployments/${DEPLOYMENT_ID}，先用 Ignition 部署 AvaxGodsBattle.ts`);
  }

  const addresses = JSON.parse(readFileSync(addressesFile, 'utf8'));

  // 一个合约的地址和 ABI（文件名里的 # 在 URL 里要写成 %23，不然会被当成锚点）
  const contract = (name) => ({
    address: addresses[`${MODULE}#${name}`],
    abi: JSON.parse(
      readFileSync(new URL(`artifacts/${encodeURIComponent(`${MODULE}#${name}`)}.json`, dir), 'utf8'),
    ).abi,
  });

  return { cards: contract('AvaxGodsCardsV2'), battle: contract('CardBattle'), rules: contract('BattleRulesV1') };
};

/** 元数据的 CID：--pin 时和资源服务一样上传并 pin 住；不加时只让 Kubo 算 CID（only-hash，不存内容），参数和上传时一样 */
const metadataCid = async (ipfs, bytes) => {
  if (PIN) return ipfs.add(bytes, 'metadata.json');
  const url = new URL(`${IPFS_API_URL.replace(/\/+$/, '')}/api/v0/add`);

  for (const [key, value] of Object.entries({ ...ADD_PARAMS, pin: 'false', 'only-hash': 'true' })) {
    url.searchParams.set(key, value);
  }

  const form = new FormData();
  form.append('file', new Blob([bytes]), 'metadata.json');
  const res = await fetch(url, { method: 'POST', body: form });
  if (!res.ok) throw new Error(`IPFS 算 CID 失败：${await res.text()}`);
  return (await res.json()).Hash;
};

/** 主流程：检查链、部署记录、签名账户、卡面 → 属性 → 技能 → 元数据 → 卡种 → 点火的效果 → 打印结果 */
const main = async () => {
  if (!PIN && !process.env.L1_RPC_URL) throw new Error('连的是真链（没设 L1_RPC_URL），要加 --pin，不然火人的元数据不在 IPFS 节点上');
  const key = process.env.PRIVATE_KEY;
  if (!key) throw new Error('web3/.env 里没有 PRIVATE_KEY');
  const account = privateKeyToAccount(key.startsWith('0x') ? key : `0x${key}`);

  const publicClient = createPublicClient({ chain, transport: http(RPC) });
  const walletClient = createWalletClient({ account, chain, transport: http(RPC) });
  if (await publicClient.getChainId() !== CHAIN_ID) throw new Error(`连到的链 chainId 不是 ${CHAIN_ID}：${RPC}`);

  const { cards, battle, rules } = loadDeployment();
  // 读一个合约的只读函数
  const read = (contract, functionName, args = []) => publicClient.readContract({ ...contract, functionName, args });

  // 先模拟，没问题再发出去、等确认；打印交易哈希、块号、gas 和手续费，失败就抛异常
  const send = async (label, contract, functionName, args) => {
    const { request } = await publicClient.simulateContract({ ...contract, functionName, args, account });
    const hash = await walletClient.writeContract(request);
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== 'success') throw new Error(`${label}失败：${hash}`);
    const fee = formatEther(receipt.gasUsed * receipt.effectiveGasPrice);
    console.log(`  ✅ ${label}：${hash}（块 ${receipt.blockNumber}，gas ${receipt.gasUsed}，手续费 ${fee} 02）`);
  };

  console.log(`链 ${RPC}，部署记录 ${DEPLOYMENT_ID}`);
  console.log(`卡牌合约 v2 ${cards.address}，对战合约 ${battle.address}，规则合约 ${rules.address}`);
  const owner = await read(cards, 'owner');
  if (owner !== account.address) throw new Error(`签名账户 ${account.address} 不是卡牌合约的 owner（${owner}）`);
  if (await read(cards, 'battleContract') !== getAddress(battle.address)) throw new Error('卡牌合约登记的对战合约和部署记录对不上');
  if (await read(battle, 'rules') !== getAddress(rules.address)) throw new Error('对战合约用的规则合约和部署记录对不上');
  const ipfs = createIpfsClient(IPFS_API_URL);
  const imagePinned = await ipfs.isPinned(FIRE_MAN.imageCid);
  if (!imagePinned) throw new Error(`火人的卡面 ${FIRE_MAN.imageCid} 没 pin 在 IPFS 节点 ${IPFS_API_URL} 上`);
  const balanceBefore = await publicClient.getBalance({ address: account.address });

  // 1. 属性「火」（编号按创建顺序从 1 开始）
  let elements = await read(cards, 'getAllElements');

  if (elements.includes(ELEMENT)) {
    console.log(`  ⏭️ 属性「${ELEMENT}」已经有了`);
  } else {
    await send(`新增属性「${ELEMENT}」`, cards, 'addElement', [ELEMENT]);
    elements = await read(cards, 'getAllElements');
  }

  const elementId = elements.indexOf(ELEMENT) + 1;

  // 2. 技能「点火」
  let skills = await read(cards, 'getAllSkills');

  if (skills.some((skill) => skill.name === SKILL.name)) {
    console.log(`  ⏭️ 技能「${SKILL.name}」已经有了`);
  } else {
    await send(`新增技能「${SKILL.name}」`, cards, 'addSkill', [SKILL.name, SKILL.description]);
    skills = await read(cards, 'getAllSkills');
  }

  const skillId = skills.findIndex((skill) => skill.name === SKILL.name) + 1;

  // 3. 火人的元数据（同样的内容总是同一个 CID）
  const metadata = buildCardMetadata({
    name: FIRE_MAN.name,
    description: FIRE_MAN.description,
    imageCid: FIRE_MAN.imageCid,
    element: { id: elementId, name: ELEMENT },
    nativePoints: FIRE_MAN.nativePoints,
    maxSupply: FIRE_MAN.maxSupply,
    extraPlayCost: FIRE_MAN.extraPlayCost,
    manaFormula: FIRE_MAN.manaFormula,
    skills: [{ id: skillId, name: SKILL.name, description: SKILL.description, ...FIRE_MAN.skill }],
  }, (cid) => cid === FIRE_MAN.imageCid && imagePinned);

  const cid = await metadataCid(ipfs, Buffer.from(JSON.stringify(metadata, null, 2), 'utf8'));
  console.log(`  ${PIN ? '📌 火人的元数据已 pin 在 IPFS 节点上' : '🧮 火人的元数据 CID（演练：只算没存）'}：${cid}`);

  // 4. 卡种「火人」
  const cardId = await read(cards, 'cardIdByName', [FIRE_MAN.name]);

  if (cardId === 0n) {
    await send(`创建卡种「${FIRE_MAN.name}」`, cards, 'createCardType', [{
      name: FIRE_MAN.name,
      elementId,
      nativePoints: FIRE_MAN.nativePoints,
      extraPlayCost: FIRE_MAN.extraPlayCost,
      manaFormulaId: FIRE_MAN.manaFormula.id,
      manaFormulaParams: FIRE_MAN.manaFormula.params,
      skills: [{ skillId, ...FIRE_MAN.skill }],
      maxSupply: BigInt(FIRE_MAN.maxSupply),
      metadataCID: cid,
    }]);
  } else {
    const card = await read(cards, 'getCardType', [cardId]);
    console.log(`  ⏭️ 卡种「${FIRE_MAN.name}」已经有了（#${cardId}）${card.metadataCID === cid ? '' : `，⚠️ 链上的元数据 CID 是 ${card.metadataCID}`}`);
  }

  // 5. 规则合约里点火的效果
  if ((await read(rules, 'getSkillEffects', [skillId])).length === 0) {
    await send(`规则合约：「${SKILL.name}」= 持续掉血 2 点、持续 2 回合`, rules, 'setSkillEffects', [skillId, IGNITE_EFFECTS]);
  } else {
    console.log(`  ⏭️ 「${SKILL.name}」的效果已经配过了`);
  }

  // 结果：读链上的值核对。show 把读到的值转成一行 JSON（bigint 转成字符串）
  const show = (value) => JSON.stringify(value, (k, v) => (typeof v === 'bigint' ? v.toString() : v));
  console.log('属性：', show(await read(cards, 'getAllElements')));
  console.log('技能：', show(await read(cards, 'getAllSkills')));
  console.log('卡种：', show(await read(cards, 'getAllCardTypes')));

  console.log(
    `「${SKILL.name}」的效果：`,
    show(await read(rules, 'getSkillEffects', [skillId])),
    '规则配置版本：',
    await read(rules, 'configVersion'),
  );

  const spent = balanceBefore - await publicClient.getBalance({ address: account.address });
  console.log(`这次一共花了 ${formatEther(spent)} 02`);
};

await main();
