/**
 * 全局状态（GlobalContext）
 * 职责：集中管理和链打交道要用的东西，通过 Context 下发给所有页面组件：
 *   - walletAddress ：当前连接的钱包地址（用于判断「我是谁」）
 *   - walletClient  ：viem 的钱包客户端，发交易用（没连钱包时是 null）
 *   - connectWallet / disconnectWallet：主动连接（必须由用户点击触发）/ 断开钱包
 *   - catalog       ：卡牌合约的目录（对战合约地址、卡种、技能、属性），chain/data.js 的 loadCatalog
 *   - player        ：当前玩家（注册没有、昵称、02 余额、每个卡种持有几张、所在对局），chain/data.js 的 loadPlayer
 *   - blockNumber   ：最新块号。每出一个新块就重新读 catalog 和 player，页面也靠它重新读对局
 *   - clockOffset   ：链的时钟比本机快几秒（每出一个新块估算一次），对战页的倒计时按「本机时间 + 它」算
 *   - showAlert / battleGround / step（入场引导的步骤，-1 = 就绪）
 *
 * 使用方式：任意组件里 `const { walletClient, player, catalog } = useGlobalContext();`
 *
 * 对战改造第 4 步（10-27）：从 ethers v5 + Fuji 旧合约换成 viem + 我们自己的链。
 * 旧的链上事件监听（createEventListeners.js）不要了：链没交易不出块、有交易才出块，
 * 每出一个新块重新读一次链，比逐个监听事件简单，也不会漏。
 *
 * 三项调整第 2 步（11-03，用户定）：钱包连接 24 小时过期——点按钮连上钱包、在游戏里发成功一笔交易都重新算 24 小时，
 * 超过 24 小时一次都没有就自动断开（和点「断开」一样），要重新连接。每个地址最后一次交互的时间记在 chain/walletExpiry.js
 *
 * 连接钱包的三条铁律（踩过的坑）：
 *   1. eth_requestAccounts 只能在「用户点击」后调用。放在 useEffect 里页面一加载就弹窗，
 *      MetaMask 会因为重复请求报 -32002 (Already processing eth_requestAccounts)。
 *   2. 页面刷新后用 eth_accounts 静默恢复地址，不要再弹一次窗。
 *   3. walletClient 必须在「拿到地址之后」才创建，否则没有账户，发交易会直接失败。
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { createWalletClient, custom, getAddress } from 'viem';

import { l1Chain, publicClient } from '../chain/config';
import { loadCatalog, loadPlayer } from '../chain/data';
import { isWalletExpired, markWalletActive, walletActiveAt } from '../chain/walletExpiry';
import { GetParams, getInjectedProvider, waitForProvider } from '../utils/Onboard';

// 创建上下文对象，实际的值由下面的 Provider 注入
export const GlobalContext = createContext();

// 「用户主动断开过」的持久化标记。
// EIP-1193 没有断开语义：连接是钱包侧保存的权限，刷新页面后 eth_accounts 依旧会
// 返回地址。所以断开要靠这个标记压住首屏的静默恢复，否则一刷新地址就自己回来了。
const DISCONNECTED_KEY = 'avaxgods:walletDisconnected';

// 钱包连接过期（三项调整第 2 步，11-03）：连着钱包时每隔多久查一次过期没有（毫秒）
const EXPIRY_CHECK_MS = 60 * 1000;

// 无痕模式/禁用站点数据时 localStorage 会抛错，读写都兜一下
/** 读「用户主动断开过钱包」的标记：返回 true 时首屏不自动恢复钱包地址 */
const isManuallyDisconnected = () => {
  try {
    return localStorage.getItem(DISCONNECTED_KEY) === '1';
  } catch (error) {
    return false;
  }
};

/** 写入（true）或清除（false）「主动断开」标记 */
const setManuallyDisconnected = (value) => {
  try {
    if (value) localStorage.setItem(DISCONNECTED_KEY, '1');
    else localStorage.removeItem(DISCONNECTED_KEY);
  } catch (error) {
    /* 忽略：拿不到 localStorage 时降级成「刷新后会自动重连」 */
  }
};

/**
 * 全局状态提供者：包住整个应用，管理钱包连接、读链数据（目录、当前玩家、最新块号）、提示条、当前战场。
 * 子组件用 useGlobalContext() 读取。
 */
