// 10-30 出牌时间改 30 秒的第二步。先用 Ignition 部署 ignition/modules/CardBattleRedeploy.ts（新对战合约、新规则合约），再跑这个：
//   1. 核对：签名账户是卡牌合约的管理员；新对战合约、新规则合约和现有卡牌合约互相登记对了
//   2. 把旧规则合约现在的配置（技能效果、出牌加成、技能组合）搬到新规则合约；旧对战合约的连续超时上限和新的不一样也搬过去
//   3. 检查旧对战合约有没有「等人加入」「进行中」的对局：有就停下，要接着换加 --allow-unfinished
//      （换了之后这些对局在游戏和后台里看不到，卡也不再被它锁住）
//   4. cards.setBattleContract(新对战合约)：从这一笔起游戏和后台改用新对战合约，新开的对局盖牌期 30 秒
// 每一项先读链上状态，做过的就跳过，中途断了可以重跑。旧对战合约、旧规则合约留在链上（删不掉），旧对局的记录还在里面。
// 用法（在 web3/ 下）：
//   真链：node scripts/l1-switch-battle.mjs
//   本机演练：L1_RPC_URL=http://127.0.0.1:8546 PRIVATE_KEY=<本机测试账户的私钥> DEPLOYMENT_ID=<演练用的部署 id> node scripts/l1-switch-battle.mjs
// 用 web3/.env 的 PRIVATE_KEY 在本机签名（不打印），必须是卡牌合约的 owner；环境变量里已经有 PRIVATE_KEY 时用环境变量的。
import { existsSync, readFileSync } from 'node:fs';

