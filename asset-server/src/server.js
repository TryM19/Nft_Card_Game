/**
 * 资源服务入口：npm run dev（改代码自动重启）/ npm start
 */
import { createApp } from './app.js';
import { attachBattleRelay, RELAY_PATH } from './battleRelay.js';
import { loadConfig } from './config.js';
import { createRepo, openDb } from './db.js';
import { createChainClient, createFaucet } from './faucet.js';
import { createIpfsClient } from './ipfs.js';
import { createLocalStorage } from './storage.js';

const config = loadConfig();
const repo = createRepo(openDb(config.dataDir));
const storage = createLocalStorage(config.uploadDir);
const ipfs = createIpfsClient(config.ipfsApiUrl);

/** 按配置创建水龙头（对战改造第 4 步）：没设私钥或私钥不对时返回关闭的水龙头，problem 写明原因（启动时打印） */
const setupFaucet = () => {
  // 关闭的水龙头，带上原因
  const off = (problem) => ({ faucet: createFaucet({ chain: null }), problem });
  if (!config.faucetPrivateKey) return off('没有设置 FAUCET_PRIVATE_KEY，水龙头关闭（游戏里领不了 02）');
  let chain;

  try {
    chain = createChainClient({
      rpcUrl: config.faucetRpcUrl,
      chainId: config.faucetChainId,
      privateKey: config.faucetPrivateKey,
    });
  } catch (err) {
    return off(`FAUCET_PRIVATE_KEY 不是合法的私钥（${err.shortMessage || err.message}），水龙头关闭`);
  }

  return {
    faucet: createFaucet({ chain, amount: config.faucetAmount, minBalance: config.faucetMinBalance }),
    problem: '',
  };
};

const { faucet, problem: faucetProblem } = setupFaucet();

// 开始监听端口；启动后打印配置，并提醒没设令牌、数据库是空的、IPFS 节点连不上、水龙头没开这几种情况
const server = createApp({ config, repo, storage, ipfs, faucet }).listen(config.port, () => {
  console.log(`资源服务已启动：http://localhost:${config.port}`);
  console.log(`  小人走动中转              = ws://localhost:${config.port}${RELAY_PATH}`);
  console.log(`  对外地址 PUBLIC_BASE_URL = ${config.publicBaseUrl}`);
  console.log(`  允许跨域 CORS_ORIGINS    = ${config.corsOrigins.join(', ')}`);
  console.log(`  IPFS 节点 IPFS_API_URL   = ${config.ipfsApiUrl}`);
  if (!config.adminToken) console.warn('  ⚠️ 没有设置 ADMIN_TOKEN，管理接口会拒绝所有请求');
  if (repo.cards.count() === 0) console.warn('  ⚠️ 数据库是空的，先运行 npm run seed 导入游戏现有资源');

  // IPFS 节点连不上不影响其它接口，只是上传卡面、生成元数据、/ipfs 会失败
  ipfs.version().then(
    (version) => console.log(`  IPFS 节点已连上（Kubo ${version}）`),
    (err) => console.warn(`  ⚠️ ${err.message}。先启动：docker compose up -d ipfs`),
  );

  // 水龙头：打印地址和余额（连不上链时余额读不到，不影响其它接口）
  if (faucetProblem) {
    console.warn(`  ⚠️ ${faucetProblem}`);
  } else {
    faucet.info().then((info) => console.log(
      `  水龙头 ${info.address}（${config.faucetRpcUrl}）余额 ${info.balance ?? '读不到，链连不上？'}，`
      + `每次领 ${info.amount}，余额低于 ${info.minBalance} 才能领`,
    ));
  }
});

// 战斗页小人走动的 WebSocket 中转挂在同一个端口上（前端美化第 3 步）
attachBattleRelay(server, { corsOrigins: config.corsOrigins });
