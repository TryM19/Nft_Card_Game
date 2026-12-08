/**
 * 钱包工具（链改造阶段 D）：发现浏览器里装的钱包（EIP-6963）、切换 / 添加网络、把钱包错误翻成中文。
 * MetaMask、Core 都支持 EIP-6963，连接时用户自己选；老钱包不支持时退回 window.ethereum。
 */
import { L1_CHAIN_ID, L1_CHAIN_NAME, L1_RPC_URL } from './config';

export const CHAIN_ID_HEX = `0x${L1_CHAIN_ID.toString(16)}`;

/**
 * 发现钱包：监听钱包扩展的 EIP-6963 公告，每发现一个就把完整列表交给 onChange（[{ info, provider }]）。
 * 0.5 秒内一个都没公告、但有 window.ethereum 时，把它当成「浏览器钱包」。返回取消监听的函数
 */
export const discoverWallets = (onChange) => {
  const found = new Map();

  // 收到一个钱包的公告：按 uuid 去重后更新列表
  const onAnnounce = (event) => {
    const { info, provider } = event.detail ?? {};
    if (!info?.uuid || !provider || found.has(info.uuid)) return;
    found.set(info.uuid, { info, provider });
    onChange([...found.values()]);
  };

  window.addEventListener('eip6963:announceProvider', onAnnounce);
  window.dispatchEvent(new Event('eip6963:requestProvider'));

  const fallback = setTimeout(() => {
    if (found.size === 0 && window.ethereum) {
      found.set('legacy', {
        info: { uuid: 'legacy', name: '浏览器钱包', icon: '', rdns: 'legacy' },
        provider: window.ethereum,
      });

      onChange([...found.values()]);
    }
  }, 500);

  return () => {
    window.removeEventListener('eip6963:announceProvider', onAnnounce);
    clearTimeout(fallback);
  };
};

/**
 * 取钱包错误的错误码。viem 会把钱包的错误一层层包起来（合约调用错误 → 交易错误 → 用户拒绝），
 * 所以顺着 cause 往里找；有的钱包还把原始错误放在 data.originalError 里
 */
const errorCode = (err) => {
  for (let e = err, depth = 0; e && depth < 10; e = e.cause, depth += 1) {
    const code = e.code ?? e.data?.originalError?.code;
    if (code !== undefined) return code;
  }

  return undefined;
};

/** 让钱包切到我们的链；钱包里还没有这条链（错误码 4902）就先添加再切 */
export const ensureChain = async (provider) => {
  try {
    await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: CHAIN_ID_HEX }] });
  } catch (err) {
    if (errorCode(err) !== 4902) throw err;

    await provider.request({
      method: 'wallet_addEthereumChain',
      params: [{
        chainId: CHAIN_ID_HEX,
        chainName: L1_CHAIN_NAME,
        nativeCurrency: { name: '02', symbol: '02', decimals: 18 },
        rpcUrls: [L1_RPC_URL],
      }],
    });

    await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: CHAIN_ID_HEX }] });
  }
};

/** 把钱包返回的错误翻成中文提示（拒绝、已有待处理请求等），其它情况用原始信息 */
export const walletErrorMessage = (err) => {
  const code = errorCode(err);
  if (code === 4001) return '你在钱包里拒绝了这次请求';
  if (code === -32002) return '钱包里已经有一个待处理的请求，请先打开钱包处理';
  if (code === 4100) return '钱包还没有授权这个网页，请先连接钱包';
  return err?.shortMessage || err?.message || String(err);
};
