/** 仙山技能实战审核。仅在本机 5175 使用归档规则，训练 API、NPC、计时器和结算直接复用游戏服务。 */
import { defineConfig, mergeConfig } from 'vite';
import baseConfig from '../vite.config.js';

/** 让 Node 从训练服务自己的目录解析 Express 及其依赖。 */
const loadTrainingModule = (path) => import(new URL(path, import.meta.url).href);

/** 在独立端口组装快照训练场，普通开发配置和生产构建都不会载入。 */
export default defineConfig(async () => {
  const [{ createApp }, { CARD_TYPES, RULES }] = await Promise.all([
    loadTrainingModule('../../training-server/src/app.js'),
    loadTrainingModule('../../training-server/test/rulesFixture.js'),
  ]);
  const cards = Object.values(CARD_TYPES);
  const catalog = {
    cardTypes: CARD_TYPES,
    cardTypeList: cards,
    elements: { 1: '火', 2: '金', 3: '木', 4: '水', 5: '土' },
    skills: Object.fromEntries(cards.map((card) => {
      const id = card.skills[0].skillId;
      return [id, { id, name: id === 1 ? '点火' : card.name, description: '' }];
    })),
  };
  const snapshot = { catalog, rules: RULES, timeoutLimit: 3, loadedAt: Date.now() };
  const reader = { getSnapshot: async () => snapshot };

  return mergeConfig(baseConfig, {
    server: { host: '127.0.0.1', port: 5175, strictPort: true },
    define: {
      __SKILL_REVIEW_CATALOG__: JSON.stringify(catalog),
      'import.meta.env.VITE_TRAINING_API_URL': JSON.stringify('/__training'),
      'import.meta.env.VITE_ASSET_API_URL': JSON.stringify(''),
    },
    plugins: [{
      name: 'local-skill-training',
      apply: 'serve',
      /** 挂载正式训练接口，让选牌和对局地址在刷新时也能回到同一个前端入口。 */
      configureServer(server) {
        const app = createApp({ config: { corsOrigins: false }, reader });
        server.middlewares.use('/__training', app);
        server.middlewares.use((req, res, next) => {
          if (req.method === 'GET' && req.headers.accept?.includes('text/html')) {
            req.url = '/dev/skill-training.html';
          }
          next();
        });
      },
    }],
  });
});
