import { buildModule } from '@nomicfoundation/hardhat-ignition/modules';

//* 五行玩法第 4 步（11-02）：部署规则合约 v2（BattleRulesV2），记下现有的卡牌合约 v2 和对战合约（真链上的地址是默认参数）。
//* 这个模块只部署一笔，不切换：搬点火的效果、加金木水土、填克制表和相生表、对战合约 setRules 由 scripts/l1-rules-v2.mjs 做。
//* 部署时一定要写 --deployment-id（本机模拟链和真链 chainId 一样，默认的部署记录会混在一起）：
//*   npx hardhat ignition deploy ignition/modules/BattleRulesV2.ts --network cardsL1 --deployment-id cardsL1-rules-v2

/** 部署模块：部署规则合约 v2，返回合约实例 */
export default buildModule('BattleRulesV2Module', (m) => {
  const cards = m.getParameter('cards', '0x510d224f9D2496d82a82b98a7973A8F028f581A5');
  const battle = m.getParameter('battle', '0x534bee67a86C9206a8F6676cc67A0563788d91ed');

  const rules = m.contract('BattleRulesV2', [cards, battle]);

  return { rules };
});
