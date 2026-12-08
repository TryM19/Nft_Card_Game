import { buildModule } from '@nomicfoundation/hardhat-ignition/modules';

//* 卡牌 NFT 合约（AvaxGodsCards）的部署模块，和旧的 AvaxGods.ts 互不影响。
//* 构造参数 admin 是管理员（合约里叫 owner）：只有它能建卡种、铸造、开关转让。
//* 默认是部署账户（第 0 个账户）。要交给别的地址（比如硬件钱包），部署时用 --parameters 覆盖：
//*   hardhat ignition deploy ignition/modules/AvaxGodsCards.ts --network <网络> --parameters ./params.json
//*   params.json：{ "AvaxGodsCardsModule": { "admin": "0x..." } }
//* 部署后玩家之间的转让默认关闭，管理员调用 setTransfersEnabled(true) 才打开。

/** 部署模块：读取 admin 参数（默认第 0 个账户），部署 AvaxGodsCards，返回合约实例 */
export default buildModule('AvaxGodsCardsModule', (m) => {
  const admin = m.getParameter('admin', m.getAccount(0));

  const cards = m.contract('AvaxGodsCards', [admin]);

  return { cards };
});
