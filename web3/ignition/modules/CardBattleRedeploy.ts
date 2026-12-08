import { buildModule } from '@nomicfoundation/hardhat-ignition/modules';

//* 10-30 出牌时间（盖牌期）从 15 秒改成 30 秒：盖牌期写死在对战合约里（COMMIT_WINDOW），对战合约不可升级，只能部署新版。
//* 规则合约 v1 部署时记死了对战合约的地址（immutable battle），只听那一个对战合约的，所以也要跟着重新部署一份（代码不变）。
//* 卡牌合约 v2 不动：玩家、卡种、NFT 都留着。
//* 这个模块只做三笔：新对战合约（记下现有的卡牌合约）→ 新规则合约（记下卡牌合约、新对战合约）→ battle.setRules(新规则合约)。
//* 搬规则配置、检查旧对战合约没有没打完的对局、cards.setBattleContract(新对战合约) 由 scripts/l1-switch-battle.mjs 做，
//* 那一步做完，游戏和后台才改用新对战合约。
//* 参数 cards：现有卡牌合约 v2 的地址，默认是真链上的 0x510d…81A5。部署账户必须是卡牌合约的管理员（setRules 要它来发）。
//* 部署时一定要写 --deployment-id（理由同 AvaxGodsBattle.ts）：
//*   npx hardhat ignition deploy ignition/modules/CardBattleRedeploy.ts --network cardsL1 --deployment-id cardsL1-battle-30s

/** 部署模块：在现有卡牌合约上部署新的对战合约和规则合约并互相登记，返回两个新合约实例 */
export default buildModule('CardBattleRedeployModule', (m) => {
  const cards = m.contractAt('AvaxGodsCardsV2', m.getParameter('cards', '0x510d224f9D2496d82a82b98a7973A8F028f581A5'));

  const battle = m.contract('CardBattle', [cards]);
  const rules = m.contract('BattleRulesV1', [cards, battle]);

  m.call(battle, 'setRules', [rules]);

  return { battle, rules };
});
