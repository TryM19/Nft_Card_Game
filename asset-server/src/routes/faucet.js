/**
 * 水龙头接口（对战改造第 4 步）：游戏前端用来领 02，不需要令牌。
 *   GET  /api/faucet           → { enabled, address, balance, amount, minBalance }（没开时只有 enabled: false）
 *   POST /api/faucet { address } → { address, amount, txHash }
 * 规则和错误码见 src/faucet.js。
 */
import express, { Router } from 'express';

/** 创建水龙头接口路由 */
export const faucetRouter = ({ faucet }) => {
  const router = Router();

  // GET /api/faucet：水龙头的状态，游戏的入场引导用来显示每次领多少、水龙头有没有开
  router.get('/', async (req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.json(await faucet.info());
  });

  // POST /api/faucet：给 body.address 转一次 02；地址不对、余额还够、水龙头没钱时由统一错误处理返回原因
  router.post('/', express.json({ limit: '1kb' }), async (req, res) => {
    res.json(await faucet.claim(req.body?.address));
  });

  return router;
};