import { createPublicClient, createWalletClient, defineChain, formatEther, getAddress, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const envFile = new URL('../.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

// 和 hardhat.config.ts 的 cardsL1 一样：默认连本机 Docker 节点，节点换地方时设 L1_RPC_URL
const RPC = process.env.L1_RPC_URL
  ?? 'http://127.0.0.1:9650/ext/bc/4AvstMu2f8w7WM3LuUdjH5H1KiCQThVtaTJXEF1Mjn51zRan2/rpc';

const CHAIN_ID = 20261017;
const DEPLOYMENT_ID = process.env.DEPLOYMENT_ID ?? 'cardsL1-battle-30s';
const MODULE = 'CardBattleRedeployModule';
const ALLOW_UNFINISHED = process.argv.includes('--allow-unfinished');
const UNFINISHED_LABELS = { 1: '等人加入', 2: '进行中' }; // CardBattle.Status 里没打完的两种
const PAGE_SIZE = 50n; // 读旧对局列表时每页几局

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
    throw new Error(`没找到部署记录 ignition/deployments/${DEPLOYMENT_ID}，先用 Ignition 部署 CardBattleRedeploy.ts`);
  }

  const addresses = JSON.parse(readFileSync(addressesFile, 'utf8'));

  // 一个合约的地址和 ABI（文件名里的 # 在 URL 里要写成 %23，不然会被当成锚点）
  const contract = (name) => ({
    address: getAddress(addresses[`${MODULE}#${name}`]),
    abi: JSON.parse(
      readFileSync(new URL(`artifacts/${encodeURIComponent(`${MODULE}#${name}`)}.json`, dir), 'utf8'),
    ).abi,
  });

  return { cards: contract('AvaxGodsCardsV2'), battle: contract('CardBattle'), rules: contract('BattleRulesV1') };
};

/** 把读到的值转成一行 JSON（bigint 转成字符串），用来打印和比较「两边配置一不一样」 */
const show = (value) => JSON.stringify(value, (k, v) => (typeof v === 'bigint' ? v.toString() : v));

/** 主流程：核对 → 搬配置 → 检查旧对战合约的对局 → 换对战合约 → 打印结果 */
const main = async () => {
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

  // 1. 核对签名账户和三个合约的登记关系
  console.log(`链 ${RPC}，部署记录 ${DEPLOYMENT_ID}`);
  console.log(`卡牌合约 v2 ${cards.address}，新对战合约 ${battle.address}，新规则合约 ${rules.address}`);
  const owner = await read(cards, 'owner');
  if (owner !== account.address) throw new Error(`签名账户 ${account.address} 不是卡牌合约的 owner（${owner}）`);
  if (await read(battle, 'cards') !== cards.address) throw new Error('新对战合约记下的卡牌合约和部署记录对不上');
  if (await read(battle, 'rules') !== rules.address) throw new Error('新对战合约用的规则合约和部署记录对不上');
  if (await read(rules, 'battle') !== battle.address) throw new Error('新规则合约记下的对战合约和部署记录对不上');
  const balanceBefore = await publicClient.getBalance({ address: account.address });

  const current = await read(cards, 'battleContract');

  if (current === battle.address) {
    console.log('  ⏭️ 卡牌合约登记的已经是新对战合约，不用再换');
  } else {
    // 旧对战合约、旧规则合约和新的是同一份代码（只差盖牌期），ABI 通用
    const oldBattle = { address: current, abi: battle.abi };
    const oldRules = { address: await read(oldBattle, 'rules'), abi: rules.abi };
    console.log(`旧对战合约 ${oldBattle.address}，旧规则合约 ${oldRules.address}（配置版本 ${await read(oldRules, 'configVersion')}）`);

    // 2a. 技能效果（技能编号从 1 开始）
    const skills = await read(cards, 'getAllSkills');

    for (let id = 1; id <= skills.length; id++) {
      const effects = await read(oldRules, 'getSkillEffects', [id]);
      if (effects.length === 0) continue;

      if (show(effects) === show(await read(rules, 'getSkillEffects', [id]))) {
        console.log(`  ⏭️ 技能 #${id}「${skills[id - 1].name}」的效果已经搬过了`);
      } else {
        await send(`技能 #${id}「${skills[id - 1].name}」的效果 ${show(effects)}`, rules, 'setSkillEffects', [id, effects]);
      }
    }

    // 2b. 出牌加成（卡种编号从 1 开始；全 0 = 没设置过，不用搬）
    const cardTypeCount = await read(cards, 'cardTypeCount');

    for (let id = 1n; id <= cardTypeCount; id++) {
      const bonus = await read(oldRules, 'getCardBonus', [id]);
      if (Object.values(bonus).every((value) => value === 0)) continue;

      if (show(bonus) === show(await read(rules, 'getCardBonus', [id]))) {
        console.log(`  ⏭️ 卡种 #${id} 的出牌加成已经搬过了`);
      } else {
        await send(`卡种 #${id} 的出牌加成 ${show(bonus)}`, rules, 'setCardBonus', [id, bonus]);
      }
    }

    // 2c. 技能组合（取消了的组合效果是空的，不用搬）
    for (const { skillA, skillB } of await read(oldRules, 'getComboPairs')) {
      const effects = await read(oldRules, 'getComboEffects', [skillA, skillB]);
      if (effects.length === 0) continue;

      if (show(effects) === show(await read(rules, 'getComboEffects', [skillA, skillB]))) {
        console.log(`  ⏭️ 技能组合 #${skillA} + #${skillB} 已经搬过了`);
      } else {
        await send(
          `技能组合 #${skillA} + #${skillB} ${show(effects)}`,
          rules,
          'setComboEffects',
          [skillA, skillB, effects],
        );
      }
    }

    // 2d. 连续超时上限（新合约默认 3）
    const oldLimit = await read(oldBattle, 'timeoutLimit');

    if (oldLimit !== await read(battle, 'timeoutLimit')) {
      await send(`连续超时上限 ${oldLimit}`, battle, 'setTimeoutLimit', [oldLimit]);
    }

    // 3. 旧对战合约里没打完的对局（对局编号从 1 开始，分页读）
    const matchCount = await read(oldBattle, 'matchCount');
    const unfinished = [];

    for (let from = 1n; from <= matchCount; from += PAGE_SIZE) {
      const page = await read(oldBattle, 'getMatches', [from, PAGE_SIZE]);

      page.forEach((match, i) => {
        if (UNFINISHED_LABELS[match.status]) {
          unfinished.push(`#${from + BigInt(i)}「${match.name}」${UNFINISHED_LABELS[match.status]}`);
        }
      });
    }

    console.log(
      `旧对战合约一共 ${matchCount} 局，没打完的 ${unfinished.length} 局${unfinished.length ? `：${unfinished.join('；')}` : ''}`,
    );

    if (unfinished.length && !ALLOW_UNFINISHED) {
      console.log('⛔ 先让这些对局打完或取消再换；要直接换就加 --allow-unfinished（换了之后它们在游戏和后台里看不到，卡也不再被锁）');
      process.exitCode = 1;
      return;
    }

    // 4. 换对战合约
    await send('卡牌合约改用新对战合约', cards, 'setBattleContract', [battle.address]);
  }

  // 结果：读链上的值核对
  console.log('卡牌合约登记的对战合约：', await read(cards, 'battleContract'));
  console.log(`盖牌期 ${await read(battle, 'COMMIT_WINDOW')} 秒，亮牌期 ${await read(battle, 'REVEAL_WINDOW')} 秒，连续超时上限 ${await read(battle, 'timeoutLimit')}`);
  const skills = await read(cards, 'getAllSkills');

  for (let id = 1; id <= skills.length; id++) {
    console.log(`新规则合约：技能 #${id}「${skills[id - 1].name}」的效果`, show(await read(rules, 'getSkillEffects', [id])));
  }

  console.log('新规则合约的配置版本：', await read(rules, 'configVersion'));
  const spent = balanceBefore - await publicClient.getBalance({ address: account.address });
  console.log(`这次一共花了 ${formatEther(spent)} 02`);
};

await main();