export const GlobalContextProvider = ({ children }) => {
  const [walletAddress, setWalletAddress] = useState('');   // 当前钱包地址（钱包给的，全小写）
  const [showAlert, setShowAlert] = useState({ status: false, type: 'info', message: '' });
  const [walletReady, setWalletReady] = useState(false);   // 是否检测到了钱包插件
  const [battleGround, setBattleGround] = useState('bg-astral');
  const [step, setStep] = useState(1);
  const [blockNumber, setBlockNumber] = useState(0);        // 最新块号，0 = 还没读到
  const [clockOffset, setClockOffset] = useState(0);        // 链的时钟 − 本机时钟（秒），看到新块时估算（问题集第 3 条）
  const [catalog, setCatalog] = useState(null);             // 卡牌合约的目录，第一次读完之前是 null
  const [catalogError, setCatalogError] = useState('');     // 读目录失败的原因（没配置合约地址、链连不上）
  const [player, setPlayer] = useState(null);               // 当前玩家，没连钱包或还没读完时是 null

  // 首次加载：从 localStorage 恢复玩家选过的战场，没有就把默认战场存进去
  useEffect(() => {
    const battlegroundFromLocalStorage = localStorage.getItem('battleground');

    if (battlegroundFromLocalStorage) {
      setBattleGround(battlegroundFromLocalStorage);
    } else {
      localStorage.setItem('battleground', battleGround);
    }
  }, []);

  //* 新手引导
  useEffect(() => {
    // 重新检测钱包环境（装没装、连没连、网络、余额），更新引导步骤 step
    const resetParams = async () => {
      const currentStep = await GetParams();

      setStep(currentStep.step);
    };

    resetParams();

    window?.ethereum?.on('chainChanged', () => resetParams());
    window?.ethereum?.on('accountsChanged', () => resetParams());
  }, []);

  /**
   * 主动连接钱包：弹出钱包授权窗口，把第一个账户记为当前地址。
   * 只能绑在按钮的 onClick 上，不要在 useEffect 里直接调用。
   */
  const connectWallet = useCallback(async () => {
    const eth = await waitForProvider();

    if (!eth) {
      setShowAlert({
        status: true,
        type: 'failure',
        message: '没有检测到浏览器钱包，请先安装 MetaMask 或 Core',
      });

      return;
    }

    try {
      const accounts = await eth.request({ method: 'eth_requestAccounts' });
      markWalletActive(accounts?.[0]);   // 点按钮连上钱包也算一次交互，重新算 24 小时（三项调整第 2 步）
      setManuallyDisconnected(false);   // 重新连上了，解除「别自动恢复」的封印
      setWalletAddress(accounts?.[0] ?? '');
    } catch (error) {
      // 4001 = 用户点了拒绝；-32002 = 钱包里已经有一个待处理的连接请求
      const message = error?.code === 4001
        ? '你拒绝了连接请求'
        : error?.code === -32002
          ? '钱包已有待处理的连接请求，请点开钱包插件确认'
          : `连接钱包失败：${error?.message ?? error}`;

      setShowAlert({ status: true, type: 'failure', message });
    }
  }, []);

  /**
   * 断开连接，message 是提示条上的话（点「断开」和过期自动断开写的不一样，三项调整第 2 步拆出来）。分两件事做：
   *   1. 尽量让钱包真正撤销授权：wallet_revokePermissions 是 MetaMask 的扩展方法
   *      （非 EIP-1193 标准），成功后钱包「已连接的网站」里就没有本站了；
   *      其它钱包不支持会直接报错，忽略即可。
   *   2. 无论撤销成功与否，都打上本地断开标记并清空 state —— 这是保证刷新后
   *      不会自动重连的关键。walletClient、player 跟着地址一起清空。
   */
  const disconnect = useCallback(async (message) => {
    const eth = getInjectedProvider();

    if (eth) {
      await eth
        .request({ method: 'wallet_revokePermissions', params: [{ eth_accounts: {} }] })
        .catch(() => { /* 钱包不支持撤权就只做本地断开 */ });
    }

    setManuallyDisconnected(true);
    setWalletAddress('');
    setShowAlert({ status: true, type: 'info', message });
  }, []);

  /** 点「断开」按钮：断开连接（页面上直接把它当 onClick 用，所以不接参数） */
  const disconnectWallet = useCallback(() => disconnect('已断开钱包连接'), [disconnect]);

  // 首屏：静默恢复已授权的地址 + 监听钱包里的账户/网络切换
  // （「已注册玩家自动跳转 /create-battle」的检查在 page/Home.jsx 里，和教程一致）
  useEffect(() => {
    let eth;

    // 用户在钱包里切账户 / 断开连接
    const handleAccountsChanged = (accounts) => {
      // 已主动断开时，钱包里切账户不应该把本站重新「连上」
      if (isManuallyDisconnected()) return;
      setWalletAddress(accounts?.[0] ?? '');
    };

    // 切链后最省心的做法就是整页刷新，MetaMask 官方文档也推荐这么做
    const handleChainChanged = () => window.location.reload();

    // 插件可能比页面脚本晚注入，所以先等一会儿再判断有没有钱包
    (async () => {
      eth = await waitForProvider();

      if (!eth) {
        setWalletReady(false);
        return;
      }

      setWalletReady(true);

      // 上次是主动断开的，就不要再用 eth_accounts 把地址捞回来
      if (!isManuallyDisconnected()) {
        const accounts = await eth.request({ method: 'eth_accounts' }).catch(() => []);
        setWalletAddress(accounts?.[0] ?? '');
      }

      eth.on('accountsChanged', handleAccountsChanged);
      eth.on('chainChanged', handleChainChanged);
    })();

    // 组件卸载时摘掉监听，否则热更新会叠加出一堆重复监听
    return () => {
      eth?.removeListener?.('accountsChanged', handleAccountsChanged);
      eth?.removeListener?.('chainChanged', handleChainChanged);
    };
  }, []);

  // 钱包连接过期（三项调整第 2 步，11-03 用户定）：连着钱包时，连上（含打开网页自动恢复、换账户）的那一刻、之后每分钟、
  // 页面切回前台时各查一次，超过 24 小时没在游戏里发成功交易就自动断开。
  // 以前没有记录的地址从现在开始算；打开网页自动恢复的连接本身不算交互（不然刷新一下就续期了）
  useEffect(() => {
    if (!walletAddress) return undefined;
    if (walletActiveAt(walletAddress) === null) markWalletActive(walletAddress);

    /** 查一次：过期了就断开，提示原因 */
    const check = () => {
      if (!isWalletExpired(walletAddress)) return;
      disconnect('钱包超过 24 小时没有在游戏里发交易，已自动断开，请重新连接');
    };

    /** 页面从后台切回前台时马上查一次（后台标签页的定时器会被浏览器放慢） */
    const onVisibilityChange = () => {
      if (!document.hidden) check();
    };

    check();
    const timer = setInterval(check, EXPIRY_CHECK_MS);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [walletAddress, disconnect]);

  // 地址就绪后再创建发交易用的钱包客户端：注入的 EIP-1193 provider 包装成 viem 的 walletClient。
  // 钱包不在我们的链上时，viem 发交易前会检查出来并报错（chain/tx.js 翻成「请先切换网络」）
  const walletClient = useMemo(() => {
    if (!walletAddress) return null;
    const eth = getInjectedProvider();
    if (!eth) return null;
    return createWalletClient({ account: getAddress(walletAddress), chain: l1Chain, transport: custom(eth) });
  }, [walletAddress]);

  // 提示条 5 秒后自动消失
  useEffect(() => {
    if (!showAlert.status) return undefined;

    const timer = setTimeout(
      () => setShowAlert({ status: false, type: 'info', message: '' }),
      [5000],
    );

    return () => clearTimeout(timer);
  }, [showAlert]);

  // 盯着链上的新块：每 0.5 秒问一次最新块号（链没交易不出块，所以有变化就说明有人发了交易）。
  // 每个新块顺便估算一次链和本机的时差：新块的时间 ≈ 链上的「现在」，减去收到它时的本机时间。
  // 打开页面时读到的那个块可能是很久以前的（链没交易不出块），不拿它估算
  useEffect(() => publicClient.watchBlockNumber({
    emitOnBegin: true,
    onBlockNumber: (number, previous) => {
      setBlockNumber(Number(number));
      if (previous === undefined) return;
      const receivedAt = Date.now() / 1000;

      publicClient.getBlock({ blockNumber: number }).then(
        (block) => setClockOffset(Number(block.timestamp) - receivedAt),
        () => {},
      );
    },
    onError: (error) => console.warn('读最新块失败：', error.shortMessage ?? error.message),
  }), []);

  // 每出一个新块重新读一次目录（管理员新建了卡种、登记了对战合约也能马上看到）
  useEffect(() => {
    let alive = true;

    loadCatalog().then(
      (data) => {
        if (!alive) return;
        setCatalog(data);
        setCatalogError('');
      },
      (error) => alive && setCatalogError(error.shortMessage ?? error.message),
    );

    return () => { alive = false; };
  }, [blockNumber]);

  // 目录读完、钱包连上后读当前玩家；目录每次刷新（也就是每个新块）都跟着重读
  useEffect(() => {
    if (!walletAddress || !catalog) {
      setPlayer(null);
      return undefined;
    }

    let alive = true;
    const account = getAddress(walletAddress);

    loadPlayer(account, catalog).then(
      (data) => alive && setPlayer(data),
      (error) => console.error('读玩家数据失败：', error),
    );

    return () => { alive = false; };
  }, [walletAddress, catalog]);

  return (
    <GlobalContext.Provider
      value={{
        walletAddress,
        walletClient,
        walletReady,
        connectWallet,
        disconnectWallet,
        // 兼容旧命名：OnboardModal 里用的是 updateCurrentWalletAddress
        updateCurrentWalletAddress: connectWallet,
        showAlert,
        setShowAlert,
        battleGround,
        setBattleGround,
        step,
        setStep,
        blockNumber,
        clockOffset,
        catalog,
        catalogError,
        // 切账户后、新账户的数据读完前，不把上一个账户的数据给页面
        player: player && walletAddress && player.account.toLowerCase() === walletAddress.toLowerCase() ? player : null,
      }}
    >
      {children}
    </GlobalContext.Provider>
  );
};

/** 便捷 Hook：在组件中读取全局状态，免去每次手写 useContext(GlobalContext) */
export const useGlobalContext = () => useContext(GlobalContext);
