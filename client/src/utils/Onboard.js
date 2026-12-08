/**
 * 钱包 / 网络环境检测工具
 * 职责：在不弹任何窗口的前提下，判断「用户当前离能玩游戏还差哪一步」，
 *       并提供切换到我们的链（02CardPlayTestChain）的方法。OnboardModal 根据 step 显示对应引导。
 *
 * step 的含义（对战改造第 4 步：从 Fuji 换到我们自己的链，测试币从 AVAX 换成 02）：
 *   0 = 浏览器里没有任何钱包插件（需要安装 MetaMask / Core）
 *   1 = 装了钱包但还没把账户授权给本站（需要点击 Connect）
 *   2 = 钱包当前网络不是我们的链（需要切链，钱包里没有就先添加）
 *   3 = 网络对了但 02 不够付手续费（需要在游戏里领 02，见 chain/faucet.js）
 *  -1 = 一切就绪，弹窗不显示
 *
 * 发现钱包的两条路（关键，决定了「明明装了插件却说没检测到」这类问题）：
 *   1. EIP-6963（新标准，MetaMask / Core / OKX 都已支持）：页面派发
 *      eip6963:requestProvider，各钱包用 eip6963:announceProvider 回报自己。
 *      多个钱包共存时各自独立，不会互相覆盖 window.ethereum。
 *   2. window.ethereum（旧的注入方式）：作为兜底。
 * 另外插件注入有时**晚于**页面脚本执行，所以还提供 waitForProvider() 轮询等待，
 * 不能只在首屏看一眼就断定「没装钱包」。
 *
 * 账户、网络走 EIP-1193 标准方法（eth_accounts / eth_chainId），
 * 不依赖 window.ethereum.chainId 这类已废弃的同步属性（部分钱包里是 undefined）；
 * 余额直接问链（chain/config.js 的 publicClient），不经过钱包的缓存。
 */
import { parseEther } from 'viem';

import { L1_CHAIN_ID, publicClient } from '../chain/config';
import { getFaucetInfo } from '../chain/faucet';
import { ensureChain } from '../chain/wallet';

// 02 余额低于这个数就提示去领（和资源服务水龙头的默认规则一样：余额低于 0.02 才能领）。
// 水龙头开着时用水龙头自己的规则，两边对得上
const MIN_BALANCE = '0.02';

// EIP-6963 收集到的钱包：uuid -> { info, provider }
const announcedWallets = new Map();

if (typeof window !== 'undefined') {
  // 先挂监听再喊话，否则钱包的回报可能被漏掉
  window.addEventListener('eip6963:announceProvider', (event) => {
    const { info, provider } = event.detail ?? {};
    if (info?.uuid && provider) announcedWallets.set(info.uuid, { info, provider });
  });

  window.dispatchEvent(new Event('eip6963:requestProvider'));
}

/** 当前发现的钱包列表（调试用：在控制台能直接看到都检测到了谁） */
export const listWallets = () => [...announcedWallets.values()].map((w) => w.info);

/**
 * 取出要使用的 EIP-1193 provider：EIP-6963 优先，其次 window.ethereum。
 * 装了多个钱包插件时优先挑 MetaMask，避免连错钱包。
 */
export const getInjectedProvider = () => {
  if (announcedWallets.size > 0) {
    const wallets = [...announcedWallets.values()];
    const metamask = wallets.find((w) => w.info.rdns === 'io.metamask');
    return (metamask ?? wallets[0]).provider;
  }

  const eth = typeof window !== 'undefined' ? window.ethereum : undefined;
  if (!eth) return null;

  if (Array.isArray(eth.providers) && eth.providers.length > 0) {
    return eth.providers.find((p) => p.isMetaMask) || eth.providers[0];
  }

  return eth;
};

/**
 * 等钱包注入完成：插件可能比页面脚本晚就位，默认最多等 3 秒。
 * 期间反复派发 eip6963:requestProvider，晚加载的钱包也能被抓到。
 */
export const waitForProvider = async (timeout = 3000) => {
  const deadline = Date.now() + timeout;

  while (Date.now() < deadline) {
    const provider = getInjectedProvider();
    if (provider) return provider;

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('eip6963:requestProvider'));
    }

    // eslint-disable-next-line no-await-in-loop
    await new Promise((resolve) => setTimeout(resolve, 200));
  }

  return getInjectedProvider();
};

/** 当前链 ID（十进制）；没有钱包时返回 0 */
export const getChainId = async () => {
  const eth = getInjectedProvider();
  if (!eth) return 0;

  const chainIdHex = await eth.request({ method: 'eth_chainId' });
  return parseInt(chainIdHex, 16);
};

/**
 * 不弹窗地检查钱包环境，返回 { step, account, balance, minBalance, faucet, isError, message }。
 * step：0 没有钱包 / 1 没连接 / 2 网络不对 / 3 02 不够 / -1 就绪。
 * balance 是 02 余额（wei，bigint）；minBalance 是提示去领的门槛（字符串，单位个）；faucet 是水龙头状态
 */
export const GetParams = async () => {
  const response = {
    isError: false,
    message: '',
    step: -1,
    balance: 0n,
    minBalance: MIN_BALANCE,
    faucet: { enabled: false },
    account: '0x0',
  };

  const eth = await waitForProvider();

  if (!eth) {
    response.step = 0;
    return response;
  }

  // eth_accounts 是「查询已授权账户」，不会弹窗；eth_requestAccounts 才会弹窗
  const accounts = await eth.request({ method: 'eth_accounts' }).catch(() => []);

  if (!accounts || accounts.length === 0) {
    response.step = 1;
    return response;
  }

  [response.account] = accounts;

  const chainId = await getChainId();

  if (chainId !== L1_CHAIN_ID) {
    response.step = 2;
    return response;
  }

  try {
    const [balance, faucet] = await Promise.all([
      publicClient.getBalance({ address: response.account }),
      getFaucetInfo(),
    ]);

    response.balance = balance;
    response.faucet = faucet;
    if (faucet.enabled) response.minBalance = faucet.minBalance;
  } catch (error) {
    response.isError = true;
    response.message = '读取账户余额失败（链连不上？）';
    return response;
  }

  if (response.balance < parseEther(response.minBalance)) {
    response.step = 3;
    return response;
  }

  return response;
};

/**
 * 切换到我们的链。正确姿势是「先 switch，失败码 4902（钱包里没这条链）再 add」，
 * 直接 add 会让已经加过链的用户每次都看到一个多余的「添加网络」弹窗（chain/wallet.js 的 ensureChain 就是这样做的）。
 */
export const SwitchNetwork = async () => {
  const eth = getInjectedProvider();
  if (!eth) return;

  try {
    await ensureChain(eth);
  } catch (error) {
    console.error('切换网络失败：', error);
  }
};
