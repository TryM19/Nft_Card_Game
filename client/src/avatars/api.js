/**
 * 玩家选的小人存在资源服务里（前端美化 2.2，11-03）：asset-server/src/routes/avatars.js。
 * 读：GET /api/avatars/:address，对战页用来显示双方的小人；没存过就按地址算一款（fallbackAvatarFor）。
 * 存：钱包先签名一段文字（不花手续费），再 POST /api/avatars，资源服务验证签名后保存，别人改不了你的小人。
 * 资源服务地址和资源清单一样，来自 VITE_ASSET_API_URL。
 */
import { useEffect, useState } from 'react';
import { getAddress } from 'viem';

import { ASSET_API_URL } from '../assets/assetStore';
import { AVATARS, fallbackAvatarFor } from './catalog';

/**
 * 要签名的文字：address 是校验和格式的地址，avatar 是小人编号，signedAt 是签名时间（毫秒）。
 * 和资源服务 asset-server/src/avatars.js 的 avatarMessage 一模一样，两边要一起改
 */
export const avatarMessage = ({ address, avatar, signedAt }) => [
  'NFT 卡牌对战：保存我选的小人',
  `地址：${address}`,
  `小人：${avatar}`,
  `时间：${new Date(signedAt).toISOString()}`,
].join('\n');

/** 读某个地址存的小人编号；没存过、资源服务连不上、存的那款这个前端没有时返回 null */
export const loadAvatarChoice = async (address) => {
  if (!ASSET_API_URL || !address) return null;

  try {
    const res = await fetch(`${ASSET_API_URL}/api/avatars/${address}`);
    if (!res.ok) return null;
    const { avatar } = await res.json();
    return AVATARS.some((item) => item.id === avatar) ? avatar : null;
  } catch {
    return null;
  }
};

/**
 * 保存自己选的小人：先让钱包签名，再交给资源服务验证保存。
 * signMessage(message) 由调用的地方给（比如 walletClient.signMessage({ account, message })），返回签名。
 * 成功返回 { address, avatar, signedAt }；失败抛出 Error，message 是中文原因（钱包里点了拒绝时是钱包的错误）
 */
export const saveAvatarChoice = async ({ address, avatar, signMessage }) => {
  if (!ASSET_API_URL) throw new Error('游戏没有配置资源服务地址，存不了小人');
  const checksum = getAddress(address);
  const signedAt = Date.now();
  const signature = await signMessage(avatarMessage({ address: checksum, avatar, signedAt }));

  let res;

  try {
    res = await fetch(`${ASSET_API_URL}/api/avatars`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address: checksum, avatar, signedAt, signature }),
    });
  } catch (err) {
    throw new Error(`连不上资源服务（${ASSET_API_URL}）：${err.message}`);
  }

  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `保存失败（HTTP ${res.status}）`);
  return body;
};

/**
 * 一个地址该用哪款小人（对战页用）：先按地址算一款马上显示，读到资源服务里存的选择后换成它；
 * 读不到时一直用算出来的。address 为空时也返回一款（不会用到）
 */
export const useAvatarChoice = (address) => {
  const [saved, setSaved] = useState(null);

  useEffect(() => {
    setSaved(null);
    if (!address) return undefined;
    // 换了地址或者页面关了以后才回来的结果不要
    let stale = false;

    loadAvatarChoice(address).then((avatar) => {
      if (!stale) setSaved(avatar);
    });

    return () => { stale = true; };
  }, [address]);

  return saved ?? fallbackAvatarFor(address ?? '');
};
