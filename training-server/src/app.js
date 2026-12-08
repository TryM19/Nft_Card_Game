/**
 * 组装 Express 应用（训练场第 1 步，11-06）。写成工厂函数，server.js 和测试各自传入配置和读链的对象。
 *
 * 接口：
 *   GET /api/health          健康检查（不读链，服务活着就是 ok）
 *   GET /api/training/status 链上的情况：规则合约版本、配置版本、卡种数（读不到链时写明原因）
 *   /api/training/...        训练局：预设、开局、读对局、盖牌、认输（第 5 步，见 routes/training.js）
 */
import cors from 'cors';
import express from 'express';

import { trainingRouter } from './routes/training.js';
import { createTrainingMatches } from './training/matches.js';

/** 链上快照的简要情况（status 接口用） */
const summarize = (snapshot) => ({
  ok: true,
  rulesAddress: snapshot.rules.address,
  rulesVersion: snapshot.rules.rulesVersion,
  configVersion: snapshot.rules.configVersion,
  timeoutLimit: snapshot.timeoutLimit,
  cardTypes: snapshot.catalog.cardTypeList.length,
  playableCardTypes: snapshot.catalog.cardTypeList.filter((card) => card.playable).length,
  loadedAt: new Date(snapshot.loadedAt).toISOString(),
});

/**
 * 创建并配置 Express 应用：跨域、JSON、健康检查、链上情况、训练局接口、404 和统一错误处理。
 * matches 是训练局的管理对象（不传就按 reader 新建一个，用真的计时器）
 */
export const createApp = ({ config, reader, matches = createTrainingMatches({ reader }) }) => {
  const app = express();
  app.disable('x-powered-by');

  // 只允许配置里的前端地址跨域访问
  app.use(cors({ origin: config.corsOrigins }));
  app.use(express.json({ limit: '16kb' }));

  // 健康检查：部署后用来确认服务活着
  app.get('/api/health', (req, res) => res.json({ ok: true }));

  // 链上的情况：读不到链、规则合约版本不认识时也返回 200，ok: false 并写明原因（方便看出是哪里的问题）
  app.get('/api/training/status', async (req, res) => {
    try {
      res.json(summarize(await reader.getSnapshot()));
    } catch (err) {
      res.json({ ok: false, error: err.shortMessage ?? err.message });
    }
  });

  // 训练局：预设、开局、读对局、盖牌、认输
  app.use('/api/training', trainingRouter({ reader, matches }));

  // 上面都没匹配到的路径一律返回 404
  app.use((req, res) => res.status(404).json({ error: '接口不存在' }));

  // Express 5 会把路由里抛出的错误（包括 async）都交到这里
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    // express.json 解析失败（不是合法的 JSON）
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: '请求内容不是合法的 JSON' });
    // 请求太大
    if (err.type === 'entity.too.large') return res.status(413).json({ error: '请求内容太大' });

    const status = err.status ?? err.statusCode ?? 500;
    if (status >= 500) console.error(err);
    return res.status(status).json({ error: err.message });
  });

  return app;
};
