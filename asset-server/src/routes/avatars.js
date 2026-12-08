/**
 * 玩家选的小人（前端美化 2.2，11-03），不需要令牌：
 *   GET  /api/avatars/:address                         → { address, avatar }（没存过时 avatar 是 null）
 *   POST /api/avatars { address, avatar, signedAt, signature } → { address, avatar, signedAt }
 * 签名的文字和检查规则见 src/avatars.js。
 */
import express, { Router } from 'express';

/** 创建小人选择接口路由 */
export const avatarsRouter = ({ avatars }) => {
  const router = Router();

  // GET /api/avatars/:address：某个地址选的小人，对战页用来显示双方的小人
  router.get('/:address', (req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.json(avatars.get(req.params.address));
  });

  // POST /api/avatars：保存自己选的小人（要钱包签名）；签名不对、过期时由统一错误处理返回原因
  router.post('/', express.json({ limit: '2kb' }), async (req, res) => {
    res.json(await avatars.save(req.body ?? {}));
  });

  return router;
};
