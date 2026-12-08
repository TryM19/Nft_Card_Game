import { buildModule } from '@nomicfoundation/hardhat-ignition/modules';

//* 三项调整第 3 步（11-03）：部署卡池合约（CardPool），记下现有的卡牌合约 v2（真链上的地址是默认参数）。
//* 这个模块只部署一笔（卡池在构造函数里自己注册成玩家）；打开转让开关、往卡池里铸造由管理员另外发交易。
//* 部署时一定要写 --deployment-id（本机模拟链和真链 chainId 一样，默认的部署记录会混在一起）：
//*   npx hardhat ignition deploy ignition/modules/CardPool.ts --network cardsL1 --deployment-id cardsL1-card-pool

/** 部署模块：部署卡池合约，返回合约实例 */
export default buildModule('CardPoolModule', (m) => {
  const cards = m.getParameter('cards', '0x510d224f9D2496d82a82b98a7973A8F028f581A5');

  const pool = m.contract('CardPool', [cards]);

  return { pool };
});
