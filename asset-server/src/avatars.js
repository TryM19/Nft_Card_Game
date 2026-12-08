/**
 * 玩家选的小人（前端美化 2.2，11-03）：玩家用钱包签名一段文字（不花手续费），资源服务验证签名后按地址保存，
 * 别人改不了你的小人；对手在对战页读这个选择。
 * - 签名的文字由 avatarMessage 拼出来；游戏前端 client/src/avatars/api.js 里有一份一样的，两边要一起改。
 * - 签名时间 signedAt（毫秒）：比服务器时间早 10 分钟以上、晚 5 分钟以上的不收；
 *   不比上次保存的新也不收，免得别人拿你以前的签名把选择改回去。
 * - 小人编号只查格式（小写字母、数字、横线）。有哪几款由游戏前端定，前端不认识的编号就按地址算一款。
 */
import { getAddress, isAddress, isHex, verifyMessage } from 'viem';

// 小人编号的格式（游戏前端 client/src/avatars/catalog.js 里的 ember、bubble…）
const AVATAR_ID = /^[a-z0-9-]{1,32}$/;
// 签名时间最多比服务器时间早多少、晚多少（毫秒）
const MAX_AGE_MS = 10 * 60 * 1000;
const MAX_AHEAD_MS = 5 * 60 * 1000;

/** 小人接口出错时抛这个：status 是 HTTP 状态码，错误处理中间件按它返回 */
export class AvatarError extends Error {
  // message 返回给前端；status 是 HTTP 状态码
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/** 要签名的文字：address 是校验和格式的地址，avatar 是小人编号，signedAt 是签名时间（毫秒） */
export const avatarMessage = ({ address, avatar, signedAt }) => [
  'NFT 卡牌对战：保存我选的小人',
  `地址：${address}`,
  `小人：${avatar}`,
  `时间：${new Date(signedAt).toISOString()}`,
].join('\n');

/** 检查钱包地址（全小写也行），返回校验和格式；不对就抛 400 */
const checkAddress = (address) => {
  if (typeof address !== 'string' || !isAddress(address, { strict: false })) {
    throw new AvatarError('钱包地址不对', 400);
  }

  return getAddress(address);
};

/** 小人选择的读和存；repo 是 createRepo 返回的对象（用它的 avatars） */
export const createAvatars = ({ repo }) => ({
  // 读一个地址存的小人：{ address, avatar }，没存过时 avatar 是 null
  get: (address) => {
    const checksum = checkAddress(address);
    return { address: checksum, avatar: repo.avatars.get(checksum)?.avatar ?? null };
  },

  // 验证签名后保存，返回 { address, avatar, signedAt }
  save: async ({ address, avatar, signedAt, signature } = {}) => {
    const checksum = checkAddress(address);

    if (typeof avatar !== 'string' || !AVATAR_ID.test(avatar)) {
      throw new AvatarError('小人编号不对', 400);
    }

    if (!Number.isSafeInteger(signedAt)) {
      throw new AvatarError('签名时间不对', 400);
    }

    const current = Date.now();

    if (signedAt < current - MAX_AGE_MS || signedAt > current + MAX_AHEAD_MS) {
      throw new AvatarError('签名过期了（或者电脑的时间不准），请重新保存', 400);
    }

    if (typeof signature !== 'string' || !isHex(signature)) {
      throw new AvatarError('签名格式不对', 400);
    }

    // 签名坏了 verifyMessage 会抛错，当成对不上
    const message = avatarMessage({ address: checksum, avatar, signedAt });
    const valid = await verifyMessage({ address: checksum, message, signature }).catch(() => false);

    if (!valid) {
      throw new AvatarError('签名和钱包地址对不上', 403);
    }

    const saved = repo.avatars.get(checksum);

    if (saved && saved.signedAt >= signedAt) {
      throw new AvatarError('已经保存过更新的选择，请重新保存', 409);
    }

    repo.avatars.set({ address: checksum, avatar, signedAt });
    return { address: checksum, avatar, signedAt };
  },
});
