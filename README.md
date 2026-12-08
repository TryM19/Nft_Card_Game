# 仙山 NFT 卡牌对战

在仙山棋盘上组八张牌，与 NPC 训练或连接钱包对战。仓库包含游戏、管理后台、资源服务、训练服务、Solidity 合约，以及运行游戏使用的美术和声音。

## 克隆后先玩一局

安装 Git 和 **Node.js 22.13 或更高的 22.x 版本**。在 GitHub 仓库点 **Code → HTTPS**，复制地址，替换下面第一行的示例地址。

```sh
git clone https://github.com/YOUR_NAME/nft_card_game.git
cd nft_card_game
npm run setup:training
npm start
```

打开 [仙山训练场](http://127.0.0.1:5175/training)，选满 8 张牌，选对手，点 **开始训练**。这个入口使用仓库内的六张卡和 v3 规则快照，可直接使用访客身份。首次安装需要联网获取 npm 依赖。Windows 的 PowerShell 若拦截 `npm.ps1`，把命令中的 `npm` 写成 `npm.cmd`。

按 **Ctrl+C** 停止。下次进入项目目录执行 `npm start` 即可。若 5175 已被其他程序占用，可运行 `npm --prefix client run training -- --port 5176`，并在浏览器使用相应端口。

## 完整本地游戏

安装并启动 Docker Desktop（Linux 容器），或安装 Docker Engine 与 Compose **2.24.4+**。保留上面的 Node.js，在仓库根目录运行：

```sh
npm run local:up
```

首次会构建镜像、启动本机 Hardhat 测试链、部署合约、生成卡池、向 IPFS 写入卡面并导入资源库。等待终端打印游戏和后台地址后打开 [游戏](http://127.0.0.1:18080) 或 [管理后台](http://127.0.0.1:18081)。钱包使用本地网络 **31337**，RPC 为 `http://127.0.0.1:18546`。后台登录令牌在首次启动生成的 `.env.game-local` 的 `ADMIN_TOKEN` 一行。

完整演示链保存在内存中。停止或重建链容器会重置钱包测试余额、链上持牌和对局。资源库和 IPFS 使用独立的 Docker 卷。查看日志用 `npm run local:logs`，停止整套演示用 `npm run local:down`。

需要使用已有的 Avalanche L1，参阅[接入已有链](docs/deployment.md)。项目维护者首次发布，参阅[上传 GitHub](docs/github.md)。
