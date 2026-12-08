/**
 * 读取配置（训练场第 1 步，11-06）。所有配置都来自环境变量（npm 脚本会自动加载 .env），这里只负责给默认值。
 * 写成函数而不是直接导出对象，是为了测试时能传入自己的配置。
 */

// 本机节点上的 02CardPlayTestChain（和游戏、后台、资源服务的默认值一样）
const DEFAULT_RPC_URL = 'http://127.0.0.1:9650/ext/bc/4AvstMu2f8w7WM3LuUdjH5H1KiCQThVtaTJXEF1Mjn51zRan2/rpc';

// 真链上的卡牌合约 v2（对战改造第 5 步部署的）
const DEFAULT_CARDS_ADDRESS = '0x510d224f9D2496d82a82b98a7973A8F028f581A5';

// 默认允许跨域的前端：开发版游戏 5173、本机测试版游戏 5182、Docker 里的游戏 8080
const DEFAULT_CORS_ORIGINS = 'http://localhost:5173,http://localhost:5182,http://localhost:8080';

/**
 * 从环境变量读出配置并补上默认值：端口、允许跨域的前端、读哪条链（RPC、chainId）、卡牌合约地址、
 * 链上配置缓存多久（毫秒）
 */
export const loadConfig = (env = process.env) => ({
  port: Number(env.PORT ?? 4100),
  corsOrigins: (env.CORS_ORIGINS ?? DEFAULT_CORS_ORIGINS)
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  rpcUrl: (env.RPC_URL || DEFAULT_RPC_URL).replace(/\/+$/, ''),
  chainId: Number(env.CHAIN_ID || 20261017),
  cardsAddress: env.CARDS_ADDRESS || DEFAULT_CARDS_ADDRESS,
  configCacheMs: Number(env.CONFIG_CACHE_MS || 60_000),
});
