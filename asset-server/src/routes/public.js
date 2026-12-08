/**
 * 公共只读接口：游戏前端启动时读一次资源清单。
 * 返回结构和 client/src/assets/index.js 保持一致：
 *   cards          -> []                              （10-25 起游戏停用旧卡牌，固定返回空数组，游戏退回自己打包的默认卡面；
 *                                                        旧卡牌留在后台「美术资源」页）
 *   battlegrounds  -> [{ id: 'bg-xxx', name, image }]（只含启用的，id 就是战场 key）
 *   ui             -> { logo: url, player01: url, ... }（只含被替换过的槽位）
 *   cardFaces      -> { "卡种编号": url, ... }         （基础卡牌第 3 步，11-04：后台传过替换卡面的链上卡种；
 *                                                        游戏优先显示替换图，其余卡种使用各自的默认卡面）
 */
import { Router } from 'express';

/** 创建公共接口路由（不需要令牌） */
export const publicRouter = ({ repo, fileUrl }) => {
  const router = Router();

  // GET /api/manifest：返回启用的战场、替换过的界面素材和替换卡面（卡牌固定为空），游戏前端启动时读一次
  router.get('/manifest', (req, res) => {
    // 清单要随时反映后台的修改，不能被缓存；文件本身（/files）才是强缓存
    res.set('Cache-Control', 'no-cache');

    res.json({
      cards: [],
      battlegrounds: repo.battlegrounds.list()
        .filter((ground) => ground.enabled)
        .map((ground) => ({ id: ground.key, name: ground.name, image: fileUrl(ground.file) })),
      ui: Object.fromEntries(repo.ui.list().map((item) => [item.key, fileUrl(item.file)])),
      cardFaces: Object.fromEntries(repo.cardFaces.list().map((item) => [item.cardId, fileUrl(item.file)])),
    });
  });

  return router;
};
