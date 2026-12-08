/**
 * 训练服务入口（训练场第 1 步，11-06）：npm run dev（改代码自动重启）/ npm start
 */
import { createApp } from './app.js';
import { createChainReader } from './chain/reader.js';
import { loadConfig } from './config.js';
import { createTrainingMatches } from './training/matches.js';

const SWEEP_MS = 60 * 1000; // 每分钟清一次打完 30 分钟以上的训练局

const config = loadConfig();

const reader = createChainReader({
  rpcUrl: config.rpcUrl,
  chainId: config.chainId,
  cardsAddress: config.cardsAddress,
  cacheMs: config.configCacheMs,
});

const matches = createTrainingMatches({ reader });

// 定时清掉打完很久的训练局（unref：不让这个定时器挡住进程退出）
setInterval(() => matches.sweep(), SWEEP_MS).unref();

// 开始监听端口；启动后打印配置，再读一次链上的情况（读不到不影响启动，只是开不了训练局）
createApp({ config, reader, matches }).listen(config.port, () => {
  console.log(`训练服务已启动：http://localhost:${config.port}`);
  console.log(`  允许跨域 CORS_ORIGINS = ${config.corsOrigins.join(', ')}`);
  console.log(`  读链 RPC_URL          = ${config.rpcUrl}（chainId ${config.chainId}）`);
  console.log(`  卡牌合约 CARDS_ADDRESS = ${config.cardsAddress}`);

  reader.getSnapshot().then(
    (snapshot) => console.log(
      `  链上：规则合约 v${snapshot.rules.rulesVersion} ${snapshot.rules.address}（配置版本 ${snapshot.rules.configVersion}），`
      + `卡种 ${snapshot.catalog.cardTypeList.length} 个，连续超时 ${snapshot.timeoutLimit} 回合判负`,
    ),
    (err) => console.warn(`  ⚠️ 读不到链上的卡种和规则：${err.shortMessage ?? err.message}`),
  );
});
