/**
 * 训练局的接口（训练场第 5 步，11-06），挂在 /api/training 下：
 *   GET  /presets              对手卡组的预设 { presets: [{ id, name, description }] }
 *   POST /matches              开局 { deck, npcPreset, nickname?, avatar?, address? } → 201 { id, token }
 *   GET  /matches/:id          读对局 { match, config, log, serverNow }（样子和游戏前端从链上读出来的一样）
 *   POST /matches/:id/commit   盖牌 { token, round, move } → { ok: true }
 *   POST /matches/:id/forfeit  认输 { token } → { ok: true }
 * 出错时抛 TrainingError，由 app.js 的错误处理按状态码返回 { error }。
 */
import express from 'express';

import { listPresets } from '../training/presets.js';

/** 训练局的路由：reader 读链（预设要用卡种），matches 是 training/matches.js 的管理对象 */
export const trainingRouter = ({ reader, matches }) => {
  const router = express.Router();

  // 对手卡组的预设（按链上能上场的卡种算）
  router.get('/presets', async (req, res) => {
    const { catalog } = await reader.getSnapshot();
    res.json({ presets: listPresets(catalog) });
  });

  // 开局
  router.post('/matches', async (req, res) => {
    res.status(201).json(await matches.create(req.body ?? {}));
  });

  // 读对局
  router.get('/matches/:id', (req, res) => {
    res.json(matches.view(req.params.id));
  });

  // 盖牌
  router.post('/matches/:id/commit', (req, res) => {
    matches.commit(req.params.id, req.body ?? {});
    res.json({ ok: true });
  });

  // 认输
  router.post('/matches/:id/forfeit', (req, res) => {
    matches.forfeit(req.params.id, req.body ?? {});
    res.json({ ok: true });
  });

  return router;
};
