/**
 * 领 02（对战改造第 4 步，用户 10-27 定「游戏里自己领」）：调资源服务的水龙头接口（asset-server/src/routes/faucet.js）。
 * 资源服务地址和资源清单一样，来自 VITE_ASSET_API_URL。
 */
import { ASSET_API_URL } from '../assets/assetStore';

/** 水龙头的状态 { enabled, address, balance, amount, minBalance }；资源服务连不上、没配置水龙头时是 { enabled: false } */
export const getFaucetInfo = async () => {
  if (!ASSET_API_URL) return { enabled: false };

  try {
    const res = await fetch(`${ASSET_API_URL}/api/faucet`);
    if (!res.ok) return { enabled: false };
    return await res.json();
  } catch {
    return { enabled: false };
  }
};

/** 给 address 领一次 02，成功返回 { address, amount, txHash }；失败抛出 Error，message 是资源服务给的中文原因 */
export const claimFaucet = async (address) => {
  if (!ASSET_API_URL) throw new Error('游戏没有配置资源服务地址，领不了 02');
  let res;

  try {
    res = await fetch(`${ASSET_API_URL}/api/faucet`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address }),
    });
  } catch (err) {
    throw new Error(`连不上资源服务（${ASSET_API_URL}）：${err.message}`);
  }

  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `领取失败（HTTP ${res.status}）`);
  return body;
};
