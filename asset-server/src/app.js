/**
 * 组装 Express 应用。写成工厂函数，server.js 和测试各自传入配置、数据库、存储。
 */
import cors from 'cors';
import express from 'express';
import multer from 'multer';

import { requireAdmin } from './auth.js';
import { createAvatars } from './avatars.js';
import { createFaucet } from './faucet.js';
import { adminRouter, MAX_FILE_SIZE } from './routes/admin.js';
import { avatarsRouter } from './routes/avatars.js';
import { cardFacesAdminRouter } from './routes/cardFaces.js';
import { faucetRouter } from './routes/faucet.js';
import { ipfsAdminRouter, ipfsPublicRouter } from './routes/ipfs.js';
import { publicRouter } from './routes/public.js';

/**
 * 创建并配置 Express 应用：跨域、/files 静态文件、/ipfs 内容、健康检查、管理接口（带令牌）、水龙头、小人选择、公共接口、404 和统一错误处理。
 * faucet 不传时水龙头是关闭的（对战改造第 4 步加）；小人选择是前端美化 2.2（11-03）加的；替换卡面是基础卡牌第 3 步（11-04）加的
 */
export const createApp = ({ config, repo, storage, ipfs, faucet = createFaucet({ chain: null }) }) => {
  const app = express();
  app.disable('x-powered-by');

  // 存储里的文件名 → 浏览器能访问的完整地址（PUBLIC_BASE_URL/files/文件名）
  const fileUrl = (file) => `${config.publicBaseUrl}/files/${file}`;
  // IPFS 的 CID → 浏览器能访问的地址（PUBLIC_BASE_URL/ipfs/CID）
  const ipfsUrl = (cid) => `${config.publicBaseUrl}/ipfs/${cid}`;

  // 只允许配置里的前端地址跨域访问
  app.use(cors({ origin: config.corsOrigins }));

  // 上传的文件：内容哈希命名，可以强缓存一年。
  // CSP 禁掉脚本：就算有人上传了带脚本的 SVG，直接打开也不会执行
  app.use('/files', express.static(storage.dir, {
    immutable: true,
    maxAge: '365d',
    fallthrough: false,
    setHeaders: (res) => {
      res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
      res.set('X-Content-Type-Options', 'nosniff');
    },
  }));

  // IPFS 上的卡面和元数据：只放行本服务上传过的、或 pin 在我们 IPFS 节点上的 CID（链改造阶段 C、E）
  app.use('/ipfs', ipfsPublicRouter({ repo, ipfs }));

  // 健康检查：部署后用来确认服务活着
  app.get('/api/health', (req, res) => res.json({ ok: true }));
  // IPFS 管理接口：上传卡面、生成元数据（要令牌）。挂在 /api/admin 前面，免得先走一遍 adminRouter
  app.use('/api/admin/ipfs', requireAdmin(config.adminToken), ipfsAdminRouter({ repo, ipfs, ipfsUrl }));
  // 替换卡面（要令牌）：链上卡种上链后卡面换不了，在这里给它换一张游戏里显示的图。同样挂在 /api/admin 前面
  app.use('/api/admin/card-faces', requireAdmin(config.adminToken), cardFacesAdminRouter({ repo, storage, fileUrl }));
  // 管理接口：先校验令牌，再交给 adminRouter
  app.use('/api/admin', requireAdmin(config.adminToken), adminRouter({ repo, storage, fileUrl }));
  // 水龙头：游戏前端领 02，不需要令牌（对战改造第 4 步）
  app.use('/api/faucet', faucetRouter({ faucet }));
  // 玩家选的小人：读不需要令牌，存要钱包签名（前端美化 2.2，11-03）
  app.use('/api/avatars', avatarsRouter({ avatars: createAvatars({ repo }) }));
  // 公共接口：资源清单，不需要令牌
  app.use('/api', publicRouter({ repo, fileUrl }));

  // 上面都没匹配到的路径一律返回 404
  app.use((req, res) => res.status(404).json({ error: '接口不存在' }));

  // Express 5 会把路由里抛出的错误（包括 async）都交到这里
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof multer.MulterError) {
      const message = err.code === 'LIMIT_FILE_SIZE'
        ? `文件太大，上限 ${MAX_FILE_SIZE / 1024 / 1024}MB`
        : `上传失败：${err.message}`;

      return res.status(400).json({ error: message });
    }

    // express.json 解析失败（不是合法的 JSON）
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: '请求内容不是合法的 JSON' });
    }

    const status = err.status ?? err.statusCode ?? 500;
    if (status >= 500) console.error(err);
    return res.status(status).json({ error: status === 404 ? '文件不存在' : err.message });
  });

  return app;
};
