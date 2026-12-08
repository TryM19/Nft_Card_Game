/**
 * 读取配置。所有配置都来自环境变量（npm 脚本会自动加载 .env），这里只负责给默认值。
 * 写成函数而不是直接导出对象，是为了测试时能传入自己的配置。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// asset-server/ 目录，相对路径都以它为基准
export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * 从环境变量读出配置并补上默认值：端口、对外地址、允许跨域的前端、管理员令牌、数据目录、上传目录、导入脚本读的前端资源目录、IPFS 节点地址，
 * 以及水龙头（对战改造第 4 步：私钥、链的 RPC 和 chainId、每次领多少、余额低于多少才能领）
 */
export const loadConfig = (env = process.env) => {
  const port = Number(env.PORT ?? 4000);

  return {
    port,
    publicBaseUrl: (env.PUBLIC_BASE_URL || `http://localhost:${port}`).replace(/\/+$/, ''),
    corsOrigins: (env.CORS_ORIGINS ?? 'http://localhost:5173,http://localhost:5174,http://localhost:5180')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    adminToken: env.ADMIN_TOKEN ?? '',
    dataDir: path.resolve(ROOT_DIR, env.DATA_DIR || 'data'),
    uploadDir: path.resolve(ROOT_DIR, env.UPLOAD_DIR || 'uploads'),
    clientAssetsDir: path.resolve(ROOT_DIR, env.CLIENT_ASSETS_DIR || '../client/src/assets'),
    // Kubo 的管理接口（RPC）。本机开发默认连 docker-compose 里 ipfs 服务映射出来的 127.0.0.1:5001
    ipfsApiUrl: (env.IPFS_API_URL || 'http://127.0.0.1:5001').replace(/\/+$/, ''),
    // 水龙头：没设私钥就关闭。RPC 默认是本机节点上的 02CardPlayTestChain；数量的单位是「个 02」
    faucetPrivateKey: env.FAUCET_PRIVATE_KEY ?? '',
    faucetRpcUrl: (env.FAUCET_RPC_URL || 'http://127.0.0.1:9650/ext/bc/4AvstMu2f8w7WM3LuUdjH5H1KiCQThVtaTJXEF1Mjn51zRan2/rpc').replace(/\/+$/, ''),
    faucetChainId: Number(env.FAUCET_CHAIN_ID || 20261017),
    faucetAmount: env.FAUCET_AMOUNT || '5', // 11-03 用户定：每次领 5 个（原来 0.1）
    faucetMinBalance: env.FAUCET_MIN_BALANCE || '0.02',
  };
};
