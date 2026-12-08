/**
 * 钱包连接的过期时间（三项调整第 2 步，11-03 用户定）：24 小时没在游戏里和链交互，就自动断开连接，要重新点连接。
 *   - 「交互」= 点按钮连上钱包（context 的 connectWallet），或者在游戏里发成功一笔交易（chain/tx.js 的 sendContractTx）；
 *     只签名（保存小人）不算。打开网页时自动恢复的连接也不算，不然刷新一下就续期了
 *   - 每个地址最后一次交互的时间存在浏览器里（localStorage）；换浏览器、清缓存就没了，没了就从下次打开网页开始重新算
 *   - 什么时候查、过期了怎么断开，在 context/index.jsx 里
 */

// 多久没交互就断开（毫秒）
export const WALLET_EXPIRY_MS = 24 * 60 * 60 * 1000;

// 存在浏览器里的键：前缀 + 全小写的地址
const STORAGE_PREFIX = 'avaxgods:walletActiveAt';

/** 一个地址在浏览器里的键（地址统一成全小写：钱包给的是全小写，合约读出来的是校验和格式） */
const keyOf = (address) => `${STORAGE_PREFIX}:${address.toLowerCase()}`;

/** 记下 address 刚刚和链交互过（记现在的时间）；地址是空的、拿不到 localStorage（无痕模式等）就不记 */
export const markWalletActive = (address) => {
  if (!address) return;

  try {
    localStorage.setItem(keyOf(address), String(Date.now()));
  } catch {
    /* 拿不到 localStorage：不记，也就不会因为过期断开 */
  }
};

/** address 最后一次交互的时间（毫秒）；没有记录、读不到时返回 null */
export const walletActiveAt = (address) => {
  try {
    const value = Number(localStorage.getItem(keyOf(address)));
    return value > 0 ? value : null;
  } catch {
    return null;
  }
};

/** address 是不是已经超过 24 小时没交互了（没有记录的不算过期）；now 是现在的时间（毫秒），测试时可以传 */
export const isWalletExpired = (address, now = Date.now()) => {
  const at = walletActiveAt(address);
  return at !== null && now - at > WALLET_EXPIRY_MS;
};
