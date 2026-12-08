//* 链改造阶段 B 的验收脚本：从本机节点、P-Chain 到链上合约，逐项检查独立链 02CardPlayTestChain 是否部署正确。
//* 说明和每一项的预期见 docs/阶段B-独立链部署完整记录.md 第 5 节。
//* 用法（在 web3/ 目录下）：
//*   只读检查（不发交易）：npx hardhat run scripts/verify-l1.ts --network cardsL1
//*   连同发交易的检查一起跑（用 .env 私钥，总共花约 0.0002 个 02）：先设环境变量 VERIFY_WRITE=1
//*     PowerShell（要用 npx.cmd，直接敲 npx 会被执行策略拦住）：$env:VERIFY_WRITE='1'; npx.cmd hardhat run scripts/verify-l1.ts --network cardsL1; Remove-Item Env:VERIFY_WRITE
//*     cmd：先 set "VERIFY_WRITE=1"，再 npx hardhat run scripts/verify-l1.ts --network cardsL1，最后 set "VERIFY_WRITE="
//*     Git Bash：  VERIFY_WRITE=1 npx hardhat run scripts/verify-l1.ts --network cardsL1
//* 节点 API 默认 http://127.0.0.1:9650；节点换地方时设环境变量 AVAGO_URL（链的 RPC 用 L1_RPC_URL，见 hardhat.config.ts）。
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { network } from 'hardhat';
import {
  createWalletClient,
  custom,
  decodeEventLog,
  formatEther,
  getContractAddress,
  parseAbi,
  parseEther,
} from 'viem';
import type { Address, Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

const AVAGO = process.env.AVAGO_URL ?? 'http://127.0.0.1:9650';
const WRITE = process.env.VERIFY_WRITE === '1';

//* 建链时记下的固定值（来源见 docs/L1-创世参数与创建步骤.md 第 4、8 节）
const SUBNET_ID = 'EgodAwjci6zkfFKTXJCtqNukhCFJZuXVPQoxqVpMvKCg5nW9Z';
const BLOCKCHAIN_ID = '4AvstMu2f8w7WM3LuUdjH5H1KiCQThVtaTJXEF1Mjn51zRan2';
const CONVERSION_ID = '1PiJK1zjGdqySwr2cwp8oHpDSuctmXjXeQDQ7rvuLkcxu6Tzi';
const NODE_ID = 'NodeID-FRVx7cGwZmHpuv4QzuoHoFECimB5QCqW7';
const BLS_PUBLIC_KEY = '0x996382f7d97596d0f158a339d49d83b5b155f04cdc4fa987d2dddd30a15438f496e473b802863a91010cfc3e654a9a1f';
const CHAIN_ID = 20261017;
const GENESIS_HASH = '0x89c679a3dc822e9597bfd089fe8a251301ae3e319939652bafdfa7c8d7a645d3';
const ADMIN: Address = '0x72616ae6f650E6aF8d97D3a24994b5D5ff790533';
const CORE: Address = '0x2b960AAEeC2e8B7292ebe7324C41E5A1f3450550';
const PROXY: Address = '0xfacade0000000000000000000000000000000000';
const PROXY_ADMIN: Address = '0xdad0000000000000000000000000000000000000';
const VM_IMPL: Address = '0x750e01b74b4cfdb70d6840cf240e39f0debb6d67';
const VM_LIBRARY: Address = '0x8f009d983996edd35cd5e85833394014767d290a';
const CARDS: Address = '0x9864766da4F5479f3a083c57e82d8460289815c3';

const PRECOMPILE = {
  deployerAllowList: '0x0200000000000000000000000000000000000000',
  nativeMinter: '0x0200000000000000000000000000000000000001',
  txAllowList: '0x0200000000000000000000000000000000000002',
  feeManager: '0x0200000000000000000000000000000000000003',
  rewardManager: '0x0200000000000000000000000000000000000004',
} as const;

//* EIP-1967 规定的代理存储位置：实现合约地址、代理管理员地址
const IMPL_SLOT = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
const ADMIN_SLOT = '0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103';
//* 22 字节的测试合约：部署后调用只返回 42
const TINY_INIT_CODE: Hex = '0x600a600c600039600a6000f3602a60005260206000f3';
//* P-Chain 对验证节点的最低扣费：每秒 512 nAVAX
const FEE_NAVAX_PER_SECOND = 512;

const ROLE = ['None', 'Enabled', 'Admin', 'Manager'];
const allowListAbi = parseAbi(['function readAllowList(address addr) view returns (uint256 role)']);

const feeManagerAbi = parseAbi([
  'function getFeeConfig() view returns (uint256 gasLimit, uint256 targetBlockRate, uint256 minBaseFee, uint256 targetGas, uint256 baseFeeChangeDenominator, uint256 minBlockGasCost, uint256 maxBlockGasCost, uint256 blockGasCostStep)',
]);

const minterAbi = parseAbi([
  'function mintNativeCoin(address addr, uint256 amount)',
  'event NativeCoinMinted(address indexed sender, address indexed recipient, uint256 amount)',
]);

const ownableAbi = parseAbi(['function owner() view returns (address)']);

const validatorManagerAbi = parseAbi([
  'function subnetID() view returns (bytes32)',
  'function isValidatorSetInitialized() view returns (bool)',
  'function l1TotalWeight() view returns (uint64)',
  'function getChurnPeriodSeconds() view returns (uint64)',
  'function getNodeValidationID(bytes nodeID) view returns (bytes32)',
  'function getValidator(bytes32 validationID) view returns ((uint8 status, bytes nodeID, uint64 startingWeight, uint64 sentNonce, uint64 receivedNonce, uint64 weight, uint64 startTime, uint64 endTime))',
]);

let passed = 0;
let failed = 0;

/** 记录一项检查：通过打 ✅，不通过打 ❌ 并计入失败数，detail 是实际读到的值 */
function check(name: string, ok: boolean, detail: unknown = ''): void {
  if (ok) passed++;
  else failed++;

  console.log(`  ${ok ? '✅' : '❌'} ${name}${detail === '' ? '' : `：${String(detail)}`}`);
}

/** 只打印信息、不算通过或失败（会随正常使用而变化的值） */
function info(name: string, detail: unknown): void {
  console.log(`  ℹ️  ${name}：${String(detail)}`);
}

/** 打印一节的标题 */
function section(title: string): void {
  console.log(`\n${title}`);
}

/** 调本机 avalanchego 的 JSON-RPC 接口（info、platform 等），出错时抛异常 */
async function avago(path: string, method: string, params: object = {}): Promise<any> {
  const res = await fetch(`${AVAGO}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });

  const body = (await res.json()) as { result?: any; error?: { message: string } };
  if (body.error) throw new Error(`${method}: ${body.error.message}`);
  return body.result;
}

/** 把 Avalanche 的 cb58 字符串（Subnet ID、validationID 等）解码成 0x 开头的十六进制，并校验末尾 4 字节校验和 */
function cb58ToHex(s: string): Hex {
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  let n = 0n;
  for (const ch of s) n = n * 58n + BigInt(alphabet.indexOf(ch));
  let hex = n.toString(16);
  if (hex.length % 2) hex = `0${hex}`;
  const leadingZeros = s.length - s.replace(/^1+/, '').length;
  const raw = Buffer.concat([Buffer.alloc(leadingZeros), Buffer.from(hex, 'hex')]);
  const body = raw.subarray(0, -4);
  const checksum = createHash('sha256').update(body).digest().subarray(-4);
  if (!checksum.equals(raw.subarray(-4))) throw new Error(`cb58 校验和不对：${s}`);
  return `0x${body.toString('hex')}`;
}

/** 从异常里取出节点返回的错误原因（第一行） */
function reason(e: any): string {
  return String(e?.details ?? e?.shortMessage ?? e?.message ?? e).split('\n')[0];
}

const connection = await network.create();
const { viem } = connection;
const publicClient = await viem.getPublicClient();

/** 读一个预编译合约（白名单类）里某个地址的角色名 */
async function roleOf(precompile: Address, addr: Address): Promise<string> {
  const role = await publicClient.readContract({
    address: precompile,
    abi: allowListAbi,
    functionName: 'readAllowList',
    args: [addr],
  });

  return ROLE[Number(role)] ?? `未知(${role})`;
}

/** 在链上用 eth_call 试跑一段创建合约的字节码，返回是否能执行 */
async function canExecute(initCode: Hex): Promise<boolean> {
  try {
    await publicClient.call({ account: ADMIN, data: initCode });
    return true;
  } catch {
    return false;
  }
}

/** 主流程：按顺序跑完各节检查，最后汇总；有失败项时退出码为 1 */
async function main(): Promise<void> {
  console.log(`02CardPlayTestChain 验收检查（网络 ${connection.networkName}，节点 API ${AVAGO}，${WRITE ? '含发交易的检查' : '只读'}）`);

  section('1. 本机节点');
  const boot = await avago('/ext/info', 'info.isBootstrapped', { chain: 'P' });
  check('P-Chain 已同步（info.isBootstrapped）', boot.isBootstrapped === true, boot.isBootstrapped);
  const node = await avago('/ext/info', 'info.getNodeID');
  check('节点身份没变（NodeID）', node.nodeID === NODE_ID, node.nodeID);
  check('BLS 公钥没变', node.nodePOP.publicKey === BLS_PUBLIC_KEY);
  const health = (await (await fetch(`${AVAGO}/ext/health`)).json()) as { healthy: boolean };
  check('节点健康检查', health.healthy === true, health.healthy);
  info('节点版本', (await avago('/ext/info', 'info.getNodeVersion')).version);

  section('2. P-Chain 上的 L1 状态（读本机节点）');
  const subnet = await avago('/ext/bc/P', 'platform.getSubnet', { subnetID: SUBNET_ID });
  check('Subnet 已转成 L1（isPermissioned = false）', subnet.isPermissioned === false, subnet.isPermissioned);
  check('conversionID 和转换时一致', subnet.conversionID === CONVERSION_ID, subnet.conversionID);
  check('验证节点管理合约所在的链 = 我们的链', subnet.managerChainID === BLOCKCHAIN_ID, subnet.managerChainID);
  check('验证节点管理合约地址 = 0xfacade…', String(subnet.managerAddress).toLowerCase() === PROXY, subnet.managerAddress);
  const { validators } = await avago('/ext/bc/P', 'platform.getCurrentValidators', { subnetID: SUBNET_ID });
  check('验证节点只有一个', validators.length === 1, validators.length);
  const v = validators[0] ?? {};
  check('验证节点是本机节点', v.nodeID === NODE_ID, v.nodeID);
  check('权重 100', v.weight === '100', v.weight);
  //* P-Chain 返回的余额是它最新一个块时的值（Fuji 的 P-Chain 出块不频繁），所以从 P-Chain 时间往后推，按最低费率估算
  const balanceNavax = Number(v.balance ?? 0);
  const pChainTime = Date.parse((await avago('/ext/bc/P', 'platform.getTimestamp')).timestamp);
  const runsOutMs = pChainTime + (balanceNavax / FEE_NAVAX_PER_SECOND) * 1000;
  const daysLeft = (runsOutMs - Date.now()) / 86_400_000;
  const runsOutAt = new Date(runsOutMs).toISOString().replace('T', ' ').slice(0, 16);
  check('验证节点余额还够 2 天以上', daysLeft > 2, `${balanceNavax / 1e9} AVAX，约 ${daysLeft.toFixed(1)} 天后（${runsOutAt} UTC）扣完`);

  section('3. 链本身');
  const chainId = await publicClient.getChainId();
  check('chainId = 20261017', chainId === CHAIN_ID, chainId);
  const genesis = await publicClient.getBlock({ blockNumber: 0n });
  check('创世块没变（块 0 的哈希）', genesis.hash === GENESIS_HASH, genesis.hash);
  const latest = await publicClient.getBlock();
  check('已经出过块（高度 ≥ 10）', latest.number >= 10n, latest.number);
  info('最新块时间（UTC）', new Date(Number(latest.timestamp) * 1000).toISOString().replace('T', ' ').slice(0, 19));
  info('管理员余额', `${formatEther(await publicClient.getBalance({ address: ADMIN }))} 02`);
  info('Core 余额', `${formatEther(await publicClient.getBalance({ address: CORE }))} 02`);

  section('4. 系统合约（预编译）权限');
  check('部署白名单：管理员 = Admin', (await roleOf(PRECOMPILE.deployerAllowList, ADMIN)) === 'Admin');
  check('部署白名单：Core = Admin', (await roleOf(PRECOMPILE.deployerAllowList, CORE)) === 'Admin');
  check('原生币增发：管理员 = Admin', (await roleOf(PRECOMPILE.nativeMinter, ADMIN)) === 'Admin');
  check('原生币增发：Core = Manager', (await roleOf(PRECOMPILE.nativeMinter, CORE)) === 'Manager');
  check('手续费管理：管理员 = Admin', (await roleOf(PRECOMPILE.feeManager, ADMIN)) === 'Admin');
  check('手续费管理：Core = Admin', (await roleOf(PRECOMPILE.feeManager, CORE)) === 'Admin');
  check('交易白名单没开（地址上没有代码）', (await publicClient.getCode({ address: PRECOMPILE.txAllowList })) === undefined);
  check('奖励管理没开（地址上没有代码）', (await publicClient.getCode({ address: PRECOMPILE.rewardManager })) === undefined);

  const fee = await publicClient.readContract({
    address: PRECOMPILE.feeManager,
    abi: feeManagerAbi,
    functionName: 'getFeeConfig',
  });

  check(
    '手续费配置：gas 上限 1 亿、最低 base fee 1 gwei',
    fee[0] === 100_000_000n && fee[2] === 1_000_000_000n,
    `gasLimit ${fee[0]}，minBaseFee ${fee[2]}，targetGas ${fee[3]}`,
  );

  section('5. 验证节点管理合约（代理 0xfacade…）');
  const implSlot = await publicClient.getStorageAt({ address: PROXY, slot: IMPL_SLOT });
  check('代理指向 ValidatorManager 实现合约', `0x${implSlot?.slice(-40)}` === VM_IMPL, `0x${implSlot?.slice(-40)}`);
  const adminSlot = await publicClient.getStorageAt({ address: PROXY, slot: ADMIN_SLOT });
  check('代理的管理员是 ProxyAdmin', `0x${adminSlot?.slice(-40)}` === PROXY_ADMIN);

  check(
    'ProxyAdmin 的所有者是 Core',
    (await publicClient.readContract({ address: PROXY_ADMIN, abi: ownableAbi, functionName: 'owner' })) === CORE,
  );

  const implCode = (await publicClient.getCode({ address: VM_IMPL })) ?? '0x';

  check(
    '实现合约有代码，并链接了 ValidatorMessages 库',
    implCode.length > 2 && implCode.toLowerCase().includes(VM_LIBRARY.slice(2)),
  );

  check(
    '验证节点管理合约的所有者是 Core',
    (await publicClient.readContract({ address: PROXY, abi: ownableAbi, functionName: 'owner' })) === CORE,
  );

  /** 通过代理读验证节点管理合约的只读函数 */
  const vm = (functionName: any, args: any[] = []) => (
    publicClient.readContract({ address: PROXY, abi: validatorManagerAbi, functionName, args } as any) as Promise<any>
  );

  check('管理的 Subnet 是我们的', (await vm('subnetID')) === cb58ToHex(SUBNET_ID));
  check('验证节点名单已初始化（第 8 步）', (await vm('isValidatorSetInitialized')) === true);
  check('合约里的总权重 = 100', (await vm('l1TotalWeight')) === 100n);
  check('变动周期 = 0 秒', (await vm('getChurnPeriodSeconds')) === 0n);
  const nodeIdHex = cb58ToHex(NODE_ID.replace('NodeID-', ''));
  const validationId = await vm('getNodeValidationID', [nodeIdHex]);

  check(
    '本机节点在合约里的 validationID = P-Chain 上的',
    validationId === cb58ToHex(v.validationID ?? '1111111111111111111111111111111111111111111111111'),
    validationId,
  );

  const record = await vm('getValidator', [validationId]);

  check(
    '合约里本机节点状态 = Active、权重 100',
    record.status === 2 && record.weight === 100n,
    `status ${record.status}，weight ${record.weight}`,
  );

  section('6. 卡牌合约 AvaxGodsCards');

  const artifact = JSON.parse(
    readFileSync(
      new URL(
        '../ignition/deployments/chain-20261017/artifacts/AvaxGodsCardsModule%23AvaxGodsCards.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );

  const cardsCode = (await publicClient.getCode({ address: CARDS })) ?? '0x';

  check(
    '链上代码和部署记录里的完全一致',
    cardsCode.toLowerCase() === String(artifact.deployedBytecode).toLowerCase(),
    `${(cardsCode.length - 2) / 2} 字节`,
  );

  const cards = await viem.getContractAt('AvaxGodsCards', CARDS);
  check('支持 ERC-1155 接口', (await cards.read.supportsInterface(['0xd9b67a26'])) === true);
  const owner = await cards.read.owner();
  check('卡牌合约管理员 = 管理员地址（交接过之后这一项会变）', owner === ADMIN, owner);
  info('玩家之间转让', (await cards.read.transfersEnabled()) ? '已打开' : '关闭（默认）');
  info('注册玩家数', await cards.read.playerCount());
  info('卡种数', (await cards.read.getAllCardTypes()).length);

  section('7. 模拟（eth_call / 估算 gas，不发交易）');
  check('支持 PUSH0（Shanghai）', await canExecute('0x5f00'));
  check('支持 MCOPY（Cancun）', await canExecute('0x6020600060205e00'));
  check('不支持 CLZ（Osaka 才有，部署新合约前要留意）', !(await canExecute('0x60011e00')));

  try {
    const gas = await publicClient.estimateGas({ account: ADMIN, data: TINY_INIT_CODE });
    check('管理员可以部署合约（模拟）', true, `估算 gas ${gas}`);
  } catch (e) {
    check('管理员可以部署合约（模拟）', false, reason(e));
  }

  const stranger = privateKeyToAccount(generatePrivateKey()).address;

  try {
    await publicClient.estimateGas({ account: stranger, data: TINY_INIT_CODE });
    check('不在白名单里的地址不能部署（模拟）', false, '居然可以部署');
  } catch (e) {
    check('不在白名单里的地址不能部署（模拟）', reason(e).includes('not authorized to deploy'), reason(e));
  }

  if (WRITE) await writeChecks();
  else console.log('\n（没有跑发交易的检查。要跑的话设 VERIFY_WRITE=1，见文件开头的说明。）');

  console.log(`\n结果：✅ ${passed} 项通过，❌ ${failed} 项失败`);
  if (failed > 0) process.exitCode = 1;
}

/** 发交易的检查：管理员转账、增发原生币给新地址、新地址部署合约被拒、新地址转账回管理员 */
async function writeChecks(): Promise<void> {
  section('8. 发交易（管理员用 .env 私钥；新地址的私钥只在内存里，跑完就丢）');
  const [admin] = await viem.getWalletClients();
  check('.env 私钥对应管理员地址', admin.account.address.toLowerCase() === ADMIN.toLowerCase(), admin.account.address);
  if (admin.account.address.toLowerCase() !== ADMIN.toLowerCase()) return;

  /** 等一笔交易的回执，打印块号、耗时、手续费，返回回执 */
  const confirm = async (label: string, hash: Hex, startedAt: number) => {
    const r = await publicClient.waitForTransactionReceipt({ hash, pollingInterval: 100 });
    info(label, `块 ${r.blockNumber}，从发送到确认 ${Date.now() - startedAt} 毫秒，手续费 ${formatEther(r.gasUsed * r.effectiveGasPrice)} 02，交易 ${hash}`);
    return r;
  };

  let t = Date.now();

  const r1 = await confirm(
    '管理员给自己转 0.001 个 02',
    await admin.sendTransaction({ to: ADMIN, value: parseEther('0.001') }),
    t,
  );

  check('普通转账能确认', r1.status === 'success');

  const fresh = privateKeyToAccount(generatePrivateKey());
  t = Date.now();

  const r2 = await confirm(
    `增发 0.01 个 02 给新地址 ${fresh.address}`,
    await admin.writeContract({
      address: PRECOMPILE.nativeMinter,
      abi: minterAbi,
      functionName: 'mintNativeCoin',
      args: [fresh.address, parseEther('0.01')],
    }),
    t,
  );

  const minted = r2.logs.some((log) => {
    try {
      return decodeEventLog({ abi: minterAbi, ...log }).eventName === 'NativeCoinMinted';
    } catch {
      return false;
    }
  });

  check('增发成功并发出 NativeCoinMinted 事件', r2.status === 'success' && minted);
  check('新地址收到 0.01 个 02', (await publicClient.getBalance({ address: fresh.address })) === parseEther('0.01'));

  const freshWallet = createWalletClient({
    account: fresh,
    chain: publicClient.chain,
    transport: custom(connection.provider),
  });

  const deployAddress = getContractAddress({ from: fresh.address, nonce: 0n });
  t = Date.now();

  try {
    const r3 = await confirm(
      '新地址尝试部署合约（gas 上限 60,000）',
      await freshWallet.sendTransaction({ data: TINY_INIT_CODE, gas: 60_000n }),
      t,
    );

    const deployed = await publicClient.getCode({ address: deployAddress });
    check('部署白名单拦住了新地址（交易失败、没有生成合约）', r3.status === 'reverted' && deployed === undefined, `status ${r3.status}`);
  } catch (e) {
    check('部署白名单拦住了新地址（提交时就被拒）', true, reason(e));
  }

  t = Date.now();

  const r4 = await confirm(
    '新地址转 0.005 个 02 给管理员',
    await freshWallet.sendTransaction({ to: ADMIN, value: parseEther('0.005') }),
    t,
  );

  check('不在任何名单里的地址也能正常转账（没开交易白名单）', r4.status === 'success');
}

await main();
