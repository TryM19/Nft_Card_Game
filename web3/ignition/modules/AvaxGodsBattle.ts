import { buildModule } from '@nomicfoundation/hardhat-ignition/modules';

//* 对战改造第 5 步：卡牌合约 v2（AvaxGodsCardsV2）、对战合约（CardBattle）、规则合约 v1（BattleRulesV1）的部署模块，
//* 和旧的 AvaxGodsCards.ts（卡牌合约 v1）互不影响。
//* 顺序：卡牌合约 v2 → 对战合约（记下卡牌合约）→ 规则合约（记下卡牌合约、对战合约）
//*   → battle.setRules(规则合约) → cards.setBattleContract(对战合约)，和 scripts/local-l1-setup.mjs 一样。
//* 卡牌合约 v2 的管理员（owner）就是部署账户（第 0 个账户），后两步也要它来发；对战、规则合约的管理员跟着卡牌合约的 owner 走。
//* 部署时一定要写 --deployment-id：本机模拟链和真链的 chainId 一样，默认的 chain-20261017 文件夹里是 v1 的部署记录：
//*   npx hardhat ignition deploy ignition/modules/AvaxGodsBattle.ts --network cardsL1 --deployment-id cardsL1-v2

/** 部署模块：按顺序部署三个合约、互相登记，返回三个合约实例 */
export default buildModule('AvaxGodsBattleModule', (m) => {
  const admin = m.getAccount(0);

  const cards = m.contract('AvaxGodsCardsV2', [admin]);
  const battle = m.contract('CardBattle', [cards]);
  const rules = m.contract('BattleRulesV1', [cards, battle]);

  const setRules = m.call(battle, 'setRules', [rules]);
  //* after：等 setRules 发完再登记对战合约，交易顺序固定（不加的话 Ignition 可能和部署规则合约同时发）
  m.call(cards, 'setBattleContract', [battle], { after: [setRules] });

  return { cards, battle, rules };
});
