// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from 'forge-std/Test.sol';
import {console} from 'forge-std/console.sol';

import {AvaxGodsCardsV2} from '../contracts/AvaxGodsCardsV2.sol';
import {BattleRulesV1} from '../contracts/BattleRulesV1.sol';
import {CardBattle} from '../contracts/CardBattle.sol';

/// @dev 对战合约 + 规则合约 v1 的测试。每个数值都按 docs/对战改造-进度.md 的规则手算过，写在注释里
contract CardBattleTest is Test {
  AvaxGodsCardsV2 cards;
  CardBattle battle;
  BattleRulesV1 rules;

  address admin = makeAddr('admin');
  address alice = makeAddr('alice'); // 玩家 0（开房）
  address bob = makeAddr('bob'); // 玩家 1（加入）
  address carol = makeAddr('carol'); // 没注册

  string constant CID = 'bafkreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy';

  // 卡种：#1 火人、#2 草人、#3 法师、#4 白板；技能：1 点火、2 治疗、3 重伤、4 削弱、5 眩晕、6 回魔、7 吸魔
  uint256 constant FIRE_MAN = 1;
  uint256 constant GRASS_MAN = 2;
  uint256 constant MAGE = 3;
  uint256 constant BLANK = 4;

  // 每个测试前：部署三个合约并互相登记；alice、bob 注册，各有每种卡 8 张；配好技能效果
  function setUp() public {
    cards = new AvaxGodsCardsV2(admin);
    battle = new CardBattle(cards);
    rules = new BattleRulesV1(cards, address(battle));

    vm.prank(alice);
    cards.registerPlayer(unicode'爱丽丝');
    vm.prank(bob);
    cards.registerPlayer('Bob');

    vm.startPrank(admin);
    cards.addElement(unicode'火');
    cards.addElement(unicode'草');
    cards.addSkill(unicode'点火', '');
    cards.addSkill(unicode'治疗', '');
    cards.addSkill(unicode'重伤', '');
    cards.addSkill(unicode'削弱', '');
    cards.addSkill(unicode'眩晕', '');
    cards.addSkill(unicode'回魔', '');
    cards.addSkill(unicode'吸魔', '');

    // #1 火人：火，原生值 15，点火（5 次、每回合最多 2 次、每次耗 1）
    AvaxGodsCardsV2.CardSkill[] memory skills = new AvaxGodsCardsV2.CardSkill[](1);
    skills[0] = AvaxGodsCardsV2.CardSkill(1, 5, 2, 1, 0);
    cards.createCardType(_cardInput(unicode'火人', 1, 15, 0, skills));
    // #2 草人：草，原生值 15，额外出牌消耗 2，治疗（3 次、耗 2）、回魔（3 次、耗 0、每次回 2）
    skills = new AvaxGodsCardsV2.CardSkill[](2);
    skills[0] = AvaxGodsCardsV2.CardSkill(2, 3, 0, 2, 0);
    skills[1] = AvaxGodsCardsV2.CardSkill(6, 3, 0, 0, 2);
    cards.createCardType(_cardInput(unicode'草人', 2, 15, 2, skills));
    // #3 法师：火，原生值 15，重伤（3 次、耗 1）、削弱（3 次、耗 1）、眩晕（1 次、每回合 1 次、耗 3）、吸魔（3 次、耗 1）
    skills = new AvaxGodsCardsV2.CardSkill[](4);
    skills[0] = AvaxGodsCardsV2.CardSkill(3, 3, 0, 1, 0);
    skills[1] = AvaxGodsCardsV2.CardSkill(4, 3, 0, 1, 0);
    skills[2] = AvaxGodsCardsV2.CardSkill(5, 1, 1, 3, 0);
    skills[3] = AvaxGodsCardsV2.CardSkill(7, 3, 0, 1, 0);
    cards.createCardType(_cardInput(unicode'法师', 1, 15, 0, skills));
    // #4 白板：草，原生值 1，没有技能
    cards.createCardType(_cardInput(unicode'白板', 2, 1, 0, new AvaxGodsCardsV2.CardSkill[](0)));

    for (uint256 id = 1; id <= 4; id++) {
      cards.mint(alice, id, 8);
      cards.mint(bob, id, 8);
    }
    cards.setBattleContract(address(battle));
    battle.setRules(address(rules));

    rules.setSkillEffects(1, _effect(BattleRulesV1.EffectKind.Burn, 2, 2)); // 点火：每回合烧 2，持续 2 回合
    rules.setSkillEffects(2, _effect(BattleRulesV1.EffectKind.Heal, 5, 0)); // 治疗：回 5 HP
    rules.setSkillEffects(3, _effect(BattleRulesV1.EffectKind.GrievousWound, 0, 2)); // 重伤 2 回合
    BattleRulesV1.SkillEffect[] memory weaken = new BattleRulesV1.SkillEffect[](2);
    weaken[0] = BattleRulesV1.SkillEffect(BattleRulesV1.EffectKind.WeakenAttack, 4, 1);
    weaken[1] = BattleRulesV1.SkillEffect(BattleRulesV1.EffectKind.WeakenDefense, 4, 1);
    rules.setSkillEffects(4, weaken); // 削弱：攻防各 −4，1 回合
    rules.setSkillEffects(5, _effect(BattleRulesV1.EffectKind.Stun, 0, 2)); // 眩晕 2 回合
    rules.setSkillEffects(7, _effect(BattleRulesV1.EffectKind.DrainMana, 3, 1)); // 吸魔：扣 3 Mana
    vm.stopPrank();
  }

  // ---------------------------------------------------------------------------
  // 小工具
  // ---------------------------------------------------------------------------

  // 拼创建卡种的参数
  function _cardInput(string memory name, uint32 elementId, uint8 points, uint8 extraCost, AvaxGodsCardsV2.CardSkill[] memory skills)
    internal
    pure
    returns (AvaxGodsCardsV2.CardTypeInput memory input)
  {
    input.name = name;
    input.elementId = elementId;
    input.nativePoints = points;
    input.extraPlayCost = extraCost;
    input.skills = skills;
    input.maxSupply = 1000;
    input.metadataCID = CID;
  }

  // 只有一个效果的数组
  function _effect(BattleRulesV1.EffectKind kind, int32 value, uint8 duration)
    internal
    pure
    returns (BattleRulesV1.SkillEffect[] memory effects)
  {
    effects = new BattleRulesV1.SkillEffect[](1);
    effects[0] = BattleRulesV1.SkillEffect(kind, value, duration);
  }

  // 默认携带：火人 ×2、草人 ×2、法师 ×2、白板 ×2（slot 0、1 火人；2、3 草人；4、5 法师；6、7 白板）
  function _deck() internal pure returns (uint256[8] memory) {
    return [FIRE_MAN, FIRE_MAN, GRASS_MAN, GRASS_MAN, MAGE, MAGE, BLANK, BLANK];
  }

  // 8 张都是同一卡种
  function _deckOf(uint256 cardId) internal pure returns (uint256[8] memory deck) {
    for (uint256 i = 0; i < 8; i++) deck[i] = cardId;
  }

  // 一次不用技能的出牌
  function _p(uint8 slot, uint8 attack, uint8 defense) internal pure returns (BattleRulesV1.Play memory play) {
    play.slot = slot;
    play.attack = attack;
    play.defense = defense;
  }

  // 一次用技能的出牌：uses[k] = 这张牌第 k 个技能用几次
  function _ps(uint8 slot, uint8 attack, uint8 defense, uint8[] memory uses) internal pure returns (BattleRulesV1.Play memory play) {
    play = _p(slot, attack, defense);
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

  // [a, b, c, d]
  function _u(uint8 a, uint8 b, uint8 c, uint8 d) internal pure returns (uint8[] memory uses) {
    uses = new uint8[](4);
    uses[0] = a;
    uses[1] = b;
    uses[2] = c;
    uses[3] = d;
  }

  // 出一张牌的亮牌内容
  function _m(BattleRulesV1.Play memory a) internal pure returns (bytes memory) {
    BattleRulesV1.Play[] memory plays = new BattleRulesV1.Play[](1);
    plays[0] = a;
    return abi.encode(BattleRulesV1.Move(plays));
  }

  // 出两张牌的亮牌内容
  function _m(BattleRulesV1.Play memory a, BattleRulesV1.Play memory b) internal pure returns (bytes memory) {
    BattleRulesV1.Play[] memory plays = new BattleRulesV1.Play[](2);
    plays[0] = a;
    plays[1] = b;
    return abi.encode(BattleRulesV1.Move(plays));
  }

  // 出三张牌的亮牌内容
  function _m(BattleRulesV1.Play memory a, BattleRulesV1.Play memory b, BattleRulesV1.Play memory c)
    internal
    pure
    returns (bytes memory)
  {
    BattleRulesV1.Play[] memory plays = new BattleRulesV1.Play[](3);
    plays[0] = a;
    plays[1] = b;
    plays[2] = c;
    return abi.encode(BattleRulesV1.Move(plays));
  }

  // 不出牌（盖一个空的）
  function _idle() internal pure returns (bytes memory) {
    return '';
  }

  // alice 开房、bob 加入，返回对局编号
  function _start(uint256[8] memory deck0, uint256[8] memory deck1) internal returns (uint256 id) {
    vm.prank(alice);
    id = battle.createMatch(unicode'测试房间', deck0);
    vm.prank(bob);
    battle.joinMatch(id, deck1);
  }

  // 用默认携带开一局
  function _start() internal returns (uint256) {
    return _start(_deck(), _deck());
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

  // 时间往后拨 secs 秒。这个文件按 viaIR 编译，block.timestamp 会被缓存，所以用 vm.getBlockTimestamp 读真实时间
  function _wait(uint256 secs) internal {
    vm.warp(vm.getBlockTimestamp() + secs);
  }

  // 读规则合约里的对局状态
  function _state(uint256 id) internal view returns (BattleRulesV1.MatchState memory) {
    return rules.getMatchState(id);
  }

  // 检查一个玩家的 HP 和 Mana
  function _assertHpMana(uint256 id, uint256 seat, int256 hp, int256 mana) internal view {
    BattleRulesV1.MatchState memory s = _state(id);
    assertEq(s.players[seat].hp, hp, 'hp');
    assertEq(s.players[seat].mana, mana, 'mana');
  }

  // ---------------------------------------------------------------------------
  // 开房、取消、加入、锁卡
  // ---------------------------------------------------------------------------

  // 开房后卡牌锁住（带了几张锁几张），只能转出没锁的；取消后解锁
  function test_CreateLocksCardsAndCancelUnlocks() public {
    vm.prank(admin);
    cards.setTransfersEnabled(true);

    vm.prank(alice);
    uint256 id = battle.createMatch(unicode'房间', _deck());
    assertEq(id, 1);
    assertEq(battle.activeMatchOf(alice), 1);
    assertEq(uint8(battle.getMatch(id).status), uint8(CardBattle.Status.Waiting));
    assertEq(cards.lockedBalance(alice, FIRE_MAN), 2);
    assertEq(cards.transferableBalance(alice, FIRE_MAN), 6);

    vm.prank(alice);
    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCardsV2.CardsLockedInBattle.selector, alice, FIRE_MAN, 2));
    cards.safeTransferFrom(alice, bob, FIRE_MAN, 7, '');

    vm.prank(bob);
    vm.expectRevert(CardBattle.NotCreator.selector);
    battle.cancelMatch(id);

    vm.expectEmit(address(battle));
    emit CardBattle.MatchCancelled(id);
    vm.prank(alice);
    battle.cancelMatch(id);
    assertEq(uint8(battle.getMatch(id).status), uint8(CardBattle.Status.Cancelled));
    assertEq(battle.activeMatchOf(alice), 0);
    assertEq(cards.lockedBalance(alice, FIRE_MAN), 0);

    vm.prank(alice);
    cards.safeTransferFrom(alice, bob, FIRE_MAN, 8, '');
  }

  // 开房的各种检查：没设规则合约、房间名、没注册、卡种不能上场、张数不够、已经在对局里
  function test_CreateMatchValidation() public {
    CardBattle bare = new CardBattle(cards);
    vm.prank(alice);
    vm.expectRevert(CardBattle.RulesNotSet.selector);
    bare.createMatch('x', _deck());

    vm.prank(alice);
    vm.expectRevert(CardBattle.InvalidName.selector);
    battle.createMatch('', _deck());

    vm.prank(carol);
    vm.expectRevert(abi.encodeWithSelector(CardBattle.NotRegisteredPlayer.selector, carol));
    battle.createMatch('x', _deck());

    vm.prank(carol);
    cards.registerPlayer('Carol');
    vm.prank(admin);
    cards.mint(carol, FIRE_MAN, 1);
    vm.prank(carol);
    vm.expectRevert(abi.encodeWithSelector(CardBattle.NotEnoughCards.selector, FIRE_MAN, 8, 1));
    battle.createMatch('x', _deckOf(FIRE_MAN));

    vm.prank(admin);
    cards.setPlayable(BLANK, false);
    vm.prank(alice);
    vm.expectRevert(abi.encodeWithSelector(CardBattle.CardNotPlayable.selector, BLANK));
    battle.createMatch('x', _deck());

    vm.prank(alice);
    vm.expectRevert(abi.encodeWithSelector(CardBattle.CardNotPlayable.selector, 99));
    battle.createMatch('x', _deckOf(99));

    vm.prank(alice);
    battle.createMatch('x', _deckOf(FIRE_MAN));
    vm.prank(alice);
    vm.expectRevert(abi.encodeWithSelector(CardBattle.AlreadyInMatch.selector, alice, 1));
    battle.createMatch('y', _deckOf(FIRE_MAN));
  }

  // 加入的检查：不能加入自己的房间、对局已经开始、对局不存在
  function test_JoinMatchValidation() public {
    vm.prank(alice);
    uint256 id = battle.createMatch('x', _deck());

    vm.prank(alice);
    vm.expectRevert(CardBattle.CannotJoinOwnMatch.selector);
    battle.joinMatch(id, _deck());

    vm.prank(bob);
    battle.joinMatch(id, _deck());

    vm.prank(carol);
    cards.registerPlayer('Carol');
    vm.prank(carol);
    vm.expectRevert(abi.encodeWithSelector(CardBattle.WrongStatus.selector, id, CardBattle.Status.Active));
    battle.joinMatch(id, _deck());

    vm.prank(bob);
    vm.expectRevert(abi.encodeWithSelector(CardBattle.UnknownMatch.selector, 2));
    battle.joinMatch(2, _deck());
  }

  // 加入后对局开始：第 1 回合盖牌期 15 秒；双方 HP 100、Mana 15，每张牌原生值和技能次数满值
  function test_JoinStartsMatchWithFullState() public {
    uint256 id = _start();

    CardBattle.Match memory m = battle.getMatch(id);
    assertEq(uint8(m.status), uint8(CardBattle.Status.Active));
    assertEq(m.players[0], alice);
    assertEq(m.players[1], bob);
    assertEq(m.round, 1);
    assertEq(m.commitDeadline, block.timestamp + 30);
    assertEq(m.rules, address(rules));
    assertEq(battle.activeMatchOf(bob), id);

    BattleRulesV1.MatchState memory s = _state(id);
    assertTrue(s.started);
    assertEq(s.round, 1);
    for (uint256 p = 0; p < 2; p++) {
      assertEq(s.players[p].hp, 100);
      assertEq(s.players[p].mana, 15);
      assertEq(s.players[p].slots.length, 8);
      assertEq(s.players[p].slots[0].cardId, FIRE_MAN);
      assertEq(s.players[p].slots[0].pointsLeft, 15);
      assertEq(s.players[p].slots[0].usesLeft[0], 5);
      assertEq(s.players[p].slots[4].usesLeft.length, 4);
      assertEq(s.players[p].slots[6].pointsLeft, 1);
      assertEq(s.players[p].slots[6].usesLeft.length, 0);
    }
  }

  // 每局开房时记下规则合约；换规则合约只影响之后开房的对局
  function test_RulesSnapshotPerMatch() public {
    uint256 id = _start();
    BattleRulesV1 rules2 = new BattleRulesV1(cards, address(battle));
    vm.prank(admin);
    battle.setRules(address(rules2));
    assertEq(battle.getMatch(id).rules, address(rules));

    vm.prank(alice);
    battle.forfeit(id);
    uint256 id2 = _start();
    assertEq(battle.getMatch(id2).rules, address(rules2));
    assertTrue(rules2.getMatchState(id2).started);
  }

  // ---------------------------------------------------------------------------
  // 回合结算
  // ---------------------------------------------------------------------------

  // 伤害 = 攻击 − 对方防御；出牌扣 3；只分防御的牌回 3
  function test_BasicDamageAndMana() public {
    uint256 id = _start();
    // alice：火人攻 5（扣 3 → 12）；bob：火人防 3（扣 3、回 3 → 15）；bob 受 5 − 3 = 2
    _round(id, _m(_p(0, 5, 0)), _m(_p(0, 0, 3)));

    _assertHpMana(id, 0, 100, 12);
    _assertHpMana(id, 1, 98, 15);
    BattleRulesV1.MatchState memory s = _state(id);
    assertEq(s.players[0].slots[0].pointsLeft, 10);
    assertEq(s.players[1].slots[0].pointsLeft, 12);
    assertEq(s.round, 2);
    assertEq(battle.getMatch(id).round, 2);
  }

  // 点火：本回合就烧，持续 2 回合；用 2 次就烧双倍（合成一条记录）
  function test_BurnStartsThisRoundAndLasts() public {
    uint256 id = _start();
    // alice：火人防 1 + 点火 ×2（扣 3 + 2 = 5，回 3 → 13）；bob 不出牌（+1 → 16）；bob 本回合烧 2 × 2 = 4
    _round(id, _m(_ps(0, 0, 1, _u(2))), _idle());
    _assertHpMana(id, 0, 100, 13);
    _assertHpMana(id, 1, 96, 16);
    BattleRulesV1.ActiveEffect[] memory effects = _state(id).players[1].effects;
    assertEq(effects.length, 1);
    assertEq(effects[0].value, 4);
    assertEq(effects[0].lastRound, 2);
    assertEq(_state(id).players[0].slots[0].usesLeft[0], 3);

    _round(id, _idle(), _idle()); // 第 2 回合还烧 4
    _assertHpMana(id, 1, 92, 17);
    assertEq(_state(id).players[1].effects.length, 0);

    _round(id, _idle(), _idle()); // 第 3 回合不烧了
    _assertHpMana(id, 1, 92, 18);
  }

  // 技能每回合上限：点火每回合最多 2 次，用 3 次 → 本回合不合法、算没行动
  function test_SkillPerRoundLimit() public {
    uint256 id = _start();
    _round(id, _m(_ps(0, 0, 1, _u(3))), _idle());
    _assertHpMana(id, 0, 100, 16);
    assertEq(_state(id).players[0].slots[0].pointsLeft, 15);
    assertEq(_state(id).players[0].slots[0].usesLeft[0], 5);
  }

  // 治疗回 HP；同一回合被挂上重伤，治疗就不生效
  function test_HealBlockedByGrievousWound() public {
    uint256 id = _start();
    // 第 1 回合：bob 火人攻 10（→ 12）；alice 不出（→ 16），HP 90
    _round(id, _idle(), _m(_p(0, 10, 0)));
    _assertHpMana(id, 0, 90, 16);
    // 第 2 回合：alice 草人防 1 + 治疗（扣 3 + 2 + 2 = 7，回 3 → 12），HP 95；bob 不出（→ 13）
    _round(id, _m(_ps(2, 0, 1, _u(1))), _idle());
    _assertHpMana(id, 0, 95, 12);
    // 第 3 回合：alice 同样治疗（→ 8）；bob 法师防 1 + 重伤（扣 4，回 3 → 12）→ alice 的治疗不生效
    _round(id, _m(_ps(2, 0, 1, _u(1))), _m(_ps(4, 0, 1, _u(1))));
    _assertHpMana(id, 0, 95, 8);
    _assertHpMana(id, 1, 100, 12);
  }

  // 削弱本回合就生效：alice 攻 10 被削 4，bob 受 6；alice 的防御被削到 0
  function test_WeakenAppliesThisRound() public {
    uint256 id = _start();
    // bob：法师攻 1 + 削弱（扣 4 → 11）
    _round(id, _m(_p(0, 10, 0)), _m(_ps(4, 1, 0, _u(0, 1))));
    _assertHpMana(id, 1, 94, 11);
    _assertHpMana(id, 0, 99, 12);
    assertEq(_state(id).players[0].effects.length, 0); // 1 回合的效果结算完就去掉
  }

  // 眩晕（用户 10-26 定）：命中的那一回合照常（攻防按分配的算、技能照常生效），
  // 从下一回合起按持续回合数（2）不能出牌，再下一回合恢复
  function test_StunStartsNextRound() public {
    uint256 id = _start();
    // 第 1 回合：alice 火人攻 10 + 点火（扣 4 → 11）；bob 法师防 1 + 眩晕（扣 6，回 3 → 12）
    // alice 被命中但本回合照常：bob 烧 2、受 10 − 1 = 9 → 89
    _round(id, _m(_ps(0, 10, 0, _u(1))), _m(_ps(4, 0, 1, _u(0, 0, 1, 0))));
    _assertHpMana(id, 0, 100, 11);
    _assertHpMana(id, 1, 89, 12);
    assertEq(_state(id).players[0].slots[0].pointsLeft, 5);
    BattleRulesV1.ActiveEffect[] memory effects = _state(id).players[0].effects;
    assertEq(effects.length, 1);
    assertEq(uint8(effects[0].kind), uint8(BattleRulesV1.EffectKind.Stun));
    assertEq(effects[0].firstRound, 2);
    assertEq(effects[0].lastRound, 3);
    // 第 2 回合：alice 不能出牌（→ 12），原生值不扣；bob 还在烧 → 87
    _round(id, _m(_p(0, 5, 0)), _idle());
    _assertHpMana(id, 0, 100, 12);
    _assertHpMana(id, 1, 87, 13);
    assertEq(_state(id).players[0].slots[0].pointsLeft, 5);
    // 第 3 回合：alice 还是不能出牌（→ 13）；点火到期，bob 不烧了
    _round(id, _m(_p(0, 5, 0)), _idle());
    _assertHpMana(id, 0, 100, 13);
    _assertHpMana(id, 1, 87, 14);
    assertEq(_state(id).players[0].effects.length, 0);
    // 第 4 回合：恢复，alice 攻 5（→ 10），bob 受 5
    _round(id, _m(_p(0, 5, 0)), _idle());
    _assertHpMana(id, 0, 100, 10);
    _assertHpMana(id, 1, 82, 15);
  }

  // 吸魔：本回合就扣对方 3 Mana
  function test_DrainManaThisRound() public {
    uint256 id = _start();
    // bob：法师防 1 + 吸魔（扣 4，回 3 → 14）；alice 15 − 3 + 1（没行动）= 13
    _round(id, _idle(), _m(_ps(4, 0, 1, _u(0, 0, 0, 1))));
    _assertHpMana(id, 0, 100, 13);
    _assertHpMana(id, 1, 100, 14);
  }

  // 回魔：只分防御时回 3 + 2 × 次数；分了攻击就不回
  function test_RestoreSkillOnlyOnFullDefense() public {
    uint256 id = _start();
    // 草人防 2 + 回魔 ×2：扣 3 + 2 = 5，回 3 + 4 = 7 → 17
    _round(id, _m(_ps(2, 0, 2, _u(0, 2))), _idle());
    _assertHpMana(id, 0, 100, 17);
    // 草人攻 1 防 1 + 回魔 ×1：扣 5，不回 → 12；bob 受 1
    _round(id, _m(_ps(3, 1, 1, _u(0, 1))), _idle());
    _assertHpMana(id, 0, 100, 12);
    _assertHpMana(id, 1, 99, 17);
    assertEq(_state(id).players[0].slots[3].usesLeft[1], 2);
  }

  // 各种不合法的出牌都算没行动：+1 Mana，原生值和技能次数都不扣
  function test_InvalidMovesCountAsNoAction() public {
    uint256 id = _start();
    // Mana 不够：眩晕 6 + 眩晕 6 + 治疗 7 = 19 > 15
    _round(id, _m(_ps(4, 0, 1, _u(0, 0, 1, 0)), _ps(5, 0, 1, _u(0, 0, 1, 0)), _ps(2, 0, 1, _u(1))), _idle());
    _assertHpMana(id, 0, 100, 16);
    _round(id, _m(_p(0, 1, 0), _p(0, 1, 0)), _idle()); // 同一张牌出两次
    _round(id, _m(_p(0, 0, 0)), _idle()); // 一点原生值都不分
    _round(id, _m(_p(6, 1, 1)), _idle()); // 白板只有 1 点，分了 2 点
    _round(id, _m(_ps(6, 0, 1, _u(1))), _idle()); // 白板没有技能
    _round(id, _m(_p(8, 1, 0)), _idle()); // 没有第 9 张牌
    _assertHpMana(id, 0, 100, 21);
    _assertHpMana(id, 1, 100, 21);

    BattleRulesV1.MatchState memory s = _state(id);
    assertEq(s.players[0].slots[0].pointsLeft, 15);
    assertEq(s.players[0].slots[4].usesLeft[2], 1);
    assertEq(s.players[0].slots[6].pointsLeft, 1);
  }

  // 格式不对的亮牌（解不开、超过 3 张）按没行动处理，事件里标出来
  function test_MalformedMoveIsNoAction() public {
    uint256 id = _start();
    bytes memory garbage = hex'1234';
    _commit(id, alice, garbage, 'a');
    _commit(id, bob, _idle(), 'b');

    vm.expectEmit(address(battle));
    emit CardBattle.MoveRevealed(id, 1, alice, garbage, false);
    _reveal(id, alice, garbage, 'a');
    _reveal(id, bob, _idle(), 'b');
    _assertHpMana(id, 0, 100, 16);

    BattleRulesV1.Play[] memory four = new BattleRulesV1.Play[](4);
    for (uint8 i = 0; i < 4; i++) four[i] = _p(i, 1, 0);
    bytes memory tooMany = abi.encode(BattleRulesV1.Move(four));
    _round(id, tooMany, _idle());
    _assertHpMana(id, 0, 100, 17);
    _assertHpMana(id, 1, 100, 17);
  }

  // 出牌加成每次出都加；重伤时 HP 加成不生效（攻击、Mana 加成照常）
  function test_CardBonusEachPlay() public {
    vm.prank(admin);
    rules.setCardBonus(FIRE_MAN, BattleRulesV1.CardBonus(2, 1, 3, 0));
    uint256 id = _start();

    // alice 火人攻 1：扣 3 加 1 → 13，HP +2 → 102，攻击 1 + 3 = 4
    _round(id, _m(_p(0, 1, 0)), _idle());
    _assertHpMana(id, 0, 102, 13);
    _assertHpMana(id, 1, 96, 16);
    _round(id, _m(_p(0, 1, 0)), _idle());
    _assertHpMana(id, 0, 104, 11);
    _assertHpMana(id, 1, 92, 17);
    // bob 法师防 1 + 重伤（扣 4，回 3 → 16）：alice 的 HP 加成不生效；bob 受 4 − 1 = 3
    _round(id, _m(_p(0, 1, 0)), _m(_ps(4, 0, 1, _u(1))));
    _assertHpMana(id, 0, 104, 9);
    _assertHpMana(id, 1, 89, 16);
  }

  // 后台改数值只影响之后开局的对局：这局一直按开局时的版本算
  function test_ConfigChangesOnlyAffectNewMatches() public {
    vm.prank(admin);
    rules.setCardBonus(FIRE_MAN, BattleRulesV1.CardBonus(0, 0, 10, 0));
    uint64 versionAtStart = rules.configVersion();
    uint256 id = _start();
    assertEq(_state(id).configVersion, versionAtStart);

    vm.prank(admin);
    rules.setCardBonus(FIRE_MAN, BattleRulesV1.CardBonus(0, 0, 0, 0));
    assertEq(rules.getCardBonus(FIRE_MAN).attack, 0);
    assertEq(rules.getCardBonusAt(FIRE_MAN, versionAtStart).attack, 10);

    _round(id, _m(_p(0, 1, 0)), _idle()); // 还是 1 + 10
    _assertHpMana(id, 1, 89, 16);

    vm.prank(alice);
    battle.forfeit(id);
    uint256 id2 = _start();
    _round(id2, _m(_p(0, 1, 0)), _idle()); // 新对局按新值：1
    _assertHpMana(id2, 1, 99, 16);
  }

  // 技能组合：同一回合用了点火和治疗，额外烧 5（设置时不分先后）
  function test_ComboEffect() public {
    vm.prank(admin);
    rules.setComboEffects(2, 1, _effect(BattleRulesV1.EffectKind.Burn, 5, 1));
    BattleRulesV1.ComboPair[] memory pairs = rules.getComboPairs();
    assertEq(pairs.length, 1);
    assertEq(pairs[0].skillA, 1);
    assertEq(pairs[0].skillB, 2);
    assertEq(rules.getComboEffects(1, 2)[0].value, 5);

    uint256 id = _start();
    // alice：火人防 1 + 点火（扣 4，回 3）、草人防 1 + 治疗（扣 7，回 3）→ 15 − 11 + 6 = 10，HP 100 + 5
    // bob：点火 2 + 组合 5 = 7
    _round(id, _m(_ps(0, 0, 1, _u(1)), _ps(2, 0, 1, _u(1))), _idle());
    _assertHpMana(id, 0, 105, 10);
    _assertHpMana(id, 1, 93, 16);
  }

  // ---------------------------------------------------------------------------
  // 胜负
  // ---------------------------------------------------------------------------

  // HP 归零就输，对局结束、卡牌解锁
  function test_WinByHp() public {
    vm.prank(admin);
    rules.setCardBonus(FIRE_MAN, BattleRulesV1.CardBonus(0, 0, 50, 0));
    uint256 id = _start();

    _round(id, _m(_p(0, 15, 0)), _idle()); // 65 → bob 35
    _assertHpMana(id, 1, 35, 16);

    _commit(id, alice, _m(_p(1, 15, 0)), 'a');
    _commit(id, bob, _idle(), 'b');
    _reveal(id, alice, _m(_p(1, 15, 0)), 'a');
    vm.expectEmit(address(battle));
    emit CardBattle.MatchEnded(id, alice, CardBattle.EndReason.Rules);
    _reveal(id, bob, _idle(), 'b');

    CardBattle.Match memory m = battle.getMatch(id);
    assertEq(uint8(m.status), uint8(CardBattle.Status.Finished));
    assertEq(m.winner, alice);
    assertEq(battle.activeMatchOf(alice), 0);
    assertEq(battle.activeMatchOf(bob), 0);
    assertEq(cards.lockedBalance(alice, FIRE_MAN), 0);
  }

  // 双方同一回合 HP 归零算平局
  function test_DrawWhenBothDie() public {
    vm.prank(admin);
    rules.setCardBonus(FIRE_MAN, BattleRulesV1.CardBonus(0, 0, 50, 0));
    uint256 id = _start();
    _round(id, _m(_p(0, 15, 0)), _m(_p(0, 15, 0)));
    _round(id, _m(_p(1, 15, 0)), _m(_p(1, 15, 0)));

    CardBattle.Match memory m = battle.getMatch(id);
    assertEq(uint8(m.status), uint8(CardBattle.Status.Finished));
    assertEq(m.winner, address(0));
    assertEq(uint8(m.endReason), uint8(CardBattle.EndReason.Rules));
  }

  // 双方的牌全部打完还没分胜负 → 终局判定比 HP
  function test_FinalJudgeWhenAllCardsUsed() public {
    uint256 id = _start(_deckOf(BLANK), _deckOf(BLANK));
    _round(id, _m(_p(0, 1, 0)), _idle()); // bob 受 1
    _round(id, _m(_p(1, 0, 1), _p(2, 0, 1), _p(3, 0, 1)), _m(_p(0, 0, 1), _p(1, 0, 1), _p(2, 0, 1)));
    _round(id, _m(_p(4, 0, 1), _p(5, 0, 1), _p(6, 0, 1)), _m(_p(3, 0, 1), _p(4, 0, 1), _p(5, 0, 1)));
    assertEq(uint8(battle.getMatch(id).status), uint8(CardBattle.Status.Active));
    _round(id, _m(_p(7, 0, 1)), _m(_p(6, 0, 1), _p(7, 0, 1)));

    CardBattle.Match memory m = battle.getMatch(id);
    assertEq(uint8(m.status), uint8(CardBattle.Status.Finished));
    assertEq(m.winner, alice); // 100 > 99
  }

  // 打满 30 回合进入终局判定（双方一直不出牌，HP 一样 → 平局）
  function test_FinalJudgeAtMaxRounds() public {
    uint256 id = _start();
    for (uint256 i = 0; i < 29; i++) _round(id, _idle(), _idle());
    assertEq(uint8(battle.getMatch(id).status), uint8(CardBattle.Status.Active));
    assertEq(battle.getMatch(id).round, 30);

    _round(id, _idle(), _idle());
    CardBattle.Match memory m = battle.getMatch(id);
    assertEq(uint8(m.status), uint8(CardBattle.Status.Finished));
    assertEq(m.winner, address(0));
    assertEq(_state(id).players[0].mana, 45); // 15 + 30 × 1
  }

  // 认输：对手获胜，卡牌解锁
  function test_Forfeit() public {
    uint256 id = _start();
    vm.prank(carol);
    vm.expectRevert(abi.encodeWithSelector(CardBattle.NotInMatch.selector, carol));
    battle.forfeit(id);

    vm.prank(bob);
    battle.forfeit(id);
    CardBattle.Match memory m = battle.getMatch(id);
    assertEq(m.winner, alice);
    assertEq(uint8(m.endReason), uint8(CardBattle.EndReason.Forfeit));
    assertEq(battle.activeMatchOf(bob), 0);
  }

  // ---------------------------------------------------------------------------
  // 超时和不亮牌
  // ---------------------------------------------------------------------------

  // 双方都不盖牌：每过一个盖牌期任何人都能推进（算没行动 +1 Mana）；连续 3 回合双方同时到上限 → 平局
  function test_BothTimeoutEndsInDraw() public {
    uint256 id = _start();
    vm.prank(carol);
    vm.expectRevert(CardBattle.NothingToSettle.selector);
    battle.settle(id);

    for (uint256 i = 1; i <= 2; i++) {
      _wait(31);
      vm.prank(carol);
      battle.settle(id);
      assertEq(battle.getMatch(id).round, i + 1);
      assertEq(battle.getMatch(id).timeouts[0], i);
    }
    _assertHpMana(id, 0, 100, 17);

    _wait(31);
    battle.settle(id);
    CardBattle.Match memory m = battle.getMatch(id);
    assertEq(uint8(m.status), uint8(CardBattle.Status.Finished));
    assertEq(m.winner, address(0));
    assertEq(uint8(m.endReason), uint8(CardBattle.EndReason.Timeout));
  }

  // 只有 bob 不盖牌：alice 等盖牌期过了亮牌就结算；bob 中间盖过一次，连续次数清零；连续 3 回合超时判负
  function test_OneSidedTimeoutLoses() public {
    uint256 id = _start();
    // 第 1 回合 bob 超时
    _commit(id, alice, _idle(), 'a');
    _wait(31);
    _reveal(id, alice, _idle(), 'a');
    assertEq(battle.getMatch(id).timeouts[1], 1);
    // 第 2 回合 bob 盖了 → 清零
    _round(id, _idle(), _idle());
    assertEq(battle.getMatch(id).timeouts[1], 0);
    // 第 3、4、5 回合 bob 超时 → 第 5 回合判负
    for (uint256 i = 0; i < 3; i++) {
      _commit(id, alice, _idle(), 'a');
      _wait(31);
      _reveal(id, alice, _idle(), 'a');
    }
    CardBattle.Match memory m = battle.getMatch(id);
    assertEq(uint8(m.status), uint8(CardBattle.Status.Finished));
    assertEq(m.winner, alice);
    assertEq(uint8(m.endReason), uint8(CardBattle.EndReason.Timeout));
  }

  // 管理员把超时上限改成 1：一次没盖牌就输
  function test_TimeoutLimitIsAdjustable() public {
    vm.expectEmit(address(battle));
    emit CardBattle.TimeoutLimitChanged(1);
    vm.prank(admin);
    battle.setTimeoutLimit(1);

    uint256 id = _start();
    _commit(id, bob, _idle(), 'b');
    _wait(31);
    _reveal(id, bob, _idle(), 'b');
    assertEq(battle.getMatch(id).winner, bob);
  }

  // 盖了牌不亮：亮牌期过了，任何人推进 → 没亮的一方判负；双方都没亮 → 平局
  function test_NoRevealLoses() public {
    uint256 id = _start();
    _commit(id, alice, _idle(), 'a');
    _commit(id, bob, _idle(), 'b');
    _reveal(id, alice, _idle(), 'a');

    vm.prank(carol);
    vm.expectRevert(CardBattle.NothingToSettle.selector);
    battle.settle(id);

    _wait(16);
    battle.settle(id);
    CardBattle.Match memory m = battle.getMatch(id);
    assertEq(m.winner, alice);
    assertEq(uint8(m.endReason), uint8(CardBattle.EndReason.NoReveal));

    uint256 id2 = _start();
    _commit(id2, alice, _idle(), 'a');
    _commit(id2, bob, _idle(), 'b');
    _wait(16);
    battle.settle(id2);
    assertEq(battle.getMatch(id2).winner, address(0));
  }

  // 盖牌 / 亮牌的各种错误
  function test_CommitRevealErrors() public {
    vm.prank(alice);
    uint256 id = battle.createMatch('x', _deck());
    vm.prank(alice);
    vm.expectRevert(abi.encodeWithSelector(CardBattle.WrongStatus.selector, id, CardBattle.Status.Waiting));
    battle.commitMove(id, bytes32(uint256(1)));
    vm.prank(bob);
    battle.joinMatch(id, _deck());

    vm.prank(alice);
    vm.expectRevert(CardBattle.EmptyCommit.selector);
    battle.commitMove(id, bytes32(0));

    vm.prank(carol);
    vm.expectRevert(abi.encodeWithSelector(CardBattle.NotInMatch.selector, carol));
    battle.commitMove(id, bytes32(uint256(1)));

    vm.prank(alice);
    vm.expectRevert(CardBattle.NothingToReveal.selector);
    battle.revealMove(id, _idle(), 'a');

    _commit(id, alice, _idle(), 'a');
    vm.prank(alice);
    vm.expectRevert(CardBattle.AlreadyCommitted.selector);
    battle.commitMove(id, bytes32(uint256(1)));

    vm.prank(alice);
    vm.expectRevert(CardBattle.RevealNotOpen.selector); // bob 还没盖、盖牌期也没过
    battle.revealMove(id, _idle(), 'a');

    _commit(id, bob, _idle(), 'b');
    vm.prank(alice);
    vm.expectRevert(CardBattle.CommitMismatch.selector);
    battle.revealMove(id, _idle(), 'wrong salt');

    vm.prank(alice);
    vm.expectRevert(CardBattle.CommitMismatch.selector);
    battle.revealMove(id, _m(_p(0, 1, 0)), 'a'); // 换了出牌内容

    _wait(16);
    vm.prank(alice);
    vm.expectRevert(CardBattle.RevealClosed.selector);
    battle.revealMove(id, _idle(), 'a');

    battle.settle(id); // 双方都没亮 → 平局
    uint256 id2 = _start();
    _wait(31);
    vm.prank(alice);
    vm.expectRevert(CardBattle.CommitClosed.selector);
    battle.commitMove(id2, bytes32(uint256(1)));
  }

  // ---------------------------------------------------------------------------
  // 管理员、权限
  // ---------------------------------------------------------------------------

  // 对战合约的管理员设置：只有卡牌合约的管理员能改；交接后跟着变
  function test_BattleAdminFollowsCardsAdmin() public {
    vm.prank(alice);
    vm.expectRevert(abi.encodeWithSelector(CardBattle.NotAdmin.selector, alice));
    battle.setTimeoutLimit(5);

    vm.prank(admin);
    vm.expectRevert(abi.encodeWithSelector(CardBattle.InvalidRules.selector, carol));
    battle.setRules(carol);

    vm.prank(admin);
    vm.expectRevert(CardBattle.InvalidTimeoutLimit.selector);
    battle.setTimeoutLimit(0);

    vm.prank(admin);
    cards.transferOwnership(alice);
    vm.prank(alice);
    cards.acceptOwnership();

    vm.prank(alice);
    battle.setTimeoutLimit(5);
    assertEq(battle.timeoutLimit(), 5);
    vm.prank(admin);
    vm.expectRevert(abi.encodeWithSelector(CardBattle.NotAdmin.selector, admin));
    battle.setTimeoutLimit(3);
    vm.prank(alice);
    rules.setCardBonus(FIRE_MAN, BattleRulesV1.CardBonus(1, 0, 0, 0));
  }

  // 规则合约的表：只有管理员能改；卡种、技能要存在；效果的数值和持续回合要合理
  function test_RulesConfigValidation() public {
    BattleRulesV1.SkillEffect[] memory burn = _effect(BattleRulesV1.EffectKind.Burn, 1, 1);

    vm.prank(alice);
    vm.expectRevert(abi.encodeWithSelector(BattleRulesV1.NotAdmin.selector, alice));
    rules.setSkillEffects(1, burn);

    vm.startPrank(admin);
    vm.expectRevert(abi.encodeWithSelector(BattleRulesV1.UnknownCard.selector, 99));
    rules.setCardBonus(99, BattleRulesV1.CardBonus(0, 0, 0, 0));
    vm.expectRevert(abi.encodeWithSelector(BattleRulesV1.UnknownSkill.selector, uint32(99)));
    rules.setSkillEffects(99, burn);
    vm.expectRevert(abi.encodeWithSelector(BattleRulesV1.SameSkill.selector, uint32(1)));
    rules.setComboEffects(1, 1, burn);
    vm.expectRevert(BattleRulesV1.TooManyEffects.selector);
    rules.setSkillEffects(1, new BattleRulesV1.SkillEffect[](4));

    vm.expectRevert(abi.encodeWithSelector(BattleRulesV1.InvalidEffect.selector, 0));
    rules.setSkillEffects(1, _effect(BattleRulesV1.EffectKind.None, 1, 1));
    vm.expectRevert(abi.encodeWithSelector(BattleRulesV1.InvalidEffect.selector, 0));
    rules.setSkillEffects(1, _effect(BattleRulesV1.EffectKind.Heal, 5, 1)); // 治疗要当场生效
    vm.expectRevert(abi.encodeWithSelector(BattleRulesV1.InvalidEffect.selector, 0));
    rules.setSkillEffects(1, _effect(BattleRulesV1.EffectKind.Burn, 0, 1)); // 数值要大于 0
    vm.expectRevert(abi.encodeWithSelector(BattleRulesV1.InvalidEffect.selector, 0));
    rules.setSkillEffects(1, _effect(BattleRulesV1.EffectKind.Burn, 10_001, 1)); // 数值最大 10000
    vm.expectRevert(abi.encodeWithSelector(BattleRulesV1.InvalidEffect.selector, 0));
    rules.setSkillEffects(1, _effect(BattleRulesV1.EffectKind.Burn, 2, 0)); // 至少持续 1 回合
    vm.expectRevert(abi.encodeWithSelector(BattleRulesV1.InvalidEffect.selector, 0));
    rules.setSkillEffects(1, _effect(BattleRulesV1.EffectKind.Stun, 1, 1)); // 眩晕没有数值

    uint64 before = rules.configVersion();
    rules.setSkillEffects(1, new BattleRulesV1.SkillEffect[](0)); // 清空
    vm.stopPrank();
    assertEq(rules.configVersion(), before + 1);
    assertEq(rules.getSkillEffects(1).length, 0);
    assertEq(rules.getSkillEffectsAt(1, before)[0].value, 2); // 历史还在
  }

  // 规则合约的开局和结算只有对战合约能调
  function test_RulesOnlyCallableByBattle() public {
    vm.prank(alice);
    vm.expectRevert(abi.encodeWithSelector(BattleRulesV1.NotBattle.selector, alice));
    rules.startMatch(1, _deck(), _deck());

    vm.prank(alice);
    vm.expectRevert(abi.encodeWithSelector(BattleRulesV1.NotBattle.selector, alice));
    rules.resolveRound(1, '', '');
  }

  // 大厅列表分页
  function test_GetMatchesPagination() public {
    vm.prank(alice);
    battle.createMatch('a', _deck());
    vm.prank(bob);
    battle.createMatch('b', _deck());

    assertEq(battle.matchCount(), 2);
    assertEq(battle.getMatches(1, 10).length, 2);
    CardBattle.Match[] memory second = battle.getMatches(2, 1);
    assertEq(second.length, 1);
    assertEq(second[0].name, 'b');
    assertEq(battle.getMatches(3, 1).length, 0);
    assertEq(battle.getMatches(1, 0).length, 0);
  }

  // 技能一回合用 255 次：效果合成一条记录（烧 2 × 255 = 510），结算的 gas 不会跟着次数暴涨
  function test_ManyUsesOfOneSkillStayCheap() public {
    AvaxGodsCardsV2.CardSkill[] memory skills = new AvaxGodsCardsV2.CardSkill[](1);
    skills[0] = AvaxGodsCardsV2.CardSkill(1, 255, 0, 0, 0); // 点火 255 次、每回合不限、不耗 Mana
    vm.startPrank(admin);
    uint256 combo = cards.createCardType(_cardInput(unicode'连击', 1, 15, 0, skills));
    cards.mint(alice, combo, 8);
    vm.stopPrank();

    uint256 id = _start(_deckOf(combo), _deck());
    bytes memory move = _m(_ps(0, 0, 1, _u(255)));
    _commit(id, alice, move, 'a');
    _commit(id, bob, _idle(), 'b');
    _reveal(id, alice, move, 'a');

    uint256 gasBefore = gasleft();
    _reveal(id, bob, _idle(), 'b');
    uint256 used = gasBefore - gasleft();
    console.log('255 uses of one skill, reveal + resolve gas:', used);
    assertLt(used, 1_000_000);
    assertEq(battle.getMatch(id).winner, alice); // bob 100 − 510 < 0
  }

  // 加入对局（规则合约建初始状态：读 16 张牌的卡种、写 HP / Mana / 原生值 / 技能次数）要多少 gas
  function test_GasOfJoin() public {
    vm.prank(alice);
    uint256 id = battle.createMatch('x', _deck());
    uint256 gasBefore = gasleft();
    vm.prank(bob);
    battle.joinMatch(id, _deck());
    uint256 used = gasBefore - gasleft();
    console.log('joinMatch gas:', used);
    assertLt(used, 5_000_000);
  }

  // 一回合最重的情况（双方各出 3 张、都用技能）结算要多少 gas
  function test_GasOfHeaviestRound() public {
    uint256 id = _start();
    // 每方：火人攻 1 + 点火（4）、草人防 1 + 治疗 + 回魔（7）、法师攻 1 + 削弱（4）= 15
    bytes memory move = _m(_ps(0, 1, 0, _u(1)), _ps(2, 0, 1, _u(1, 1)), _ps(4, 1, 0, _u(0, 1)));
    _commit(id, alice, move, 'a');
    _commit(id, bob, move, 'b');
    _reveal(id, alice, move, 'a');

    uint256 gasBefore = gasleft();
    _reveal(id, bob, move, 'b');
    uint256 used = gasBefore - gasleft();
    console.log('heaviest round, reveal + resolve gas:', used);
    assertLt(used, 3_000_000);
    assertEq(_state(id).round, 2);
  }
}
