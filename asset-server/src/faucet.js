/**
 * 水龙头（对战改造第 4 步）：给玩家发 02（我们链上付手续费的币）。
 * 新玩家一个 02 都没有，连注册交易都发不了，所以游戏里点「领 02」时由这里转账。
 *
 * - 用一个专门的水龙头账户转账，私钥只放在环境变量 FAUCET_PRIVATE_KEY 里；没设置就关闭水龙头。
 *   水龙头账户没钱了，由管理员用钱包给它转 02 充值。
 * - 规则（用户 10-27 定，环境变量可改）：玩家余额低于 FAUCET_MIN_BALANCE（默认 0.02）才能领，每次领 FAUCET_AMOUNT（默认 5，11-03 用户定，原来 0.1）。
 * - 同一时间只处理一笔领取：上一笔确认后才查下一笔的余额，所以同一个地址连点也只会发一次，nonce 也不会冲突。
 *
 * 写成工厂函数，测试时把 chain 换成假的，只要实现同样的 address / getBalance / transfer。
 */
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  formatEther,
  getAddress,
  http,
  isAddress,
  parseEther,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

// 水龙头账户转完账还要留够这笔转账的手续费（普通转账 21000 gas，1 gwei 时约 0.000021 个），多留一些
const GAS_RESERVE = parseEther('0.001');

/** 水龙头出错时抛这个：status 是 HTTP 状态码，错误处理中间件按它返回 */
export class FaucetError extends Error {
  // message 返回给前端；status 是 HTTP 状态码
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/**
 * 连链：用私钥创建水龙头账户（私钥不对会抛错），返回 { address, getBalance(地址), transfer(地址, 数量 wei) }。
 * transfer 等交易确认后返回交易哈希
 */
export const createChainClient = ({ rpcUrl, chainId, privateKey }) => {
  const account = privateKeyToAccount(privateKey);

  const chain = defineChain({
    id: chainId,
    name: `chain-${chainId}`,
    nativeCurrency: { name: '02', symbol: '02', decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } },
  });

  const publicClient = createPublicClient({ chain, transport: http(rpcUrl), pollingInterval: 200 });
  const walletClient = createWalletClient({ account, chain, transport: http(rpcUrl) });

  return {
    address: account.address,
    // 查一个地址的余额（wei）
    getBalance: (address) => publicClient.getBalance({ address }),
    // 转账并等确认；交易上链了但执行失败时抛错
    async transfer(to, value) {
      const hash = await walletClient.sendTransaction({ to, value });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== 'success') throw new Error(`转账交易执行失败（${hash}）`);
      return hash;
    },
  };
};

/**
 * 水龙头逻辑，返回 { info, claim }。chain 为 null 表示没配置：info 返回 enabled: false，claim 报 503。
 * amount、minBalance 是十进制字符串，单位是「个 02」
 */
export const createFaucet = ({ chain, amount = '5', minBalance = '0.02' }) => {
  const amountWei = parseEther(amount);
  const minBalanceWei = parseEther(minBalance);
  let queue = Promise.resolve(); // 领取一笔一笔排队处理

  /** 水龙头的状态：开没开、水龙头地址和余额（连不上链时是 null）、每次领多少、余额低于多少才能领 */
  const info = async () => {
    if (!chain) return { enabled: false };
    let balance = null;

    try {
      balance = formatEther(await chain.getBalance(chain.address));
    } catch {
      // 连不上链时只是不显示余额
    }

    return { enabled: true, address: chain.address, balance, amount, minBalance };
  };

  /** 处理一笔领取：查玩家和水龙头的余额 → 玩家余额够就拒绝、水龙头没钱就报错 → 转账 */
  const handleClaim = async (address) => {
    let balance;
    let faucetBalance;

    try {
      [balance, faucetBalance] = await Promise.all([chain.getBalance(address), chain.getBalance(chain.address)]);
    } catch (err) {
      throw new FaucetError(`连不上链：${err.shortMessage || err.message}`, 503);
    }

    if (balance >= minBalanceWei) {
      throw new FaucetError(`你的余额还有 ${formatEther(balance)} 个 02，低于 ${minBalance} 个才能再领`, 409);
    }

    if (faucetBalance < amountWei + GAS_RESERVE) {
      throw new FaucetError('水龙头的 02 不够了，请联系管理员充值', 503);
    }

    try {
      const txHash = await chain.transfer(address, amountWei);
      return { address, amount, txHash };
    } catch (err) {
      throw new FaucetError(`转账失败：${err.shortMessage || err.message}`, 502);
    }
  };

  /** 领 02：先查地址格式，再排队处理；成功返回 { address, amount, txHash }，失败抛 FaucetError */
  const claim = (rawAddress) => {
    if (!chain) return Promise.reject(new FaucetError('水龙头没有开（资源服务没有设置 FAUCET_PRIVATE_KEY）', 503));

    if (typeof rawAddress !== 'string' || !isAddress(rawAddress, { strict: false })) {
      return Promise.reject(new FaucetError('地址格式不对', 400));
    }

    const address = getAddress(rawAddress);
    const result = queue.then(() => handleClaim(address));
    queue = result.catch(() => {}); // 这一笔失败不影响后面排队的
    return result;
  };

  return { info, claim };
};
