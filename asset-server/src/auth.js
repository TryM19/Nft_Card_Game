/**
 * 管理接口鉴权：请求头 Authorization: Bearer <ADMIN_TOKEN>。
 * 服务端没配置令牌时一律拒绝（宁可关掉，也不能裸奔）。
 */
import crypto from 'node:crypto';

/** 算出文本的 SHA-256 摘要（Buffer），把令牌变成等长后再比较 */
const sha256 = (text) => crypto.createHash('sha256').update(text).digest();

/** 生成管理接口的鉴权中间件：服务端没配置令牌返回 503，令牌不对返回 401，对了才放行 */
export const requireAdmin = (adminToken) => (req, res, next) => {
  if (!adminToken) {
    return res.status(503).json({ error: '服务端没有配置 ADMIN_TOKEN，管理接口已关闭' });
  }

  const given = (req.get('authorization') ?? '').replace(/^Bearer\s+/i, '');

  // 先哈希成等长再比较，timingSafeEqual 要求长度一致，也避免按长度泄露信息
  if (!crypto.timingSafeEqual(sha256(given), sha256(adminToken))) {
    return res.status(401).json({ error: '令牌无效，请重新登录' });
  }

  return next();
};
