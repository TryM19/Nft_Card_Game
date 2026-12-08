import { buildModule } from '@nomicfoundation/hardhat-ignition/modules';

//* 基础卡牌第 8 步（11-05）：部署规则合约 v3（BattleRulesV3），记下现有的卡牌合约 v2 和对战合约（真链上的地址是默认参数）。
//* 这个模块只部署一笔，不切换：搬 v2 的配置、建五张基础卡、配效果、往卡池投放、对战合约 setRules 由 scripts/l1-basic-cards.mjs 做。
//* 部署时一定要写 --deployment-id（本机模拟链和真链 chainId 一样，默认的部署记录会混在一起），确认提示用管道送 y：
//*   echo y | npx hardhat ignition deploy ignition/modules/BattleRulesV3.ts --network cardsL1 --deployment-id cardsL1-rules-v3
//* 本机演练时用 --parameters 传本机的卡牌合约、对战合约地址（JSON：{ "BattleRulesV3Module": { "cards": "0x…", "battle": "0x…" } }）

/** 部署模块：部署规则合约 v3，返回合约实例 */
export default buildModule('BattleRulesV3Module', (m) => {
  const cards = m.getParameter('cards', '0x510d224f9D2496d82a82b98a7973A8F028f581A5');
  const battle = m.getParameter('battle', '0x534bee67a86C9206a8F6676cc67A0563788d91ed');

  const rules = m.contract('BattleRulesV3', [cards, battle]);

  return { rules };
});
