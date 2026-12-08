// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from 'forge-std/Test.sol';
import {console} from 'forge-std/console.sol';

import {AvaxGodsCardsV2} from '../contracts/AvaxGodsCardsV2.sol';
import {BattleRulesV3} from '../contracts/BattleRulesV3.sol';
import {CardBattle} from '../contracts/CardBattle.sol';

/// @dev 规则合约 v3（基础卡牌）的测试。前半是 v2 的全部测试原样搬过来（v3 在 v2 上改，v2 的规则都要照旧，
///      只把版本号的检查改成 3），后半「v3：基础卡牌和三种新效果」是新加的，按 docs/基础卡牌-进度.md 的规则手算。
///      每个数值都手算过，写在注释里。HP、攻击、防御、伤害按万分之一记，注释里写的是页面上的数（ONE = 1）
contract BattleRulesV3Test is Test {
  AvaxGodsCardsV2 cards;
  CardBattle battle;
  BattleRulesV3 rules;

  address admin = makeAddr('admin');
  address alice = makeAddr('alice'); // 玩家 0（开房）
  address bob = makeAddr('bob'); // 玩家 1（加入）

  string constant CID = 'bafkreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy';
  int256 constant ONE = 10_000; // 页面上的 1 = 链上的 1 万

  // 属性：和真链一样「火」是 #1，再加金、木、水、土
  uint32 constant FIRE = 1;
  uint32 constant METAL = 2;
  uint32 constant WOOD = 3;
  uint32 constant WATER = 4;
  uint32 constant EARTH = 5;

  // 技能：1 点火、2 治疗、3 强攻（加攻击）、4 坚守（加防御）、5 聚气（回 Mana）、6 回魔（全防御时多回 Mana）
  uint32 constant IGNITE = 1;
  uint32 constant HEAL = 2;
  uint32 constant RAGE = 3;
  uint32 constant GUARD = 4;
  uint32 constant FOCUS = 5;
  uint32 constant RESTORE = 6;

  // 卡种：#1 火人（火）、#2 金卫（金）、#3 木灵（木）、#4 水灵（水）、#5 土偶（土），原生值都是 15
  uint256 constant FIRE_MAN = 1;
  uint256 constant METAL_GUARD = 2;
  uint256 constant WOOD_SPIRIT = 3;
  uint256 constant WATER_SPIRIT = 4;
  uint256 constant EARTH_DOLL = 5;

  // v3 的五张基础卡（_basicCards 建的，docs/基础卡牌-进度.md 第 1.1 节）：技能 #7 ~ #11，技能名和卡名一样
  uint32 constant SKILL_SMELT = 7; // 熔炼金水：直接扣血 3
  uint32 constant SKILL_BRANCH = 8; // 枝叶剑：直接扣血 2
  uint32 constant SKILL_PRISON = 9; // 水牢：不能行动 1 回合
  uint32 constant SKILL_LOESS = 10; // 黄土：2 回合后治疗 5、2 回合后回 Mana 5
  uint32 constant SKILL_STARFIRE = 11; // 星火：持续掉血 3，持续 2 回合
  // 卡种 #6 ~ #10
  uint256 constant SMELTED_GOLD = 6; // 熔炼金水（金，原生值 5，一局 3 次、每回合 1 次、每次 2 Mana）
  uint256 constant BRANCH_SWORD = 7; // 枝叶剑（木，原生值 5，一局 5 次、每回合 1 次、每次 1 Mana）
  uint256 constant WATER_PRISON = 8; // 水牢（水，原生值 3，一局 2 次、每回合 1 次、每次 5 Mana）
  uint256 constant YELLOW_EARTH = 9; // 黄土（土，原生值 1，一局 1 次、不耗 Mana）
  uint256 constant STAR_FIRE = 10; // 星火（火，原生值 5，一局 3 次、每回合 1 次、每次 3 Mana）

  // 每个测试前：部署三个合约并互相登记；alice、bob 注册，各有每种卡 8 张；配好技能效果和五行的克制表、相生表
  function setUp() public {
    cards = new AvaxGodsCardsV2(admin);
    battle = new CardBattle(cards);
    rules = new BattleRulesV3(cards, address(battle));

    vm.prank(alice);
    cards.registerPlayer(unicode'爱丽丝');
    vm.prank(bob);
    cards.registerPlayer('Bob');

    vm.startPrank(admin);
    cards.addElement(unicode'火');
    cards.addElement(unicode'金');
    cards.addElement(unicode'木');
    cards.addElement(unicode'水');
    cards.addElement(unicode'土');
    cards.addSkill(unicode'点火', '');
    cards.addSkill(unicode'治疗', '');
    cards.addSkill(unicode'强攻', '');
    cards.addSkill(unicode'坚守', '');
    cards.addSkill(unicode'聚气', '');
    cards.addSkill(unicode'回魔', '');

    // #1 火人：点火（5 次、每回合最多 2 次、每次耗 1）
    AvaxGodsCardsV2.CardSkill[] memory skills = new AvaxGodsCardsV2.CardSkill[](1);
    skills[0] = AvaxGodsCardsV2.CardSkill(IGNITE, 5, 2, 1, 0);
    cards.createCardType(_cardInput(unicode'火人', FIRE, skills));
    // #2 金卫：坚守（3 次、耗 1）
    skills = new AvaxGodsCardsV2.CardSkill[](1);
    skills[0] = AvaxGodsCardsV2.CardSkill(GUARD, 3, 0, 1, 0);
    cards.createCardType(_cardInput(unicode'金卫', METAL, skills));
    // #3 木灵：治疗（3 次、耗 2）、聚气（3 次、耗 0）
    skills = new AvaxGodsCardsV2.CardSkill[](2);
    skills[0] = AvaxGodsCardsV2.CardSkill(HEAL, 3, 0, 2, 0);
    skills[1] = AvaxGodsCardsV2.CardSkill(FOCUS, 3, 0, 0, 0);
    cards.createCardType(_cardInput(unicode'木灵', WOOD, skills));
    // #4 水灵：强攻（3 次、耗 1）
    skills = new AvaxGodsCardsV2.CardSkill[](1);
    skills[0] = AvaxGodsCardsV2.CardSkill(RAGE, 3, 0, 1, 0);
    cards.createCardType(_cardInput(unicode'水灵', WATER, skills));
    // #5 土偶：回魔（3 次、耗 0、每次多回 2）
    skills = new AvaxGodsCardsV2.CardSkill[](1);
    skills[0] = AvaxGodsCardsV2.CardSkill(RESTORE, 3, 0, 0, 2);
    cards.createCardType(_cardInput(unicode'土偶', EARTH, skills));

    for (uint256 id = 1; id <= 5; id++) {
      cards.mint(alice, id, 8);
      cards.mint(bob, id, 8);
    }
    cards.setBattleContract(address(battle));
    battle.setRules(address(rules));

    rules.setSkillEffects(IGNITE, _effect(BattleRulesV3.EffectKind.Burn, 2, 2)); // 点火：每回合烧 2，持续 2 回合
    rules.setSkillEffects(HEAL, _effect(BattleRulesV3.EffectKind.Heal, 5, 0)); // 治疗：回 5 HP
    rules.setSkillEffects(RAGE, _effect(BattleRulesV3.EffectKind.BoostAttack, 3, 3)); // 强攻：攻击 +3，持续 3 回合
    rules.setSkillEffects(GUARD, _effect(BattleRulesV3.EffectKind.BoostDefense, 4, 1)); // 坚守：防御 +4，1 回合
    rules.setSkillEffects(FOCUS, _effect(BattleRulesV3.EffectKind.GainMana, 2, 0)); // 聚气：回 2 Mana

    // 五行相克，各攻击 +20%、防御 −15%
    BattleRulesV3.CounterValue[] memory counters = new BattleRulesV3.CounterValue[](5);
    counters[0] = BattleRulesV3.CounterValue(WOOD, EARTH, 20, 15);
    counters[1] = BattleRulesV3.CounterValue(EARTH, WATER, 20, 15);
    counters[2] = BattleRulesV3.CounterValue(WATER, FIRE, 20, 15);
    counters[3] = BattleRulesV3.CounterValue(FIRE, METAL, 20, 15);
    counters[4] = BattleRulesV3.CounterValue(METAL, WOOD, 20, 15);
    rules.setCounters(counters);
    // 五行相生，每点 0.1
    BattleRulesV3.GenerationValue[] memory generations = new BattleRulesV3.GenerationValue[](5);
    generations[0] = BattleRulesV3.GenerationValue(WOOD, FIRE, 10);
    generations[1] = BattleRulesV3.GenerationValue(FIRE, EARTH, 10);
    generations[2] = BattleRulesV3.GenerationValue(EARTH, METAL, 10);
    generations[3] = BattleRulesV3.GenerationValue(METAL, WATER, 10);
    generations[4] = BattleRulesV3.GenerationValue(WATER, WOOD, 10);
    rules.setGenerations(generations);
    vm.stopPrank();
  }

  // ---------------------------------------------------------------------------
  // 小工具
  // ---------------------------------------------------------------------------

  // 拼创建卡种的参数：原生值 15，没有额外出牌消耗
  function _cardInput(string memory name, uint32 elementId, AvaxGodsCardsV2.CardSkill[] memory skills)
    internal
    pure
    returns (AvaxGodsCardsV2.CardTypeInput memory input)
  {
    input.name = name;
    input.elementId = elementId;
    input.nativePoints = 15;
    input.skills = skills;
    input.maxSupply = 1000;
    input.metadataCID = CID;
  }

  // 只有一个效果的数组
  function _effect(BattleRulesV3.EffectKind kind, int32 value, uint8 duration)
    internal
    pure
    returns (BattleRulesV3.SkillEffect[] memory effects)
  {
    effects = new BattleRulesV3.SkillEffect[](1);
    effects[0] = BattleRulesV3.SkillEffect(kind, value, duration);
  }

  // 只改一格的克制表
  function _counter(uint32 attacker, uint32 defender, uint16 attackBonus, uint16 defenseCut)
    internal
    pure
    returns (BattleRulesV3.CounterValue[] memory entries)
  {
    entries = new BattleRulesV3.CounterValue[](1);
    entries[0] = BattleRulesV3.CounterValue(attacker, defender, attackBonus, defenseCut);
  }

  // 只改一格的相生表
  function _generation(uint32 supporter, uint32 target, uint16 perPoint)
    internal
    pure
    returns (BattleRulesV3.GenerationValue[] memory entries)
  {
    entries = new BattleRulesV3.GenerationValue[](1);
    entries[0] = BattleRulesV3.GenerationValue(supporter, target, perPoint);
  }

  // 默认携带（slot 0、1 火人；2、3 木灵；4 金卫；5 水灵；6、7 土偶）
  function _deck() internal pure returns (uint256[8] memory) {
    return [FIRE_MAN, FIRE_MAN, WOOD_SPIRIT, WOOD_SPIRIT, METAL_GUARD, WATER_SPIRIT, EARTH_DOLL, EARTH_DOLL];
  }

  // 一次不用技能的普通出牌
  function _p(uint8 slot, uint8 attack, uint8 defense) internal pure returns (BattleRulesV3.Play memory play) {
    play.slot = slot;
    play.attack = attack;
    play.defense = defense;
  }

  // 一次用技能的普通出牌：uses[k] = 这张牌第 k 个技能用几次
  function _ps(uint8 slot, uint8 attack, uint8 defense, uint8[] memory uses) internal pure returns (BattleRulesV3.Play memory play) {
    play = _p(slot, attack, defense);
    play.skillUses = uses;
  }

  // 一次辅助进攻的主牌：分 points 点到攻击，辅助本回合的第 target 张牌（从 1 数）
  function _sup(uint8 slot, uint8 points, uint8 target) internal pure returns (BattleRulesV3.Play memory play) {
    play = _p(slot, points, 0);
    play.support = target;
  }

  // 一次辅助防御的主牌：分 points 点到防御
  function _supd(uint8 slot, uint8 points, uint8 target) internal pure returns (BattleRulesV3.Play memory play) {
    play = _p(slot, 0, points);
    play.support = target;
  }

  // 一次用技能的辅助
  function _sups(uint8 slot, uint8 points, uint8 target, uint8[] memory uses) internal pure returns (BattleRulesV3.Play memory play) {
    play = _sup(slot, points, target);
    play.skillUses = uses;
  }

  // [a]
  function _u(uint8 a) internal pure returns (uint8[] memory uses) {
    uses = new uint8[](1);
    uses[0] = a;
  }

  // [a, b]
  function _u(uint8 a, uint8 b) internal pure returns (uint8[] memory uses) {
    uses = new uint8[](2);
    uses[0] = a;
    uses[1] = b;
  }

  // 出一张牌的亮牌内容
  function _m(BattleRulesV3.Play memory a) internal pure returns (bytes memory) {
    BattleRulesV3.Play[] memory plays = new BattleRulesV3.Play[](1);
    plays[0] = a;
    return abi.encode(BattleRulesV3.Move(plays));
  }

  // 出两张牌的亮牌内容
  function _m(BattleRulesV3.Play memory a, BattleRulesV3.Play memory b) internal pure returns (bytes memory) {
    BattleRulesV3.Play[] memory plays = new BattleRulesV3.Play[](2);
    plays[0] = a;
    plays[1] = b;
    return abi.encode(BattleRulesV3.Move(plays));
  }

  // 出三张牌的亮牌内容
  function _m(BattleRulesV3.Play memory a, BattleRulesV3.Play memory b, BattleRulesV3.Play memory c)
    internal
    pure
    returns (bytes memory)
  {
    BattleRulesV3.Play[] memory plays = new BattleRulesV3.Play[](3);
    plays[0] = a;
    plays[1] = b;
    plays[2] = c;
    return abi.encode(BattleRulesV3.Move(plays));
  }

  // 不出牌（盖一个空的）
  function _idle() internal pure returns (bytes memory) {
    return '';
  }

  // alice 开房、bob 加入（都用默认携带），返回对局编号
  function _start() internal returns (uint256 id) {
    vm.prank(alice);
    id = battle.createMatch(unicode'测试房间', _deck());
    vm.prank(bob);
    battle.joinMatch(id, _deck());
  }

  // player 盖牌
  function _commit(uint256 id, address player, bytes memory move, bytes32 salt) internal {
    uint32 round = battle.getMatch(id).round;
    bytes32 commitment = battle.commitHash(id, round, player, move, salt);
    vm.prank(player);
    battle.commitMove(id, commitment);
  }

  // player 亮牌
  function _reveal(uint256 id, address player, bytes memory move, bytes32 salt) internal {
    vm.prank(player);
    battle.revealMove(id, move, salt);
  }

  // 完整打一回合：双方盖牌、亮牌（第二个亮牌时自动结算）
  function _round(uint256 id, bytes memory move0, bytes memory move1) internal {
    _commit(id, alice, move0, 'salt-a');
    _commit(id, bob, move1, 'salt-b');
    _reveal(id, alice, move0, 'salt-a');
    _reveal(id, bob, move1, 'salt-b');
  }

  // 双方盖牌、alice 亮牌，留下 bob 的亮牌（触发结算的那一笔）给测试自己发，好在它前面写 expectEmit
  function _roundUntilLastReveal(uint256 id, bytes memory move0, bytes memory move1) internal {
    _commit(id, alice, move0, 'salt-a');
    _commit(id, bob, move1, 'salt-b');
    _reveal(id, alice, move0, 'salt-a');
  }

  // 读规则合约里的对局状态
  function _state(uint256 id) internal view returns (BattleRulesV3.MatchState memory) {
    return rules.getMatchState(id);
  }

  // 检查一个玩家的 HP（按万分之一）和 Mana
  function _assertHpMana(uint256 id, uint256 seat, int256 hp, int256 mana) internal view {
    BattleRulesV3.MatchState memory s = _state(id);
    assertEq(s.players[seat].hp, hp, 'hp');
    assertEq(s.players[seat].mana, mana, 'mana');
  }

  // 一张牌的明细数组（攻防按万分之一）
  function _ints(int256 a) internal pure returns (int256[] memory list) {
    list = new int256[](1);
    list[0] = a;
  }

  // 两张牌的明细数组
  function _ints(int256 a, int256 b) internal pure returns (int256[] memory list) {
    list = new int256[](2);
    list[0] = a;
    list[1] = b;
  }

  // 一张牌的倍率数组（百分比）
  function _pcts(uint16 a) internal pure returns (uint16[] memory list) {
    list = new uint16[](1);
    list[0] = a;
  }

  // 两张牌的倍率数组
  function _pcts(uint16 a, uint16 b) internal pure returns (uint16[] memory list) {
    list = new uint16[](2);
    list[0] = a;
    list[1] = b;
  }

  // 两个效果的数组
  function _effects(
    BattleRulesV3.EffectKind kindA,
    int32 valueA,
    uint8 durationA,
    BattleRulesV3.EffectKind kindB,
    int32 valueB,
    uint8 durationB
  ) internal pure returns (BattleRulesV3.SkillEffect[] memory effects) {
    effects = new BattleRulesV3.SkillEffect[](2);
    effects[0] = BattleRulesV3.SkillEffect(kindA, valueA, durationA);
    effects[1] = BattleRulesV3.SkillEffect(kindB, valueB, durationB);
  }

  // v3：拼一张基础卡的参数（一个技能，没有额外出牌消耗，发行上限 10000）
  function _basicInput(string memory name, uint32 elementId, uint8 nativePoints, AvaxGodsCardsV2.CardSkill memory skill)
    internal
    pure
    returns (AvaxGodsCardsV2.CardTypeInput memory input)
  {
    AvaxGodsCardsV2.CardSkill[] memory skills = new AvaxGodsCardsV2.CardSkill[](1);
    skills[0] = skill;
    input.name = name;
    input.elementId = elementId;
    input.nativePoints = nativePoints;
    input.skills = skills;
    input.maxSupply = 10_000;
    input.metadataCID = CID;
  }

  // v3：建五张基础卡（技能 #7 ~ #11、卡种 #6 ~ #10，各铸造 8 张给 alice、bob），在规则合约里配好效果。
  // 要在开局前调（改表只影响之后开局的对局）。CardSkill 的四个数：一局几次、每回合最多几次、每次几 Mana、防御时多回几点
  function _basicCards() internal {
    vm.startPrank(admin);
    cards.addSkill(unicode'熔炼金水', '');
    cards.addSkill(unicode'枝叶剑', '');
    cards.addSkill(unicode'水牢', '');
    cards.addSkill(unicode'黄土', '');
    cards.addSkill(unicode'星火', '');

    cards.createCardType(_basicInput(unicode'熔炼金水', METAL, 5, AvaxGodsCardsV2.CardSkill(SKILL_SMELT, 3, 1, 2, 0)));
    cards.createCardType(_basicInput(unicode'枝叶剑', WOOD, 5, AvaxGodsCardsV2.CardSkill(SKILL_BRANCH, 5, 1, 1, 0)));
    cards.createCardType(_basicInput(unicode'水牢', WATER, 3, AvaxGodsCardsV2.CardSkill(SKILL_PRISON, 2, 1, 5, 0)));
    cards.createCardType(_basicInput(unicode'黄土', EARTH, 1, AvaxGodsCardsV2.CardSkill(SKILL_LOESS, 1, 1, 0, 0)));
    cards.createCardType(_basicInput(unicode'星火', FIRE, 5, AvaxGodsCardsV2.CardSkill(SKILL_STARFIRE, 3, 1, 3, 0)));
    for (uint256 id = SMELTED_GOLD; id <= STAR_FIRE; id++) {
      cards.mint(alice, id, 8);
      cards.mint(bob, id, 8);
    }

    rules.setSkillEffects(SKILL_SMELT, _effect(BattleRulesV3.EffectKind.DirectDamage, 3, 0));
    rules.setSkillEffects(SKILL_BRANCH, _effect(BattleRulesV3.EffectKind.DirectDamage, 2, 0));
    rules.setSkillEffects(SKILL_PRISON, _effect(BattleRulesV3.EffectKind.Stun, 0, 1));
    rules.setSkillEffects(
      SKILL_LOESS,
      _effects(BattleRulesV3.EffectKind.DelayedHeal, 5, 2, BattleRulesV3.EffectKind.DelayedGainMana, 5, 2)
    );
    rules.setSkillEffects(SKILL_STARFIRE, _effect(BattleRulesV3.EffectKind.Burn, 3, 2));
    vm.stopPrank();
  }

  // v3：基础卡的携带（slot 0 熔炼金水、1 枝叶剑、2 水牢、3 黄土、4 星火、5 火人、6 金卫、7 木灵）
  function _basicDeck() internal pure returns (uint256[8] memory) {
    return [SMELTED_GOLD, BRANCH_SWORD, WATER_PRISON, YELLOW_EARTH, STAR_FIRE, FIRE_MAN, METAL_GUARD, WOOD_SPIRIT];
  }

  // v3：alice 开房、bob 加入，都带基础卡，返回对局编号
  function _startBasic() internal returns (uint256 id) {
    vm.prank(alice);
    id = battle.createMatch(unicode'基础卡', _basicDeck());
    vm.prank(bob);
    battle.joinMatch(id, _basicDeck());
  }

  // ---------------------------------------------------------------------------
  // 版本、规则设置
  // ---------------------------------------------------------------------------

  // 版本号（v3）、记数单位；没改过的规则设置是默认值 100 / 10 / 13
  function test_VersionScaleAndDefaultSettings() public view {
    assertEq(rules.RULES_VERSION(), 3);
    assertEq(rules.VALUE_SCALE(), ONE);
    BattleRulesV3.RuleSettings memory settings = rules.getSettingsAt(rules.configVersion());
    assertEq(settings.startHp, 100);
    assertEq(settings.supportMax, 10);
    assertEq(settings.supportTotalMax, 13);
  }

  // 开局 HP 按开局时的规则设置；改了只影响之后开局的对局
  function test_StartHpFromSettings() public {
    uint256 id = _start();
    _assertHpMana(id, 0, 100 * ONE, 15);

    vm.prank(admin);
    rules.setSettings(BattleRulesV3.RuleSettings(150, 10, 13));
    _assertHpMana(id, 1, 100 * ONE, 15);

    vm.prank(alice);
    battle.forfeit(id);
    uint256 id2 = _start();
    _assertHpMana(id2, 0, 150 * ONE, 15);
    _assertHpMana(id2, 1, 150 * ONE, 15);
  }

  // 规则设置：只有管理员能改；范围不对的回滚；改完旧版本还查得到
  function test_SettingsValidationAndHistory() public {
    vm.prank(alice);
    vm.expectRevert(abi.encodeWithSelector(BattleRulesV3.NotAdmin.selector, alice));
    rules.setSettings(BattleRulesV3.RuleSettings(100, 10, 13));

    vm.startPrank(admin);
    vm.expectRevert(BattleRulesV3.InvalidSettings.selector);
    rules.setSettings(BattleRulesV3.RuleSettings(0, 10, 13)); // 开局 HP 至少 1
    vm.expectRevert(BattleRulesV3.InvalidSettings.selector);
    rules.setSettings(BattleRulesV3.RuleSettings(10_001, 10, 13)); // 最多 10000
    vm.expectRevert(BattleRulesV3.InvalidSettings.selector);
    rules.setSettings(BattleRulesV3.RuleSettings(100, 0, 13)); // 辅助至少能分 1 点
    vm.expectRevert(BattleRulesV3.InvalidSettings.selector);
    rules.setSettings(BattleRulesV3.RuleSettings(100, 11, 13)); // 一张最多 10（只能往小调）
    vm.expectRevert(BattleRulesV3.InvalidSettings.selector);
    rules.setSettings(BattleRulesV3.RuleSettings(100, 10, 9)); // 加起来的上限不能比一张的还小
    vm.expectRevert(BattleRulesV3.InvalidSettings.selector);
    rules.setSettings(BattleRulesV3.RuleSettings(100, 10, 14)); // 加起来最多 13（只能往小调）

    uint64 before = rules.configVersion();
    rules.setSettings(BattleRulesV3.RuleSettings(120, 8, 12));
    vm.stopPrank();
    assertEq(rules.configVersion(), before + 1);
    assertEq(rules.getSettingsAt(before + 1).startHp, 120);
    assertEq(rules.getSettingsAt(before + 1).supportMax, 8);
    assertEq(rules.getSettingsAt(before).startHp, 100); // 历史还在
  }

  // ---------------------------------------------------------------------------
  // 基本结算（和 v1 一样，只是按万分之一记）
  // ---------------------------------------------------------------------------

  // 伤害 = 攻击 − 对方防御；出牌扣 3；只分防御的牌回 3（火打火不在克制表里）
  function test_BasicDamageScaled() public {
    uint256 id = _start();
    // alice：火人攻 5（→ 12）；bob：火人防 3（扣 3、回 3 → 15）；bob 受 5 − 3 = 2
    _round(id, _m(_p(0, 5, 0)), _m(_p(0, 0, 3)));
    _assertHpMana(id, 0, 100 * ONE, 12);
    _assertHpMana(id, 1, 98 * ONE, 15);
    assertEq(_state(id).players[0].slots[0].pointsLeft, 10);
    assertEq(_state(id).round, 2);
  }

  // ---------------------------------------------------------------------------
  // 相克
  // ---------------------------------------------------------------------------

  // 火克金：火人攻 5 打金卫防 3 → 攻击 5 × 1.2 = 6，金卫防御 3 × 0.85 = 2.55，bob 受 3.45；明细事件里记下倍率
  function test_CounterBoostsAttackAndCutsDefense() public {
    uint256 id = _start();
    _roundUntilLastReveal(id, _m(_p(0, 5, 0)), _m(_p(4, 0, 3)));

    vm.expectEmit(address(rules));
    emit BattleRulesV3.RoundDetail(
      id,
      1,
      BattleRulesV3.SideDetail(0, _ints(6 * ONE), _ints(0), _pcts(100), _pcts(120), _pcts(100), 6 * ONE, 0)
    );
    vm.expectEmit(address(rules));
    emit BattleRulesV3.RoundDetail(
      id,
      1,
      BattleRulesV3.SideDetail(1, _ints(0), _ints(25_500), _pcts(100), _pcts(100), _pcts(85), 0, 25_500)
    );
    _reveal(id, bob, _m(_p(4, 0, 3)), 'salt-b');

    _assertHpMana(id, 1, 965_500, 15); // 96.55
    _assertHpMana(id, 0, 100 * ONE, 12);
  }

  // 克制只看对方防御的牌：对方那张金卫只进攻、或者对方没出牌，都不加
  function test_NoCounterAgainstAttackOrIdle() public {
    uint256 id = _start();
    // 第 1 回合：bob 金卫攻 3（没防御）→ alice 火人攻 5 不加；双方互相受伤
    _round(id, _m(_p(0, 5, 0)), _m(_p(4, 3, 0)));
    _assertHpMana(id, 1, 95 * ONE, 12);
    _assertHpMana(id, 0, 97 * ONE, 12);
    // 第 2 回合：bob 不出牌 → 不加
    _round(id, _m(_p(1, 5, 0)), _idle());
    _assertHpMana(id, 1, 90 * ONE, 13);
  }

  // 有辅助的主牌防御时也算「防御的牌」，照样被克制；辅助牌本身不算
  function test_CounterAgainstSupportedDefender() public {
    uint256 id = _start();
    // bob：金卫防 2 + 土偶辅助 3 到防御（土生金）→ 金卫防御 2 × 1.3 = 2.6（辅助点数不加）；扣 6、金卫回 3 → 12
    // alice：火人攻 5，金卫在防御 → 攻击 × 1.2 = 6，金卫防御 2.6 × 0.85 = 2.21；bob 受 3.79 → 96.21；bob 没有进攻的牌
    _round(id, _m(_p(0, 5, 0)), _m(_p(4, 0, 2), _supd(6, 3, 1)));
    _assertHpMana(id, 1, 962_100, 12);
    _assertHpMana(id, 0, 100 * ONE, 12);
  }

  // 对方几张防御牌都被克制时，攻击只乘一次，取最高的加成；每张被克制的防御牌按各自的减弱算
  function test_CounterTakesHighestNotStacked() public {
    vm.prank(admin);
    rules.setCounters(_counter(FIRE, WATER, 50, 30)); // 测试用：火打水攻击 +50%、防御 −30%
    uint256 id = _start();
    // bob：金卫防 2、水灵防 2（扣 6 回 6 → 15）；alice 火人攻 10 → 取 1.5 倍 = 15（不是 10 × 1.2 × 1.5）
    // bob 的防御：金卫 2 × 0.85 = 1.7、水灵 2 × 0.7 = 1.4，共 3.1；bob 受 15 − 3.1 = 11.9
    _round(id, _m(_p(0, 10, 0)), _m(_p(4, 0, 2), _p(5, 0, 2)));
    _assertHpMana(id, 1, 881_000, 15); // 88.1
  }

  // 用户的例子：对方土牌防 6、火牌防 4，我用木牌攻 10 → 只有土牌被克制：攻击 12，防御 6 × 0.85 + 4 = 9.1，伤害 2.9
  function test_DefenseCutOnlyOnCounteredCard() public {
    uint256 id = _start();
    // bob：土偶防 6、火人防 4（扣 6 回 6 → 15）；alice：木灵攻 10（→ 12）
    _round(id, _m(_p(2, 10, 0)), _m(_p(6, 0, 6), _p(0, 0, 4)));
    _assertHpMana(id, 1, 971_000, 15); // 97.1
    _assertHpMana(id, 0, 100 * ONE, 12);
  }

  // 几张进攻的牌克制同一张防御牌，防御只减一次：两张火人各攻 5 打金卫防 4 → 攻击 6 + 6 = 12，防御 4 × 0.85 = 3.4
  function test_DefenseCutOnceForManyAttackers() public {
    uint256 id = _start();
    _round(id, _m(_p(0, 5, 0), _p(1, 5, 0)), _m(_p(4, 0, 4)));
    _assertHpMana(id, 1, 914_000, 15); // 100 − (12 − 3.4) = 91.4
    _assertHpMana(id, 0, 100 * ONE, 9);
  }

  // ---------------------------------------------------------------------------
  // 相生（辅助）
  // ---------------------------------------------------------------------------

  // 用户的例子：火分 5 攻、木辅助分 10 → 攻击 (5 + 10) × 2 = 30
  function test_SupportUserExample() public {
    uint256 id = _start();
    // alice 扣 3 + 3 → 9，不回；原生值：火人 15 − 5 = 10、木灵 15 − 10 = 5
    _round(id, _m(_p(0, 5, 0), _sup(2, 10, 1)), _idle());
    _assertHpMana(id, 1, 70 * ONE, 16);
    _assertHpMana(id, 0, 100 * ONE, 9);
    assertEq(_state(id).players[0].slots[0].pointsLeft, 10);
    assertEq(_state(id).players[0].slots[2].pointsLeft, 5);
  }

  // 一张牌一回合只能攻或防：同时分了攻击和防御（普通牌、辅助牌都一样）→ 没行动，+1 Mana，原生值不扣
  function test_SplitAttackAndDefenseIsInvalid() public {
    uint256 id = _start();
    _round(id, _m(_p(0, 3, 2)), _idle());
    _assertHpMana(id, 0, 100 * ONE, 16);

    BattleRulesV3.Play memory split = _p(2, 2, 1);
    split.support = 1;
    _round(id, _m(_p(0, 5, 0), split), _idle());
    _assertHpMana(id, 0, 100 * ONE, 17);
    _assertHpMana(id, 1, 100 * ONE, 17);
    assertEq(_state(id).players[0].slots[0].pointsLeft, 15);
    assertEq(_state(id).players[0].slots[2].pointsLeft, 15);
  }

  // 主牌防御时，辅助点数不加到防御上，只乘倍率：火防 4、木辅助 10 → 防御 4 × 2 = 8；防御的牌照样回 3
  function test_SupportForDefenderOnlyMultiplies() public {
    uint256 id = _start();
    _roundUntilLastReveal(id, _m(_p(0, 0, 4), _supd(2, 10, 1)), _m(_p(0, 10, 0)));

    vm.expectEmit(address(rules));
    emit BattleRulesV3.RoundDetail(
      id,
      1,
      BattleRulesV3.SideDetail(0, _ints(0, 0), _ints(8 * ONE, 0), _pcts(200, 0), _pcts(100, 0), _pcts(100, 0), 0, 8 * ONE)
    );
    _reveal(id, bob, _m(_p(0, 10, 0)), 'salt-b');

    // alice 扣 6、回 3 → 12；bob 火人攻 10 → alice 受 10 − 8 = 2
    _assertHpMana(id, 0, 98 * ONE, 12);
    _assertHpMana(id, 1, 100 * ONE, 12);
  }

  // 辅助点数要分在主牌的同一个动作里：主牌攻击时辅助分到防御、主牌防御时辅助分到攻击 → 都算没行动
  function test_SupportMustFollowMainAction() public {
    uint256 id = _start();
    _round(id, _m(_p(0, 5, 0), _supd(2, 3, 1)), _idle());
    _round(id, _m(_p(0, 0, 4), _sup(2, 3, 1)), _idle());
    _assertHpMana(id, 0, 100 * ONE, 17);
    _assertHpMana(id, 1, 100 * ONE, 17);
    assertEq(_state(id).players[0].slots[0].pointsLeft, 15);
    assertEq(_state(id).players[0].slots[2].pointsLeft, 15);
  }

  // 两张辅助加起来最多 13 点：火攻 2、木辅助 10 + 3 → (2 + 13) × 2.3 = 34.5
  function test_TwoSupportsUpTo13() public {
    uint256 id = _start();
    _round(id, _m(_p(0, 2, 0), _sup(2, 10, 1), _sup(3, 3, 1)), _idle());
    _assertHpMana(id, 1, 655_000, 16); // 65.5
    _assertHpMana(id, 0, 100 * ONE, 6);
  }

  // 增益和克制一起，小数直接用：火攻 5 + 木辅助 3 → 8 × 1.3 = 10.4；打金卫 → × 1.2 = 12.48；金卫防 2 × 0.85 = 1.7；bob 受 10.78
  function test_SupportAndCounterDecimals() public {
    uint256 id = _start();
    _roundUntilLastReveal(id, _m(_p(0, 5, 0), _sup(2, 3, 1)), _m(_p(4, 0, 2)));

    vm.expectEmit(address(rules));
    emit BattleRulesV3.RoundDetail(
      id,
      1,
      BattleRulesV3.SideDetail(0, _ints(124_800, 0), _ints(0, 0), _pcts(130, 0), _pcts(120, 0), _pcts(100, 0), 124_800, 0)
    );
    _reveal(id, bob, _m(_p(4, 0, 2)), 'salt-b');

    _assertHpMana(id, 1, 892_200, 15); // 89.22
    _assertHpMana(id, 0, 100 * ONE, 9);
  }

  // 不合法的辅助都算没行动：+1 Mana，原生值不扣
  function test_InvalidSupportsAreNoAction() public {
    uint256 id = _start();
    _round(id, _m(_p(0, 5, 0), _sup(4, 3, 1)), _idle()); // 金不生火
    _round(id, _m(_p(0, 5, 0), _sup(2, 11, 1)), _idle()); // 一张辅助超过 10 点
    _round(id, _m(_p(0, 2, 0), _sup(2, 10, 1), _sup(3, 4, 1)), _idle()); // 加起来 14，超过 13
    _round(id, _m(_sup(2, 3, 1)), _idle()); // 辅助自己
    _round(id, _m(_p(0, 5, 0), _sup(2, 3, 3)), _idle()); // 辅助的牌不存在
    _round(id, _m(_p(0, 5, 0), _sup(2, 3, 1), _sup(5, 3, 2)), _idle()); // 水灵辅助的木灵本身是辅助
    _assertHpMana(id, 0, 100 * ONE, 21);
    _assertHpMana(id, 1, 100 * ONE, 21);

    BattleRulesV3.MatchState memory s = _state(id);
    assertEq(s.players[0].slots[0].pointsLeft, 15);
    assertEq(s.players[0].slots[2].pointsLeft, 15);
    assertEq(s.players[0].slots[3].pointsLeft, 15);
  }

  // 辅助牌的技能、出牌加成照常（不乘倍率），出牌消耗照扣
  function test_SupportCardSkillsAndBonusStillWork() public {
    vm.prank(admin);
    rules.setCardBonus(WOOD_SPIRIT, BattleRulesV3.CardBonus(1, 1, 2, 0));
    uint256 id = _start();
    // alice：火人攻 5 + 木灵辅助 5 并用治疗：扣 3 + 3 + 2 = 8 → 7，加成 +1 → 8，不回
    // HP：加成 +1、治疗 +5 → 106；攻击 (5 + 5) × 1.5 = 15，加上木灵的攻击加成 2 → 17
    _round(id, _m(_p(0, 5, 0), _sups(2, 5, 1, _u(1))), _idle());
    _assertHpMana(id, 0, 106 * ONE, 8);
    _assertHpMana(id, 1, 83 * ONE, 16);
  }

  // 防御的牌有辅助也回 Mana；辅助牌自己不回（用了回魔也不回）
  function test_DefenderRestoresManaButSupportDoesNot() public {
    uint256 id = _start();
    // alice：金卫防 2 + 土偶辅助 3 到防御并用回魔（土生金）：扣 3 + 3 + 0 = 6 → 9；金卫回 3 → 12（土偶不回 3 + 2）
    BattleRulesV3.Play memory helper = _supd(6, 3, 1);
    helper.skillUses = _u(1);
    _round(id, _m(_p(4, 0, 2), helper), _idle());
    _assertHpMana(id, 0, 100 * ONE, 12);
    _assertHpMana(id, 1, 100 * ONE, 16);
  }

  // ---------------------------------------------------------------------------
  // 组合
  // ---------------------------------------------------------------------------

  // 属性组合：火牌和木牌同一回合都用了技能 → 额外烧 3
  function test_ElementCombo() public {
    vm.prank(admin);
    rules.setElementComboEffects(WOOD, FIRE, _effect(BattleRulesV3.EffectKind.Burn, 3, 1));
    uint256 id = _start();
    // alice：火人防 1 + 点火（扣 4 回 3）、木灵防 1 + 治疗（扣 5 回 3）→ 12，HP 105；bob 烧 2 + 3 = 5
    bytes memory move = _m(_ps(0, 0, 1, _u(1)), _ps(2, 0, 1, _u(1)));
    _roundUntilLastReveal(id, move, _idle());

    vm.expectEmit(address(rules));
    emit BattleRulesV3.ComboTriggered(id, 1, 0, true, FIRE, WOOD);
    _reveal(id, bob, _idle(), 'salt-b');

    _assertHpMana(id, 0, 105 * ONE, 12);
    _assertHpMana(id, 1, 95 * ONE, 16);
  }

  // 属性组合要两张不同属性的牌都用了技能：两张火牌、或者木牌没用技能，都不触发
  function test_ElementComboNeedsTwoElementsWithSkills() public {
    vm.prank(admin);
    rules.setElementComboEffects(WOOD, FIRE, _effect(BattleRulesV3.EffectKind.Burn, 3, 1));
    uint256 id = _start();
    // 第 1 回合：两张火人防 1 + 点火（扣 8 回 6 → 13）→ bob 烧 2 + 2 = 4，没有组合
    _round(id, _m(_ps(0, 0, 1, _u(1)), _ps(1, 0, 1, _u(1))), _idle());
    _assertHpMana(id, 1, 96 * ONE, 16);
    // 第 2 回合：火人防 1 + 点火、木灵防 1 不用技能（扣 7 回 6 → 12）→ 上回合的两次点火还烧 4，新点火 2，没有组合
    _round(id, _m(_ps(0, 0, 1, _u(1)), _p(2, 0, 1)), _idle());
    _assertHpMana(id, 1, 90 * ONE, 17);
    _assertHpMana(id, 0, 100 * ONE, 12);
  }

  // 技能组合和属性组合都满足时都触发：点火 + 治疗额外烧 5，火 + 木额外烧 3
  function test_SkillAndElementCombosBothTrigger() public {
    vm.startPrank(admin);
    rules.setComboEffects(IGNITE, HEAL, _effect(BattleRulesV3.EffectKind.Burn, 5, 1));
    rules.setElementComboEffects(WOOD, FIRE, _effect(BattleRulesV3.EffectKind.Burn, 3, 1));
    vm.stopPrank();
    uint256 id = _start();
    bytes memory move = _m(_ps(0, 0, 1, _u(1)), _ps(2, 0, 1, _u(1)));
    _roundUntilLastReveal(id, move, _idle());

    vm.expectEmit(address(rules));
    emit BattleRulesV3.ComboTriggered(id, 1, 0, false, IGNITE, HEAL);
    vm.expectEmit(address(rules));
    emit BattleRulesV3.ComboTriggered(id, 1, 0, true, FIRE, WOOD);
    _reveal(id, bob, _idle(), 'salt-b');

    // bob 烧 2 + 5 + 3 = 10
    _assertHpMana(id, 1, 90 * ONE, 16);
    _assertHpMana(id, 0, 105 * ONE, 12);
  }

  // ---------------------------------------------------------------------------
  // 新效果
  // ---------------------------------------------------------------------------

  // 加攻击挂在自己身上，持续 3 回合，只在本回合有攻击时才加
  function test_BoostAttack() public {
    uint256 id = _start();
    // 第 1 回合：水灵攻 2 + 强攻（扣 4 → 11）→ 攻击 2 + 3 = 5
    _round(id, _m(_ps(5, 2, 0, _u(1))), _idle());
    _assertHpMana(id, 1, 95 * ONE, 16);
    assertEq(uint8(_state(id).players[0].effects[0].kind), uint8(BattleRulesV3.EffectKind.BoostAttack));
    // 第 2 回合：火人只防 2（扣 3 回 3 → 11）→ 没有攻击，不加
    _round(id, _m(_p(0, 0, 2)), _idle());
    _assertHpMana(id, 1, 95 * ONE, 17);
    _assertHpMana(id, 0, 100 * ONE, 11);
    // 第 3 回合：火人攻 1（→ 8）→ 1 + 3 = 4
    _round(id, _m(_p(0, 1, 0)), _idle());
    _assertHpMana(id, 1, 91 * ONE, 18);
    // 第 4 回合：强攻到期，火人攻 1（→ 5）→ 1
    _round(id, _m(_p(1, 1, 0)), _idle());
    _assertHpMana(id, 1, 90 * ONE, 19);
    _assertHpMana(id, 0, 100 * ONE, 5);
  }

  // 加防御：金卫防 1 + 坚守；bob 火人攻 10 打金卫（火克金）→ 攻击 12，金卫的防御点 1 × 0.85 = 0.85，
  // 加防御是固定数不减：0.85 + 4 = 4.85；alice 受 12 − 4.85 = 7.15
  function test_BoostDefense() public {
    uint256 id = _start();
    // alice 扣 3 + 1、回 3 → 14
    _round(id, _m(_ps(4, 0, 1, _u(1))), _m(_p(0, 10, 0)));
    _assertHpMana(id, 0, 928_500, 14); // 92.85
    _assertHpMana(id, 1, 100 * ONE, 12);
  }

  // 回 Mana 当场加：木灵攻 1 + 聚气 ×2 → 扣 3、回 2 × 2 → 16
  function test_GainMana() public {
    uint256 id = _start();
    _round(id, _m(_ps(2, 1, 0, _u(0, 2))), _idle());
    _assertHpMana(id, 0, 100 * ONE, 16);
    _assertHpMana(id, 1, 99 * ONE, 16);
  }

  // 新效果的检查：加攻击、加防御要持续至少 1 回合；回 Mana 当场生效（持续回合 0）、数值至少 1
  function test_NewEffectValidation() public {
    vm.startPrank(admin);
    vm.expectRevert(abi.encodeWithSelector(BattleRulesV3.InvalidEffect.selector, 0));
    rules.setSkillEffects(RAGE, _effect(BattleRulesV3.EffectKind.BoostAttack, 3, 0));
    vm.expectRevert(abi.encodeWithSelector(BattleRulesV3.InvalidEffect.selector, 0));
    rules.setSkillEffects(FOCUS, _effect(BattleRulesV3.EffectKind.GainMana, 2, 1));
    vm.expectRevert(abi.encodeWithSelector(BattleRulesV3.InvalidEffect.selector, 0));
    rules.setSkillEffects(FOCUS, _effect(BattleRulesV3.EffectKind.GainMana, 0, 0));
    rules.setSkillEffects(GUARD, _effect(BattleRulesV3.EffectKind.BoostDefense, 6, 2));
    vm.stopPrank();
    assertEq(rules.getSkillEffects(GUARD)[0].value, 6);
  }

  // ---------------------------------------------------------------------------
  // 表的设置和查询
  // ---------------------------------------------------------------------------

  // 克制表、相生表：只有管理员能改；属性要存在、不能是同一个；数值范围（相生只能往小调）；一批只加一次版本；
  // 填 0 = 删掉，历史还在
  function test_ElementTablesValidationAndQuery() public {
    vm.prank(alice);
    vm.expectRevert(abi.encodeWithSelector(BattleRulesV3.NotAdmin.selector, alice));
    rules.setCounters(_counter(FIRE, METAL, 20, 15));

    vm.startPrank(admin);
    vm.expectRevert(abi.encodeWithSelector(BattleRulesV3.UnknownElement.selector, uint32(6)));
    rules.setCounters(_counter(FIRE, 6, 20, 15));
    vm.expectRevert(abi.encodeWithSelector(BattleRulesV3.UnknownElement.selector, uint32(0)));
    rules.setGenerations(_generation(0, FIRE, 10));
    vm.expectRevert(abi.encodeWithSelector(BattleRulesV3.SameElement.selector, FIRE));
    rules.setCounters(_counter(FIRE, FIRE, 20, 15));
    vm.expectRevert(abi.encodeWithSelector(BattleRulesV3.InvalidPercent.selector, 0));
    rules.setCounters(_counter(FIRE, METAL, 901, 15)); // 攻击最多加 900%
    vm.expectRevert(abi.encodeWithSelector(BattleRulesV3.InvalidPercent.selector, 0));
    rules.setCounters(_counter(FIRE, METAL, 20, 101)); // 防御最多减 100%
    vm.expectRevert(abi.encodeWithSelector(BattleRulesV3.InvalidPercent.selector, 0));
    rules.setGenerations(_generation(WOOD, FIRE, 11)); // 每点最多 0.1（只能往小调）

    uint64 before = rules.configVersion();
    rules.setCounters(_counter(FIRE, METAL, 0, 0)); // 删掉火克金
    vm.stopPrank();
    assertEq(rules.configVersion(), before + 1);

    (uint256 n, uint16[] memory attackBonus, uint16[] memory defenseCut, uint16[] memory generation) =
      rules.getElementTablesAt(before);
    assertEq(n, 5);
    assertEq(attackBonus[(FIRE - 1) * 5 + (METAL - 1)], 20); // 删之前的版本还有
    assertEq(defenseCut[(FIRE - 1) * 5 + (METAL - 1)], 15);
    assertEq(attackBonus[(METAL - 1) * 5 + (FIRE - 1)], 0); // 金不克火
    assertEq(defenseCut[(WATER - 1) * 5 + (FIRE - 1)], 15);
    assertEq(generation[(WOOD - 1) * 5 + (FIRE - 1)], 10);
    assertEq(generation[(FIRE - 1) * 5 + (WOOD - 1)], 0); // 火不生木

    (, attackBonus, defenseCut, ) = rules.getElementTablesAt(before + 1);
    assertEq(attackBonus[(FIRE - 1) * 5 + (METAL - 1)], 0);
    assertEq(defenseCut[(FIRE - 1) * 5 + (METAL - 1)], 0);
  }

  // 属性组合表：不分先后（存成小的在前），查询按 n × n 排；同属性、属性不存在、效果太多都回滚
  function test_ElementCombosTable() public {
    vm.startPrank(admin);
    vm.expectRevert(abi.encodeWithSelector(BattleRulesV3.SameElement.selector, WOOD));
    rules.setElementComboEffects(WOOD, WOOD, _effect(BattleRulesV3.EffectKind.Burn, 3, 1));
    vm.expectRevert(abi.encodeWithSelector(BattleRulesV3.UnknownElement.selector, uint32(9)));
    rules.setElementComboEffects(9, WOOD, _effect(BattleRulesV3.EffectKind.Burn, 3, 1));
    vm.expectRevert(BattleRulesV3.TooManyEffects.selector);
    rules.setElementComboEffects(FIRE, WOOD, new BattleRulesV3.SkillEffect[](4));

    uint64 next = rules.configVersion() + 1;
    vm.expectEmit(address(rules));
    emit BattleRulesV3.ElementComboEffectsSet(next, FIRE, WOOD, _effect(BattleRulesV3.EffectKind.Burn, 3, 1));
    rules.setElementComboEffects(WOOD, FIRE, _effect(BattleRulesV3.EffectKind.Burn, 3, 1));
    vm.stopPrank();

    (uint256 n, BattleRulesV3.SkillEffect[][] memory effects) = rules.getElementCombosAt(rules.configVersion());
    assertEq(n, 5);
    assertEq(effects.length, 25);
    assertEq(effects[(FIRE - 1) * 5 + (WOOD - 1)].length, 1);
    assertEq(effects[(FIRE - 1) * 5 + (WOOD - 1)][0].value, 3);
    assertEq(effects[(WOOD - 1) * 5 + (FIRE - 1)].length, 0); // 只填小的在前的格子
  }

  // 后台改表只影响之后开局的对局：这局删掉火克金以后还照克制算，新开的对局不加不减
  function test_TablesSnapshotPerMatch() public {
    uint256 id = _start();
    vm.prank(admin);
    rules.setCounters(_counter(FIRE, METAL, 0, 0));

    _round(id, _m(_p(0, 5, 0)), _m(_p(4, 0, 3))); // 还是 6 − 2.55 = 3.45
    _assertHpMana(id, 1, 965_500, 15);

    vm.prank(alice);
    battle.forfeit(id);
    uint256 id2 = _start();
    _round(id2, _m(_p(0, 5, 0)), _m(_p(4, 0, 3))); // 新对局：5 − 3 = 2
    _assertHpMana(id2, 1, 98 * ONE, 15);
  }

  // ---------------------------------------------------------------------------
  // 出牌格式、胜负、权限、gas
  // ---------------------------------------------------------------------------

  // v1 格式的出牌（每张牌少了 support）在 v3 对局里（出牌格式和 v2 一样）解出来不合法 → 没行动；超过 3 张 → 格式不对
  function test_MoveFormatV2() public {
    uint256 id = _start();
    V1Play[] memory oldPlays = new V1Play[](1);
    oldPlays[0] = V1Play(0, 5, 0, new uint8[](0));
    _round(id, abi.encode(V1Move(oldPlays)), _idle());
    _assertHpMana(id, 0, 100 * ONE, 16);
    _assertHpMana(id, 1, 100 * ONE, 16);
    assertEq(_state(id).players[0].slots[0].pointsLeft, 15);

    BattleRulesV3.Play[] memory four = new BattleRulesV3.Play[](4);
    for (uint8 i = 0; i < 4; i++) {
      four[i] = _p(i, 1, 0);
    }
    bytes memory tooMany = abi.encode(BattleRulesV3.Move(four));
    _commit(id, alice, tooMany, 'a');
    _commit(id, bob, _idle(), 'b');
    vm.expectEmit(address(battle));
    emit CardBattle.MoveRevealed(id, 2, alice, tooMany, false);
    _reveal(id, alice, tooMany, 'a');
    _reveal(id, bob, _idle(), 'b');
    _assertHpMana(id, 0, 100 * ONE, 17);
  }

  // 开局 HP 10，一回合打 10.4 → bob 剩 −0.4，alice 赢
  function test_WinWithDecimalDamage() public {
    vm.prank(admin);
    rules.setSettings(BattleRulesV3.RuleSettings(10, 10, 13));
    uint256 id = _start();
    _round(id, _m(_p(0, 5, 0), _sup(2, 3, 1)), _idle());

    assertEq(_state(id).players[1].hp, -4_000);
    CardBattle.Match memory m = battle.getMatch(id);
    assertEq(uint8(m.status), uint8(CardBattle.Status.Finished));
    assertEq(m.winner, alice);
  }

  // 规则合约的开局和结算只有对战合约能调
  function test_RulesOnlyCallableByBattle() public {
    vm.prank(alice);
    vm.expectRevert(abi.encodeWithSelector(BattleRulesV3.NotBattle.selector, alice));
    rules.startMatch(1, _deck(), _deck());

    vm.prank(alice);
    vm.expectRevert(abi.encodeWithSelector(BattleRulesV3.NotBattle.selector, alice));
    rules.resolveRound(1, '', '');
  }

  // 一回合最重的情况（双方各出 3 张：主牌、带技能的辅助、带技能的普通牌；技能组合和三对属性组合都配上）要多少 gas
  function test_GasOfHeaviestRound() public {
    vm.startPrank(admin);
    rules.setComboEffects(IGNITE, HEAL, _effect(BattleRulesV3.EffectKind.Burn, 1, 1));
    rules.setComboEffects(IGNITE, RAGE, _effect(BattleRulesV3.EffectKind.Burn, 1, 1));
    rules.setComboEffects(HEAL, RAGE, _effect(BattleRulesV3.EffectKind.Burn, 1, 1));
    rules.setElementComboEffects(WOOD, FIRE, _effect(BattleRulesV3.EffectKind.Burn, 1, 1));
    rules.setElementComboEffects(WATER, FIRE, _effect(BattleRulesV3.EffectKind.WeakenDefense, 1, 1));
    rules.setElementComboEffects(WATER, WOOD, _effect(BattleRulesV3.EffectKind.BoostAttack, 1, 1));
    vm.stopPrank();
    uint256 id = _start();

    // 每方：火人攻 1 + 点火（4）、木灵辅助 3 + 治疗（5）、水灵防 1 + 强攻（4）= 13
    bytes memory move = _m(_ps(0, 1, 0, _u(1)), _sups(2, 3, 1, _u(1)), _ps(5, 0, 1, _u(1)));
    _roundUntilLastReveal(id, move, move);

    uint256 gasBefore = gasleft();
    _reveal(id, bob, move, 'salt-b');
    uint256 used = gasBefore - gasleft();
    console.log('heaviest v3 round, reveal + resolve gas:', used);
    assertLt(used, 3_000_000);
    assertEq(_state(id).round, 2);
  }

  // ---------------------------------------------------------------------------
  // v3：基础卡牌和三种新效果
  // ---------------------------------------------------------------------------

  // 新效果的编号（前端、后台按编号认）和检查：直接扣血当场生效（持续回合 0）、数值至少 1；
  // 几回合后治疗 / 回 Mana 至少 1 回合后、数值至少 1
  function test_V3EffectKindsAndValidation() public {
    assertEq(uint8(BattleRulesV3.EffectKind.DirectDamage), 11);
    assertEq(uint8(BattleRulesV3.EffectKind.DelayedHeal), 12);
    assertEq(uint8(BattleRulesV3.EffectKind.DelayedGainMana), 13);

    vm.startPrank(admin);
    vm.expectRevert(abi.encodeWithSelector(BattleRulesV3.InvalidEffect.selector, 0));
    rules.setSkillEffects(HEAL, _effect(BattleRulesV3.EffectKind.DirectDamage, 3, 1));
    vm.expectRevert(abi.encodeWithSelector(BattleRulesV3.InvalidEffect.selector, 0));
    rules.setSkillEffects(HEAL, _effect(BattleRulesV3.EffectKind.DirectDamage, 0, 0));
    vm.expectRevert(abi.encodeWithSelector(BattleRulesV3.InvalidEffect.selector, 0));
    rules.setSkillEffects(HEAL, _effect(BattleRulesV3.EffectKind.DelayedHeal, 5, 0));
    vm.expectRevert(abi.encodeWithSelector(BattleRulesV3.InvalidEffect.selector, 1));
    rules.setSkillEffects(
      HEAL,
      _effects(BattleRulesV3.EffectKind.DelayedHeal, 5, 2, BattleRulesV3.EffectKind.DelayedGainMana, 0, 2)
    );

    rules.setSkillEffects(
      HEAL,
      _effects(BattleRulesV3.EffectKind.DelayedHeal, 5, 2, BattleRulesV3.EffectKind.DelayedGainMana, 5, 2)
    );
    vm.stopPrank();

    BattleRulesV3.SkillEffect[] memory stored = rules.getSkillEffects(HEAL);
    assertEq(stored.length, 2);
    assertEq(uint8(stored[0].kind), uint8(BattleRulesV3.EffectKind.DelayedHeal));
    assertEq(uint8(stored[1].kind), uint8(BattleRulesV3.EffectKind.DelayedGainMana));
    assertEq(stored[1].duration, 2);
  }

  // 熔炼金水：直接扣血不看防御。alice 熔炼金水攻 1 + 技能（扣 3 + 2 → 10）；bob 星火防 5（扣 3 回 3 → 15）；
  // 金打火不在克制表里：攻击 1 被防御 5 挡住，直接扣血 3 照扣 → bob 97，受的伤记进 damageTaken
  function test_DirectDamageIgnoresDefense() public {
    _basicCards();
    uint256 id = _startBasic();
    _roundUntilLastReveal(id, _m(_ps(0, 1, 0, _u(1))), _m(_p(4, 0, 5)));

    vm.expectEmit(address(rules));
    emit BattleRulesV3.RoundResolved(
      id,
      1,
      [true, true],
      [int256(0), 3 * ONE],
      [100 * ONE, 97 * ONE],
      [int256(10), int256(15)],
      0
    );
    _reveal(id, bob, _m(_p(4, 0, 5)), 'salt-b');

    _assertHpMana(id, 0, 100 * ONE, 10);
    _assertHpMana(id, 1, 97 * ONE, 15);
  }

  // 直接扣血用 n 次扣 n 倍，组合里也能用。测试用：点火改成直接扣血 2（火人的点火一局 5 次、每回合最多 2 次、每次 1 Mana），
  // 金 + 木的属性组合配直接扣血 4
  function test_DirectDamageStacksAndWorksInCombos() public {
    _basicCards();
    vm.startPrank(admin);
    rules.setSkillEffects(IGNITE, _effect(BattleRulesV3.EffectKind.DirectDamage, 2, 0));
    rules.setElementComboEffects(METAL, WOOD, _effect(BattleRulesV3.EffectKind.DirectDamage, 4, 0));
    vm.stopPrank();
    uint256 id = _startBasic();

    // 第 1 回合：alice 火人攻 1 + 点火 ×2（扣 3 + 2 → 10）→ bob 受 1 + 2 × 2 = 5
    _round(id, _m(_ps(5, 1, 0, _u(2))), _idle());
    _assertHpMana(id, 1, 95 * ONE, 16);
    _assertHpMana(id, 0, 100 * ONE, 10);

    // 第 2 回合：alice 熔炼金水攻 1 + 技能、枝叶剑攻 1 + 技能（扣 5 + 4 → 1）→ 属性组合金 + 木触发；
    // bob 受攻击 1 + 1、直接扣血 3 + 2 + 4，共 11 → 84
    bytes memory move = _m(_ps(0, 1, 0, _u(1)), _ps(1, 1, 0, _u(1)));
    _roundUntilLastReveal(id, move, _idle());
    vm.expectEmit(address(rules));
    emit BattleRulesV3.ComboTriggered(id, 2, 0, true, METAL, WOOD);
    _reveal(id, bob, _idle(), 'salt-b');

    _assertHpMana(id, 1, 84 * ONE, 17);
    _assertHpMana(id, 0, 100 * ONE, 1);
  }

  // 直接扣血也能把 HP 打到 0：开局 HP 3，alice 熔炼金水防 1 + 技能 → bob 剩 0，alice 赢
  function test_DirectDamageCanWin() public {
    vm.prank(admin);
    rules.setSettings(BattleRulesV3.RuleSettings(3, 10, 13));
    _basicCards();
    uint256 id = _startBasic();
    _round(id, _m(_ps(0, 0, 1, _u(1))), _idle());

    assertEq(_state(id).players[1].hp, 0);
    CardBattle.Match memory m = battle.getMatch(id);
    assertEq(uint8(m.status), uint8(CardBattle.Status.Finished));
    assertEq(m.winner, alice);
  }

  // 黄土：第 1 回合用，第 3 回合（下下回合）才回 5 HP、5 Mana；到了那回合没出牌也生效，生效后去掉
  function test_DelayedHealAndManaTwoRoundsLater() public {
    _basicCards();
    uint256 id = _startBasic();

    // 第 1 回合：alice 黄土防 1 + 技能（扣 3、技能不耗 Mana、回 3 → 15）；bob 星火攻 5（→ 12）→ alice 受 5 − 1 = 4
    _round(id, _m(_ps(3, 0, 1, _u(1))), _m(_p(4, 5, 0)));
    _assertHpMana(id, 0, 96 * ONE, 15);
    BattleRulesV3.MatchState memory s = _state(id);
    assertEq(s.players[0].slots[3].pointsLeft, 0); // 原生值 1，用完了
    assertEq(s.players[0].effects.length, 2);
    assertEq(uint8(s.players[0].effects[0].kind), uint8(BattleRulesV3.EffectKind.DelayedHeal));
    assertEq(s.players[0].effects[0].value, 5);
    assertEq(s.players[0].effects[0].firstRound, 3);
    assertEq(s.players[0].effects[0].lastRound, 3);
    assertEq(uint8(s.players[0].effects[1].kind), uint8(BattleRulesV3.EffectKind.DelayedGainMana));

    // 第 2 回合：都不出牌，还没到 → alice 只 +1
    _round(id, _idle(), _idle());
    _assertHpMana(id, 0, 96 * ONE, 16);

    // 第 3 回合：都不出牌 → alice HP 96 + 5 = 101，Mana 16 + 5 + 1 = 22；效果用完去掉
    _round(id, _idle(), _idle());
    _assertHpMana(id, 0, 101 * ONE, 22);
    _assertHpMana(id, 1, 100 * ONE, 14);
    assertEq(_state(id).players[0].effects.length, 0);
  }

  // 到了生效的回合，被「不能行动」也照样回：第 1 回合 alice 用黄土，第 2 回合 bob 用水牢 → alice 第 3 回合不能出牌，
  // 但黄土照样回 5 HP、5 Mana
  function test_DelayedEffectsApplyWhileStunned() public {
    _basicCards();
    uint256 id = _startBasic();

    // 第 1 回合：alice 黄土防 1 + 技能（→ 15）；bob 不出牌（→ 16）
    _round(id, _m(_ps(3, 0, 1, _u(1))), _idle());
    // 第 2 回合：alice 不出牌（→ 16）；bob 水牢防 1 + 技能（扣 3 + 5、回 3 → 11）
    _round(id, _idle(), _m(_ps(2, 0, 1, _u(1))));
    _assertHpMana(id, 1, 100 * ONE, 11);

    // 第 3 回合：alice 想用星火攻 1，被不能行动 → 算没行动（+1），星火不扣原生值；黄土到了：HP 105，Mana 16 + 5 + 1 = 22
    _round(id, _m(_p(4, 1, 0)), _idle());
    _assertHpMana(id, 0, 105 * ONE, 22);
    _assertHpMana(id, 1, 100 * ONE, 12);
    assertEq(_state(id).players[0].slots[4].pointsLeft, 5);
  }

  // 到了生效的回合身上有重伤：治疗不生效，回 Mana 照常。测试用：坚守改成重伤 2 回合（金卫的坚守每次 1 Mana）
  function test_DelayedHealBlockedByGrievousWound() public {
    _basicCards();
    vm.prank(admin);
    rules.setSkillEffects(GUARD, _effect(BattleRulesV3.EffectKind.GrievousWound, 0, 2));
    uint256 id = _startBasic();

    // 第 1 回合：alice 黄土防 1 + 技能（→ 15）；bob 星火攻 5（→ 12）→ alice 受 4 → 96
    _round(id, _m(_ps(3, 0, 1, _u(1))), _m(_p(4, 5, 0)));
    // 第 2 回合：alice 不出牌（→ 16）；bob 金卫防 1 + 坚守（扣 3 + 1、回 3 → 11）→ alice 第 2、3 回合重伤
    _round(id, _idle(), _m(_ps(6, 0, 1, _u(1))));
    // 第 3 回合：都不出牌 → 黄土的治疗被重伤挡住，HP 还是 96；回 Mana 照常：16 + 5 + 1 = 22
    _round(id, _idle(), _idle());
    _assertHpMana(id, 0, 96 * ONE, 22);
    _assertHpMana(id, 1, 100 * ONE, 12);
  }

  // 水牢：一回合最多用 1 次（用 2 次算没行动）；用了以后对方下一回合不能出牌，再下一回合照常
  function test_WaterPrisonStunsNextRoundOnly() public {
    _basicCards();
    uint256 id = _startBasic();

    // 第 1 回合：bob 水牢防 1 + 技能 ×2 → 超过每回合 1 次，算没行动（+1 → 16），原生值、次数都不扣；alice 不出牌（→ 16）
    _round(id, _idle(), _m(_ps(2, 0, 1, _u(2))));
    _assertHpMana(id, 1, 100 * ONE, 16);
    assertEq(_state(id).players[1].slots[2].pointsLeft, 3);
    assertEq(_state(id).players[1].slots[2].usesLeft[0], 2);

    // 第 2 回合：bob 水牢防 1 + 技能（扣 3 + 5、回 3 → 11）；alice 星火攻 5（→ 13），这回合照常 → bob 受 5 − 1 = 4
    _round(id, _m(_p(4, 5, 0)), _m(_ps(2, 0, 1, _u(1))));
    _assertHpMana(id, 1, 96 * ONE, 11);
    _assertHpMana(id, 0, 100 * ONE, 13);

    // 第 3 回合：alice 不能行动，枝叶剑攻 1 算没行动（→ 14）；bob 不出牌（→ 12）
    _round(id, _m(_p(1, 1, 0)), _idle());
    _assertHpMana(id, 1, 96 * ONE, 12);
    _assertHpMana(id, 0, 100 * ONE, 14);

    // 第 4 回合：alice 又能出牌了：枝叶剑攻 1（→ 11）→ bob 受 1 → 95
    _round(id, _m(_p(1, 1, 0)), _idle());
    _assertHpMana(id, 1, 95 * ONE, 13);
    _assertHpMana(id, 0, 100 * ONE, 11);
  }

  // 星火：持续掉血 3，持续 2 回合（从用的那回合算）；「对方用金牌防御时额外伤害」就是火克金：
  // alice 星火攻 5 + 技能（扣 3 + 3 → 9）打 bob 熔炼金水防 5（扣 3 回 3 → 15）→ 攻击 5 × 1.2 = 6，防御 5 × 0.85 = 4.25，
  // 伤害 1.75；点燃的 3 不乘倍率 → bob 第 1 回合 95.25，第 2 回合再烧 3 → 92.25，第 3 回合不烧了
  function test_StarFireBurnsTwoRoundsAndCountersMetal() public {
    _basicCards();
    uint256 id = _startBasic();

    _round(id, _m(_ps(4, 5, 0, _u(1))), _m(_p(0, 0, 5)));
    _assertHpMana(id, 1, 952_500, 15);
    _assertHpMana(id, 0, 100 * ONE, 9);

    _round(id, _idle(), _idle());
    _assertHpMana(id, 1, 922_500, 16);

    _round(id, _idle(), _idle());
    _assertHpMana(id, 1, 922_500, 17);
    _assertHpMana(id, 0, 100 * ONE, 11);
  }

  /// @dev v1 的出牌格式（测试 v1 格式在 v3 对局里怎么处理）
  struct V1Play {
    uint8 slot;
    uint8 attack;
    uint8 defense;
    uint8[] skillUses;
  }

  struct V1Move {
    V1Play[] plays;
  }
}
