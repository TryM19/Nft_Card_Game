/**
 * 钱包状态的 React hook（链改造阶段 D）：发现钱包、连接、断开、切换网络，监听账户和网络变化。
 * 记住上次用的钱包；刷新页面后如果钱包还授权着，不弹窗直接恢复连接。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createWalletClient, custom, getAddress } from 'viem';

import { L1_CHAIN_ID, l1Chain } from './config';
import { discoverWallets, ensureChain, walletErrorMessage } from './wallet';

const LAST_WALLET_KEY = 'avaxgods-admin-wallet';

/** 读上次连接的钱包标识（rdns），拿不到 localStorage 时返回空字符串 */
const readLastWallet = () => {
  try {
    return localStorage.getItem(LAST_WALLET_KEY) || '';
  } catch {
    return '';
  }
};

/** 记住（或清掉）上次连接的钱包标识 */
const writeLastWallet = (rdns) => {
  try {
    if (rdns) localStorage.setItem(LAST_WALLET_KEY, rdns);
    else localStorage.removeItem(LAST_WALLET_KEY);
  } catch {
    /* 无痕模式等拿不到 localStorage 时，只是刷新后要重新连接 */
  }
};

/**
 * 返回 { wallets, wallet, account, chainId, onTargetChain, walletClient, busy, error, connect, disconnect, switchChain }。
 * walletClient 是 viem 的钱包客户端（发交易用），没连上时是 null
 */
export const useWallet = () => {
  const [wallets, setWallets] = useState([]);
  const [wallet, setWallet] = useState(null); // 当前连着的 { info, provider }
  const [account, setAccount] = useState(null);
  const [chainId, setChainId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // 页面打开时开始发现钱包
  useEffect(() => discoverWallets(setWallets), []);

  // 记下连上的钱包、账户和它当前所在的网络
  const attach = useCallback(async (entry, address) => {
    setWallet(entry);
    setAccount(getAddress(address));
    setChainId(Number(await entry.provider.request({ method: 'eth_chainId' })));
    writeLastWallet(entry.info.rdns);
  }, []);

  // 断开：只是这个页面不再用这个钱包（网页没法替钱包撤销授权）
  const disconnect = useCallback(() => {
    setWallet(null);
    setAccount(null);
    setChainId(null);
    setError('');
    writeLastWallet('');
  }, []);

  // 刷新后静默恢复：上次用的钱包又出现了，就用 eth_accounts（不弹窗）看它是否还授权着
  useEffect(() => {
    if (wallet) return;
    const last = readLastWallet();
    const entry = wallets.find((item) => item.info.rdns === last);
    if (!entry) return;

    entry.provider.request({ method: 'eth_accounts' })
      .then((accounts) => accounts?.[0] && attach(entry, accounts[0]))
      .catch(() => {});
  }, [wallets, wallet, attach]);

  // 连上后监听钱包里切换账户、切换网络
  useEffect(() => {
    if (!wallet) return undefined;

    // 钱包里换了账户（或全部断开授权）
    const onAccounts = (accounts) => {
      if (!accounts?.length) disconnect();
      else setAccount(getAddress(accounts[0]));
    };

    // 钱包里换了网络
    const onChain = (id) => setChainId(Number(id));
    wallet.provider.on?.('accountsChanged', onAccounts);
    wallet.provider.on?.('chainChanged', onChain);

    return () => {
      wallet.provider.removeListener?.('accountsChanged', onAccounts);
      wallet.provider.removeListener?.('chainChanged', onChain);
    };
  }, [wallet, disconnect]);

  // 让钱包切到我们的链（没有就先添加），完成后重新读一次网络
  const switchChain = useCallback(async (entry = wallet) => {
    if (!entry) return;
    setError('');

    try {
      await ensureChain(entry.provider);
      setChainId(Number(await entry.provider.request({ method: 'eth_chainId' })));
    } catch (err) {
      setError(`切换网络失败：${walletErrorMessage(err)}`);
    }
  }, [wallet]);

  // 连接一个钱包：请求授权 → 记下账户 → 不在我们的链上就切过去
  const connect = useCallback(async (entry) => {
    setBusy(true);
    setError('');

    try {
      const [address] = await entry.provider.request({ method: 'eth_requestAccounts' });
      if (!address) throw new Error('钱包没有返回账户');
      await attach(entry, address);
      const current = Number(await entry.provider.request({ method: 'eth_chainId' }));
      if (current !== L1_CHAIN_ID) await switchChain(entry);
    } catch (err) {
      setError(`连接失败：${walletErrorMessage(err)}`);
    } finally {
      setBusy(false);
    }
  }, [attach, switchChain]);

  // 发交易用的 viem 钱包客户端：连着钱包、有账户时才有
  const walletClient = useMemo(
    () => (
      wallet && account
        ? createWalletClient({ account, chain: l1Chain, transport: custom(wallet.provider) })
        : null
    ),
    [wallet, account],
  );

  return {
    wallets,
    wallet,
    account,
    chainId,
    onTargetChain: chainId === L1_CHAIN_ID,
    walletClient,
    busy,
    error,
    connect,
    disconnect,
    switchChain,
  };
};
