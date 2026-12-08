# 首次上传 GitHub

以下以 Windows PowerShell 为例。仓库根目录是 `D:\nft_card_game`。游戏需要的贴图、模型文件和音频已放入发布范围。

1. 登录 GitHub，打开[新建仓库](https://github.com/new)，填写仓库名（示例为 `nft_card_game`），选择 Public 或 Private。首次推送到**空仓库**，创建时跳过 README、.gitignore 和 License 模板。
2. 在本机打开 PowerShell，进入项目。首次提交前设置本仓库的署名，邮箱可使用 GitHub 设置页提供的 noreply 地址。将下面的姓名和邮箱替换为自己的信息。

```powershell
cd D:\nft_card_game
git config user.name "你的 GitHub 用户名"
git config user.email "你的 GitHub 提交邮箱"
git status --short
git add --all
git diff --cached --stat
git commit -m "Initial release of NFT card game"
```

3. 在 GitHub 的仓库页复制 HTTPS 地址，替换下一条命令中的示例地址。当前项目已初始化为 `main`。

```powershell
git remote add origin https://github.com/YOUR_NAME/nft_card_game.git
git push -u origin main
```

按照 Git 弹出的浏览器登录提示完成授权。若已添加过 `origin`，先用 `git remote -v` 核对。地址正确时直接推送，地址填错时使用 `git remote set-url origin 正确的HTTPS地址` 修正。推送完成后刷新 GitHub，首页应显示游戏说明、`client/`、`training-server/` 和 `web3/`。私有仓库需在 **Settings → Collaborators** 邀请对方，并等对方接受邀请。

4. 把仓库 HTTPS 地址发给对方。对方在目标父目录运行下面四条命令。

```sh
git clone https://github.com/YOUR_NAME/nft_card_game.git
cd nft_card_game
npm run setup:training
npm start
```

打开 [仙山训练场](http://127.0.0.1:5175/training)。若仓库名和示例不同，把第二行的目录名一并修改。以后更新可在该目录执行 `git pull --ff-only`，停止旧进程后重新运行 `npm run setup:training` 和 `npm start`。

真实 `.env`、钱包密钥、本地数据库、备份、依赖目录及实验性预览已由忽略规则排除。首次发布使用普通 Git 即可。GitHub 官方说明见[推送现有本地项目](https://docs.github.com/en/migrations/importing-source-code/using-the-command-line-to-import-source-code/adding-locally-hosted-code-to-github)。
