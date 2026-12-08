# 接入已有 Avalanche L1

若目的是在新电脑上体验全套功能，先按[仓库首页](../README.md)启动本地游戏。以下步骤用于复用运营方已有的链、合约和 IPFS 内容。

1. 准备 Docker Compose、在线的 EVM RPC、该链的 chain ID、已部署的卡牌合约 v2 和卡池地址。获取原 IPFS 节点的内容或可访问的提供方，链上记录的 CID 才能在新节点读取。历史玩家、NFT 余额和对局由所连接的链提供。
2. 从仓库根目录复制模板。Windows 用 `Copy-Item .env.example .env`，macOS / Linux 用 `cp .env.example .env`。本机已有配置时直接编辑现有文件。生成管理员令牌可用 `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`，将结果保存到 `.env` 的 `ADMIN_TOKEN`。
3. 填写以下配置。只有用于浏览器的公开参数会进入前端构建。

| 变量 | 应填内容 |
|---|---|
| `L1_RPC_URL`, `L1_CHAIN_ID`, `L1_CHAIN_NAME` | 玩家的浏览器可访问的 RPC、十进制链 ID、网络名 |
| `CARDS_ADDRESS`, `POOL_ADDRESS` | 同一条链上的卡牌合约、卡池合约地址 |
| `TRAINING_RPC_URL` | 容器内可访问的 RPC。宿主机端口可使用 `host.docker.internal` |
| `ASSET_PUBLIC_URL`, `TRAINING_PUBLIC_URL`, `ADMIN_PUBLIC_URL` | 浏览器访问资源服务、训练服务、后台的地址 |
| `CORS_ORIGINS`, `TRAINING_CORS_ORIGINS` | 前者填游戏和后台的网页来源，后者填游戏来源，多个来源用逗号分隔 |
| `IPFS_DATA_DIR` | 该环境自己的 IPFS 数据目录。模板默认值适合新建节点 |
| `FAUCET_PRIVATE_KEY`, `FAUCET_RPC_URL`, `FAUCET_CHAIN_ID` | 开启水龙头时填写专用账户、容器可访问的 RPC 和链 ID，并给该账户准备测试币。私钥留空会关闭水龙头 |

4. 校验配置、启动并导入初始资源：

```sh
docker compose config --quiet
docker compose up -d --build
docker compose exec -T asset-server node scripts/seed.js
docker compose ps
```

5. 默认本机访问 [游戏](http://localhost:8080)、[管理后台](http://localhost:8081) 和 [训练服务链连接状态](http://localhost:4100/api/training/status)。状态里 `ok: true` 且有可用卡种，表示训练服务已读到规则。跨机器访问时，应在步骤 3 中填实际可访问的地址。改动公开前端变量后重新运行构建命令。停止这套服务用 `docker compose down`。
