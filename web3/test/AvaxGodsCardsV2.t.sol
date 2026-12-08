// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from 'forge-std/Test.sol';
import {Ownable} from '@openzeppelin/contracts/access/Ownable.sol';
import {IERC1155Errors} from '@openzeppelin/contracts/interfaces/draft-IERC6093.sol';

import {AvaxGodsCardsV2, IBattleLock} from '../contracts/AvaxGodsCardsV2.sol';

/// @dev 测试用的假对战合约：锁卡张数由测试直接设置
contract MockBattleLock is IBattleLock {
  mapping(address => mapping(uint256 => uint256)) private _locked;

  /// @notice 设置 player 的 cardId 卡牌被锁住几张
  function setLocked(address player, uint256 cardId, uint256 amount) external {
    _locked[player][cardId] = amount;
  }

  /// @notice 返回 setLocked 设置的张数
  function lockedBalance(address player, uint256 cardId) external view returns (uint256) {
    return _locked[player][cardId];
  }
}

contract AvaxGodsCardsV2Test is Test {
  AvaxGodsCardsV2 cards;
  MockBattleLock battle;

  address admin = makeAddr('admin');
  address alice = makeAddr('alice'); // 注册玩家
  address bob = makeAddr('bob'); // 注册玩家
  address carol = makeAddr('carol'); // 没注册

  string constant CID = 'bafkreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy';

  // 每个测试前：部署合约和假对战合约，alice、bob 注册成玩家，管理员加两个属性（火、水）和两个技能（烈焰、护盾）
  function setUp() public {
    cards = new AvaxGodsCardsV2(admin);
    battle = new MockBattleLock();

    vm.prank(alice);
    cards.registerPlayer(unicode'爱丽丝');
    vm.prank(bob);
    cards.registerPlayer('Bob');

    vm.startPrank(admin);
    cards.addElement(unicode'火');
    cards.addElement(unicode'水');
    cards.addSkill(unicode'烈焰', unicode'攻击时额外造成伤害');
    cards.addSkill(unicode'护盾', unicode'防御时减少伤害');
    vm.stopPrank();
  }

  // 拼一个卡种上的技能
  function _skill(uint32 skillId, uint8 uses, uint8 perRoundLimit, uint8 manaCost, uint8 manaRestore)
    internal
    pure
    returns (AvaxGodsCardsV2.CardSkill memory)
  {
    return AvaxGodsCardsV2.CardSkill(skillId, uses, perRoundLimit, manaCost, manaRestore);
  }

  // 默认的创建参数：属性 火、原生值 10、额外出牌消耗 0、默认回复公式、技能 烈焰（3 次、每回合不限、耗 2 Mana、不回 Mana）
  function _input(string memory cardName, uint256 maxSupply) internal pure returns (AvaxGodsCardsV2.CardTypeInput memory input) {
    input.name = cardName;
    input.elementId = 1;
    input.nativePoints = 10;
    input.skills = new AvaxGodsCardsV2.CardSkill[](1);
    input.skills[0] = _skill(1, 3, 0, 2, 0);
    input.maxSupply = maxSupply;
    input.metadataCID = CID;
  }

  // 用默认参数创建一张卡种，返回编号
  function _create(string memory cardName, uint256 maxSupply) internal returns (uint256) {
    vm.prank(admin);
    return cards.createCardType(_input(cardName, maxSupply));
  }

  // 管理员用给定参数创建卡种，期望回滚 reason
  function _expectCreateRevert(AvaxGodsCardsV2.CardTypeInput memory input, bytes memory reason) internal {
    vm.prank(admin);
    vm.expectRevert(reason);
    cards.createCardType(input);
  }

  // 拼出「不是管理员」的回滚数据，给 vm.expectRevert 用
  function _notAdmin(address account) internal pure returns (bytes memory) {
    return abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, account);
  }

  // 生成只有一个元素的 uint256 数组，给批量转让用
  function _one(uint256 value) internal pure returns (uint256[] memory list) {
    list = new uint256[](1);
    list[0] = value;
  }

  // 建一张卡给 alice 铸 3 张、打开转让、登记假对战合约，返回卡种编号
  function _setUpLockScenario() internal returns (uint256 id) {
    id = _create(unicode'火凤凰', 100);
    vm.startPrank(admin);
    cards.mint(alice, id, 3);
    cards.setTransfersEnabled(true);
    cards.setBattleContract(address(battle));
    vm.stopPrank();
  }

  // ---------------------------------------------------------------------------
  // 部署
  // ---------------------------------------------------------------------------

  // 部署后管理员是传入的地址，转让关闭，没有对战合约
  function test_DeployDefaults() public view {
    assertEq(cards.owner(), admin);
    assertFalse(cards.transfersEnabled());
    assertEq(cards.battleContract(), address(0));
    assertEq(cards.MAX_SKILLS_PER_CARD(), 5);
    assertEq(cards.MAX_SUPPLY_LIMIT(), 1_000_000);
    assertEq(cards.MAX_NATIVE_POINTS(), 15);
    assertEq(cards.MAX_FORMULA_PARAMS(), 4);
  }

  // 管理员地址不能是零地址
  function test_ConstructorRejectsZeroAdmin() public {
    vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableInvalidOwner.selector, address(0)));
    new AvaxGodsCardsV2(address(0));
  }

  // 合约声明支持 ERC-1155 和 ERC-1155 元数据扩展接口
  function test_SupportsErc1155() public view {
    assertTrue(cards.supportsInterface(0xd9b67a26)); // IERC1155
    assertTrue(cards.supportsInterface(0x0e89341c)); // IERC1155MetadataURI
  }

  // ---------------------------------------------------------------------------
  // 玩家注册（和第一版一样）
  // ---------------------------------------------------------------------------

  // 注册后能查到昵称和注册时间，名单按注册先后排列
  function test_RegisterPlayer() public {
    assertTrue(cards.isPlayer(alice));
    assertFalse(cards.isPlayer(carol));
    assertEq(cards.playerCount(), 2);

    vm.expectEmit(address(cards));
    emit AvaxGodsCardsV2.PlayerRegistered(carol, 'Carol');
    vm.prank(carol);
    cards.registerPlayer('Carol');

    AvaxGodsCardsV2.Player memory player = cards.getPlayer(carol);
    assertEq(player.account, carol);
    assertEq(player.nickname, 'Carol');
    assertEq(player.registeredAt, block.timestamp);
    assertEq(cards.getAllPlayers()[2].account, carol);
  }

  // 同一个地址不能注册两次；昵称可以和别人重名
  function test_RegisterOnlyOnceButNicknameCanRepeat() public {
    vm.prank(alice);
    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCardsV2.AlreadyRegistered.selector, alice));
    cards.registerPlayer('Again');

    vm.prank(carol);
    cards.registerPlayer('Bob');
    assertTrue(cards.isPlayer(carol));
  }

  // 昵称可以用中文、特殊符号和表情；96 字节以内都行（32 个汉字正好 96 字节）
  function test_NicknameAllowsChineseSymbolsAndEmoji() public {
    string memory fancy = unicode'龙王·★无敌★ #1 @AVAX 🐉';
    vm.prank(carol);
    cards.registerPlayer(fancy);
    assertEq(cards.getPlayer(carol).nickname, fancy);

    address dave = makeAddr('dave');
    string memory longest = unicode'一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十一二'; // 32 个汉字
    assertEq(bytes(longest).length, 96);
    vm.prank(dave);
    cards.registerPlayer(longest);
    assertEq(cards.getPlayer(dave).nickname, longest);

    address erin = makeAddr('erin');
    vm.prank(erin);
    vm.expectRevert(AvaxGodsCardsV2.InvalidName.selector);
    cards.registerPlayer(string.concat(longest, unicode'三')); // 33 个汉字 = 99 字节
  }

  // 昵称为空或超过 96 字节会被拒绝；查没注册的地址会回滚
  function test_RegisterRejectsBadNicknameAndUnknownLookup() public {
    vm.startPrank(carol);
    vm.expectRevert(AvaxGodsCardsV2.InvalidName.selector);
    cards.registerPlayer('');
    vm.expectRevert(AvaxGodsCardsV2.InvalidName.selector);
    cards.registerPlayer(string(new bytes(97)));
    vm.stopPrank();

    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCardsV2.NotRegisteredPlayer.selector, carol));
    cards.getPlayer(carol);
  }

  // ---------------------------------------------------------------------------
  // 管理员交接（和第一版一样）
  // ---------------------------------------------------------------------------

  // 指定注册玩家做继任者，对方确认后交接：新管理员有权限，原管理员没有了
  function test_AdminHandoverToRegisteredPlayer() public {
    vm.prank(admin);
    cards.transferOwnership(alice);
    assertEq(cards.pendingOwner(), alice);
    assertEq(cards.owner(), admin); // 对方确认前还是原管理员

    vm.prank(alice);
    cards.acceptOwnership();
    assertEq(cards.owner(), alice);
    assertEq(cards.pendingOwner(), address(0));

    vm.prank(admin);
    vm.expectRevert(_notAdmin(admin));
    cards.addElement(unicode'雷');

    vm.prank(alice);
    cards.addElement(unicode'雷');
    assertEq(cards.elementCount(), 3);
  }

  // 继任者必须是注册玩家，也不能是现任管理员自己
  function test_SuccessorMustBeAnotherRegisteredPlayer() public {
    vm.prank(admin);
    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCardsV2.NotRegisteredPlayer.selector, carol));
    cards.transferOwnership(carol);

    vm.prank(admin);
    cards.registerPlayer(unicode'管理员');
    vm.prank(admin);
    vm.expectRevert(AvaxGodsCardsV2.SuccessorIsCurrentAdmin.selector);
    cards.transferOwnership(admin);
  }

  // 不能直接放弃管理员身份
  function test_RenounceIsDisabled() public {
    vm.prank(admin);
    vm.expectRevert(AvaxGodsCardsV2.MustNameSuccessor.selector);
    cards.renounceOwnership();
    assertEq(cards.owner(), admin);
  }

  // 传零地址取消还没确认的交接；被指定的人之外，谁也不能确认
  function test_CancelHandoverAndOnlyPendingCanAccept() public {
    vm.prank(admin);
    cards.transferOwnership(alice);

    vm.prank(bob);
    vm.expectRevert(_notAdmin(bob));
    cards.acceptOwnership();

    vm.prank(admin);
    cards.transferOwnership(address(0));
    assertEq(cards.pendingOwner(), address(0));

    vm.prank(alice);
    vm.expectRevert(_notAdmin(alice));
    cards.acceptOwnership();
  }

  // 只有管理员能发起交接
  function test_OnlyAdminCanStartHandover() public {
    vm.prank(alice);
    vm.expectRevert(_notAdmin(alice));
    cards.transferOwnership(bob);
  }

  // ---------------------------------------------------------------------------
  // 属性和技能（和第一版一样）
  // ---------------------------------------------------------------------------

  // 属性和技能能按编号读到，也能整列读出
  function test_ElementsAndSkillsAreListed() public view {
    assertEq(cards.elementCount(), 2);
    assertEq(cards.getElement(2), unicode'水');
    assertEq(cards.getAllElements()[0], unicode'火');
    assertEq(cards.skillCount(), 2);
    assertEq(cards.getSkill(1).name, unicode'烈焰');
    assertEq(cards.getAllSkills()[1].description, unicode'防御时减少伤害');
  }

  // 普通玩家不能加属性、技能
  function test_OnlyAdminCanAddElementOrSkill() public {
    vm.prank(alice);
    vm.expectRevert(_notAdmin(alice));
    cards.addElement(unicode'雷');

    vm.prank(alice);
    vm.expectRevert(_notAdmin(alice));
    cards.addSkill(unicode'闪电', '');
  }

  // 属性、技能名称不能重复；名称为空、超长，技能说明超长都会被拒绝
  function test_ElementAndSkillValidation() public {
    vm.startPrank(admin);
    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCardsV2.DuplicateName.selector, unicode'火'));
    cards.addElement(unicode'火');

    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCardsV2.DuplicateName.selector, unicode'护盾'));
    cards.addSkill(unicode'护盾', '');

    vm.expectRevert(AvaxGodsCardsV2.InvalidName.selector);
    cards.addElement('');

    vm.expectRevert(AvaxGodsCardsV2.InvalidName.selector);
    cards.addElement(string(new bytes(97)));

    vm.expectRevert(AvaxGodsCardsV2.DescriptionTooLong.selector);
    cards.addSkill(unicode'长说明', string(new bytes(513)));

    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCardsV2.InvalidElement.selector, uint32(3)));
    cards.getElement(3);

    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCardsV2.InvalidSkill.selector, uint32(0)));
    cards.getSkill(0);
    vm.stopPrank();
  }

  // ---------------------------------------------------------------------------
  // 创建卡种
  // ---------------------------------------------------------------------------

  // 创建卡种后各字段（包括第二版新加的对战数值）按传入的值保存，uri 是 ipfs://<CID>
  function test_CreateCardTypeStoresFixedData() public {
    AvaxGodsCardsV2.CardTypeInput memory input = _input(unicode'火凤凰', 500);
    input.extraPlayCost = 2;
    input.manaFormulaId = 1;
    input.manaFormulaParams = new int32[](2);
    input.manaFormulaParams[0] = -1;
    input.manaFormulaParams[1] = 4;
    input.skills = new AvaxGodsCardsV2.CardSkill[](2);
    input.skills[0] = _skill(1, 3, 1, 2, 0);
    input.skills[1] = _skill(2, 2, 0, 0, 5);

    vm.prank(admin);
    uint256 id = cards.createCardType(input);

    assertEq(id, 1);
    assertEq(cards.cardTypeCount(), 1);
    assertEq(cards.cardIdByName(unicode'火凤凰'), 1);
    assertEq(cards.cardIdByName(unicode'不存在'), 0);

    AvaxGodsCardsV2.CardType memory card = cards.getCardType(1);
    assertEq(card.name, unicode'火凤凰');
    assertEq(card.elementId, 1);
    assertEq(card.nativePoints, 10);
    assertEq(card.extraPlayCost, 2);
    assertEq(card.manaFormulaId, 1);
    assertEq(card.manaFormulaParams.length, 2);
    assertEq(card.manaFormulaParams[0], -1);
    assertEq(card.manaFormulaParams[1], 4);
    assertEq(card.skills.length, 2);
    assertEq(card.skills[0].skillId, 1);
    assertEq(card.skills[0].uses, 3);
    assertEq(card.skills[0].perRoundLimit, 1);
    assertEq(card.skills[0].manaCost, 2);
    assertEq(card.skills[0].manaRestore, 0);
    assertEq(card.skills[1].skillId, 2);
    assertEq(card.skills[1].uses, 2);
    assertEq(card.skills[1].perRoundLimit, 0);
    assertEq(card.skills[1].manaCost, 0);
    assertEq(card.skills[1].manaRestore, 5);
    assertEq(card.maxSupply, 500);
    assertEq(card.metadataCID, CID);
    assertTrue(card.mintable);
    assertTrue(card.playable);
    assertEq(card.createdAt, block.timestamp);

    assertEq(cards.uri(1), string.concat('ipfs://', CID));
    assertEq(cards.getAllCardTypes().length, 1);
    assertEq(cards.getAllCardTypes()[0].skills[1].manaRestore, 5);
  }

  // 创建卡种会发 CardTypeCreated（带全部创建参数）和 ERC-1155 的 URI 事件
  function test_CreateCardTypeEmitsEvents() public {
    AvaxGodsCardsV2.CardTypeInput memory input = _input(unicode'水灵', 100);
    input.elementId = 2;

    vm.expectEmit(address(cards));
    emit AvaxGodsCardsV2.CardTypeCreated(1, input);
    vm.expectEmit(address(cards));
    emit IERC1155MetadataURIEvents.URI(string.concat('ipfs://', CID), 1);

    vm.prank(admin);
    cards.createCardType(input);
  }

  // 普通玩家不能创建卡种
  function test_OnlyAdminCanCreateCardType() public {
    vm.prank(alice);
    vm.expectRevert(_notAdmin(alice));
    cards.createCardType(_input(unicode'偷偷建的卡', 100));
  }

  // 卡种名称不能重复；按字节比较，大小写不同就不算重名
  function test_CardNamesAreUniqueByBytes() public {
    _create('Fire', 100);
    _expectCreateRevert(_input('Fire', 100), abi.encodeWithSelector(AvaxGodsCardsV2.DuplicateName.selector, 'Fire'));
    assertEq(_create('fire', 100), 2);
  }

  // 名称、属性编号、原生值、发行上限、元数据 CID 不合法时都会被拒绝（和第一版一样）
  function test_CreateCardTypeValidatesBasicFields() public {
    AvaxGodsCardsV2.CardTypeInput memory input = _input('', 100);
    _expectCreateRevert(input, abi.encodeWithSelector(AvaxGodsCardsV2.InvalidName.selector));

    input = _input('A', 100);
    input.elementId = 0;
    _expectCreateRevert(input, abi.encodeWithSelector(AvaxGodsCardsV2.InvalidElement.selector, uint32(0)));
    input.elementId = 3;
    _expectCreateRevert(input, abi.encodeWithSelector(AvaxGodsCardsV2.InvalidElement.selector, uint32(3)));

    input = _input('A', 100);
    input.nativePoints = 0;
    _expectCreateRevert(input, abi.encodeWithSelector(AvaxGodsCardsV2.InvalidNativePoints.selector, uint8(0)));
    input.nativePoints = 16;
    _expectCreateRevert(input, abi.encodeWithSelector(AvaxGodsCardsV2.InvalidNativePoints.selector, uint8(16)));

    _expectCreateRevert(_input('A', 0), abi.encodeWithSelector(AvaxGodsCardsV2.InvalidMaxSupply.selector, 0));
    _expectCreateRevert(_input('A', 1_000_001), abi.encodeWithSelector(AvaxGodsCardsV2.InvalidMaxSupply.selector, 1_000_001));

    input = _input('A', 100);
    input.metadataCID = '';
    _expectCreateRevert(input, abi.encodeWithSelector(AvaxGodsCardsV2.InvalidMetadataCID.selector));
    input.metadataCID = string(new bytes(129));
    _expectCreateRevert(input, abi.encodeWithSelector(AvaxGodsCardsV2.InvalidMetadataCID.selector));

    assertEq(cards.cardTypeCount(), 0);
  }

  // 技能：编号不存在、重复、超过 5 个、使用次数为 0、每回合上限超过使用次数，都会被拒绝
  function test_CreateCardTypeValidatesSkills() public {
    AvaxGodsCardsV2.CardTypeInput memory input = _input('A', 100);

    input.skills[0] = _skill(3, 1, 0, 0, 0);
    _expectCreateRevert(input, abi.encodeWithSelector(AvaxGodsCardsV2.InvalidSkill.selector, uint32(3)));
    input.skills[0] = _skill(0, 1, 0, 0, 0);
    _expectCreateRevert(input, abi.encodeWithSelector(AvaxGodsCardsV2.InvalidSkill.selector, uint32(0)));

    input.skills = new AvaxGodsCardsV2.CardSkill[](2);
    input.skills[0] = _skill(2, 1, 0, 0, 0);
    input.skills[1] = _skill(2, 1, 0, 0, 0);
    _expectCreateRevert(input, abi.encodeWithSelector(AvaxGodsCardsV2.DuplicateSkill.selector, uint32(2)));

    input.skills = new AvaxGodsCardsV2.CardSkill[](6);
    _expectCreateRevert(input, abi.encodeWithSelector(AvaxGodsCardsV2.TooManySkills.selector));

    input.skills = new AvaxGodsCardsV2.CardSkill[](1);
    input.skills[0] = _skill(1, 0, 0, 0, 0);
    _expectCreateRevert(input, abi.encodeWithSelector(AvaxGodsCardsV2.InvalidSkillUses.selector, uint32(1)));

    input.skills[0] = _skill(1, 2, 3, 0, 0);
    _expectCreateRevert(input, abi.encodeWithSelector(AvaxGodsCardsV2.InvalidPerRoundLimit.selector, uint32(1)));

    assertEq(cards.cardTypeCount(), 0);
  }

  // 回复公式：默认公式（编号 0）不能带参数；参数最多 4 个
  function test_CreateCardTypeValidatesManaFormula() public {
    AvaxGodsCardsV2.CardTypeInput memory input = _input('A', 100);
    input.manaFormulaParams = new int32[](1);
    _expectCreateRevert(input, abi.encodeWithSelector(AvaxGodsCardsV2.InvalidManaFormula.selector));

    input.manaFormulaId = 2;
    input.manaFormulaParams = new int32[](5);
    _expectCreateRevert(input, abi.encodeWithSelector(AvaxGodsCardsV2.InvalidManaFormula.selector));

    assertEq(cards.cardTypeCount(), 0);
  }

  // 边界值可以通过：原生值 15、5 个技能、发行上限 1,000,000、4 个公式参数、每回合上限 = 使用次数、各数值取 uint8 最大值
  function test_CreateCardTypeAcceptsLimits() public {
    vm.startPrank(admin);
    for (uint256 i = 3; i <= 5; i++) cards.addSkill(string.concat('skill', vm.toString(i)), '');

    AvaxGodsCardsV2.CardTypeInput memory input = _input(unicode'满配', 1_000_000);
    input.nativePoints = 15;
    input.extraPlayCost = 255;
    input.manaFormulaId = 255;
    input.manaFormulaParams = new int32[](4);
    input.manaFormulaParams[3] = type(int32).min;
    input.skills = new AvaxGodsCardsV2.CardSkill[](5);
    for (uint256 i = 0; i < 5; i++) input.skills[i] = _skill(uint32(i + 1), 255, 255, 255, 255);
    uint256 id = cards.createCardType(input);

    // 没有技能的卡也可以建
    AvaxGodsCardsV2.CardTypeInput memory bare = _input(unicode'白板', 1);
    bare.skills = new AvaxGodsCardsV2.CardSkill[](0);
    uint256 bareId = cards.createCardType(bare);
    vm.stopPrank();

    AvaxGodsCardsV2.CardType memory card = cards.getCardType(id);
    assertEq(card.nativePoints, 15);
    assertEq(card.extraPlayCost, 255);
    assertEq(card.manaFormulaParams.length, 4);
    assertEq(card.manaFormulaParams[3], type(int32).min);
    assertEq(card.skills.length, 5);
    assertEq(card.skills[4].perRoundLimit, 255);
    assertEq(card.maxSupply, 1_000_000);
    assertEq(cards.getCardType(bareId).skills.length, 0);
  }

  // 随机输入：原生值 1 ~ 15 能建卡种，0 和 16 以上都被拒绝
  function testFuzz_NativePointsRange(uint8 points) public {
    AvaxGodsCardsV2.CardTypeInput memory input = _input(unicode'随机', 100);
    input.nativePoints = points;
    vm.prank(admin);
    if (points == 0 || points > 15) {
      vm.expectRevert(abi.encodeWithSelector(AvaxGodsCardsV2.InvalidNativePoints.selector, points));
      cards.createCardType(input);
    } else {
      uint256 id = cards.createCardType(input);
      assertEq(cards.getCardType(id).nativePoints, points);
    }
  }

  // 随机输入：使用次数至少 1，每回合上限 0 ~ 使用次数都能建，超过就被拒绝
  function testFuzz_SkillUsesAndPerRoundLimit(uint8 uses, uint8 perRoundLimit) public {
    AvaxGodsCardsV2.CardTypeInput memory input = _input(unicode'随机', 100);
    input.skills[0] = _skill(1, uses, perRoundLimit, 0, 0);
    vm.prank(admin);
    if (uses == 0) {
      vm.expectRevert(abi.encodeWithSelector(AvaxGodsCardsV2.InvalidSkillUses.selector, uint32(1)));
      cards.createCardType(input);
    } else if (perRoundLimit > uses) {
      vm.expectRevert(abi.encodeWithSelector(AvaxGodsCardsV2.InvalidPerRoundLimit.selector, uint32(1)));
      cards.createCardType(input);
    } else {
      uint256 id = cards.createCardType(input);
      assertEq(cards.getCardType(id).skills[0].uses, uses);
      assertEq(cards.getCardType(id).skills[0].perRoundLimit, perRoundLimit);
    }
  }

  // 查询不存在的卡种会回滚；编号 0 永远不存在
  function test_UnknownCardTypeReverts() public {
    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCardsV2.UnknownCardType.selector, 1));
    cards.getCardType(1);

    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCardsV2.UnknownCardType.selector, 0));
    cards.uri(0);

    assertFalse(cards.cardTypeExists(0));
    assertFalse(cards.isPlayable(1));
  }

  // ---------------------------------------------------------------------------
  // 停用开关（和第一版一样）
  // ---------------------------------------------------------------------------

  // 停止铸造后不能再铸造，恢复后又可以
  function test_DisableAndReEnableMinting() public {
    uint256 id = _create(unicode'火凤凰', 100);

    vm.expectEmit(address(cards));
    emit AvaxGodsCardsV2.CardTypeMintableChanged(id, false);
    vm.prank(admin);
    cards.setMintable(id, false);
    assertFalse(cards.getCardType(id).mintable);

    vm.prank(admin);
    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCardsV2.NotMintable.selector, id));
    cards.mint(alice, id, 1);

    vm.prank(admin);
    cards.setMintable(id, true);
    vm.prank(admin);
    cards.mint(alice, id, 1);
    assertEq(cards.balanceOf(alice, id), 1);
  }

  // 禁止上场 / 恢复上场会改变 isPlayable，并发事件
  function test_DisableAndReEnablePlaying() public {
    uint256 id = _create(unicode'火凤凰', 100);
    assertTrue(cards.isPlayable(id));

    vm.expectEmit(address(cards));
    emit AvaxGodsCardsV2.CardTypePlayableChanged(id, false);
    vm.prank(admin);
    cards.setPlayable(id, false);
    assertFalse(cards.isPlayable(id));

    vm.prank(admin);
    cards.setPlayable(id, true);
    assertTrue(cards.isPlayable(id));
  }

  // 普通玩家不能切换停用开关
  function test_OnlyAdminCanToggleCardSwitches() public {
    uint256 id = _create(unicode'火凤凰', 100);

    vm.prank(alice);
    vm.expectRevert(_notAdmin(alice));
    cards.setMintable(id, false);

    vm.prank(alice);
    vm.expectRevert(_notAdmin(alice));
    cards.setPlayable(id, false);
  }

  // ---------------------------------------------------------------------------
  // 铸造
  // ---------------------------------------------------------------------------

  // 管理员可以给同一个玩家铸造同一卡种的多张副本
  function test_AdminMintsMultipleCopiesToPlayer() public {
    uint256 phoenix = _create(unicode'火凤凰', 100);
    uint256 spirit = _create(unicode'水灵', 100);

    vm.startPrank(admin);
    cards.mint(alice, phoenix, 3);
    cards.mint(alice, spirit, 1);
    vm.stopPrank();

    assertEq(cards.balanceOf(alice, phoenix), 3);
    assertEq(cards.balanceOf(alice, spirit), 1);
    assertEq(cards.totalSupply(phoenix), 3);
  }

  // 只能铸造给注册玩家；零地址在 OpenZeppelin 的 _mint 里就被拦下
  function test_MintOnlyToRegisteredPlayers() public {
    uint256 id = _create(unicode'火凤凰', 100);

    vm.prank(admin);
    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCardsV2.NotRegisteredPlayer.selector, carol));
    cards.mint(carol, id, 1);

    vm.prank(admin);
    vm.expectRevert(abi.encodeWithSelector(IERC1155Errors.ERC1155InvalidReceiver.selector, address(0)));
    cards.mint(address(0), id, 1);
  }

  // 普通玩家不能铸造
  function test_PlayerCannotMint() public {
    uint256 id = _create(unicode'火凤凰', 100);

    vm.prank(alice);
    vm.expectRevert(_notAdmin(alice));
    cards.mint(alice, id, 1);
  }

  // 第二版去掉了 mintBatch：连管理员调用也会失败
  function test_MintBatchIsRemoved() public {
    uint256 id = _create(unicode'火凤凰', 100);

    vm.prank(admin);
    (bool ok, ) = address(cards).call(
      abi.encodeWithSignature('mintBatch(address,uint256[],uint256[])', alice, _one(id), _one(1))
    );
    assertFalse(ok);
    assertEq(cards.balanceOf(alice, id), 0);
  }

  // 数量为 0、卡种不存在都会被拒绝
  function test_MintRejectsZeroAmountAndUnknownCard() public {
    uint256 id = _create(unicode'火凤凰', 100);
    vm.startPrank(admin);

    vm.expectRevert(AvaxGodsCardsV2.ZeroAmount.selector);
    cards.mint(alice, id, 0);

    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCardsV2.UnknownCardType.selector, 2));
    cards.mint(alice, 2, 1);

    vm.stopPrank();
  }

  // 铸满发行上限后不能再铸造
  function test_MaxSupplyIsEnforced() public {
    uint256 id = _create(unicode'限量卡', 3);

    vm.startPrank(admin);
    cards.mint(alice, id, 2);
    cards.mint(bob, id, 1);

    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCardsV2.ExceedsMaxSupply.selector, id, 3));
    cards.mint(alice, id, 1);
    vm.stopPrank();

    assertEq(cards.totalSupply(id), 3);
  }

  // 随机输入：不超过发行上限的任意数量都能铸造
  function testFuzz_MintUpToMaxSupply(uint256 amount) public {
    amount = bound(amount, 1, 1_000_000);
    uint256 id = _create(unicode'火凤凰', 1_000_000);

    vm.prank(admin);
    cards.mint(alice, id, amount);
    assertEq(cards.balanceOf(alice, id), amount);
  }

  // ---------------------------------------------------------------------------
  // 转让（和第一版一样）
  // ---------------------------------------------------------------------------

  // 转让默认关闭：玩家之间不能转卡
  function test_TransfersDisabledByDefault() public {
    uint256 id = _create(unicode'火凤凰', 100);
    vm.prank(admin);
    cards.mint(alice, id, 2);

    vm.prank(alice);
    vm.expectRevert(AvaxGodsCardsV2.TransfersDisabled.selector);
    cards.safeTransferFrom(alice, bob, id, 1, '');

    vm.prank(alice);
    vm.expectRevert(AvaxGodsCardsV2.TransfersDisabled.selector);
    cards.safeBatchTransferFrom(alice, bob, _one(id), _one(1), '');
  }

  // 管理员打开转让后玩家可以互转；再关上又不能转
  function test_AdminTogglesTransfers() public {
    uint256 id = _create(unicode'火凤凰', 100);
    vm.prank(admin);
    cards.mint(alice, id, 2);

    vm.expectEmit(address(cards));
    emit AvaxGodsCardsV2.TransfersEnabledChanged(true);
    vm.prank(admin);
    cards.setTransfersEnabled(true);

    vm.prank(alice);
    cards.safeTransferFrom(alice, bob, id, 1, '');
    assertEq(cards.balanceOf(alice, id), 1);
    assertEq(cards.balanceOf(bob, id), 1);

    vm.prank(admin);
    cards.setTransfersEnabled(false);
    vm.prank(bob);
    vm.expectRevert(AvaxGodsCardsV2.TransfersDisabled.selector);
    cards.safeTransferFrom(bob, alice, id, 1, '');
  }

  // 转让打开时，接收方也必须是注册玩家
  function test_TransferOnlyToRegisteredPlayers() public {
    uint256 id = _create(unicode'火凤凰', 100);
    vm.startPrank(admin);
    cards.mint(alice, id, 1);
    cards.setTransfersEnabled(true);
    vm.stopPrank();

    vm.prank(alice);
    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCardsV2.NotRegisteredPlayer.selector, carol));
    cards.safeTransferFrom(alice, carol, id, 1, '');
  }

  // 停止铸造不影响已经发出去的卡：转让打开时照常可以转
  function test_StopMintingKeepsExistingCardsTransferable() public {
    uint256 id = _create(unicode'火凤凰', 100);
    vm.startPrank(admin);
    cards.mint(alice, id, 2);
    cards.setMintable(id, false);
    cards.setTransfersEnabled(true);
    vm.stopPrank();

    vm.prank(alice);
    cards.safeTransferFrom(alice, bob, id, 1, '');
    assertEq(cards.balanceOf(bob, id), 1);
  }

  // 只有管理员能切换转让开关
  function test_OnlyAdminCanToggleTransfers() public {
    vm.prank(alice);
    vm.expectRevert(_notAdmin(alice));
    cards.setTransfersEnabled(true);
  }

  // ---------------------------------------------------------------------------
  // 对战合约和锁卡（第二版新加）
  // ---------------------------------------------------------------------------

  // 管理员登记对战合约会发事件；传零地址取消
  function test_AdminSetsBattleContract() public {
    vm.expectEmit(address(cards));
    emit AvaxGodsCardsV2.BattleContractChanged(address(battle));
    vm.prank(admin);
    cards.setBattleContract(address(battle));
    assertEq(cards.battleContract(), address(battle));

    vm.prank(admin);
    cards.setBattleContract(address(0));
    assertEq(cards.battleContract(), address(0));
  }

  // 只有管理员能登记；不能登记没有代码的地址（普通钱包地址、写错的地址）
  function test_SetBattleContractValidation() public {
    vm.prank(alice);
    vm.expectRevert(_notAdmin(alice));
    cards.setBattleContract(address(battle));

    vm.prank(admin);
    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCardsV2.InvalidBattleContract.selector, carol));
    cards.setBattleContract(carol);
  }

  // 锁住的张数和能转出的张数：没登记对战合约时什么都不锁
  function test_LockedAndTransferableBalance() public {
    uint256 id = _create(unicode'火凤凰', 100);
    vm.prank(admin);
    cards.mint(alice, id, 3);
    battle.setLocked(alice, id, 2);

    assertEq(cards.lockedBalance(alice, id), 0); // 还没登记
    assertEq(cards.transferableBalance(alice, id), 3);

    vm.prank(admin);
    cards.setBattleContract(address(battle));
    assertEq(cards.lockedBalance(alice, id), 2);
    assertEq(cards.transferableBalance(alice, id), 1);

    battle.setLocked(alice, id, 5); // 锁住的比持有的多（不该发生），能转出的按 0 算
    assertEq(cards.transferableBalance(alice, id), 0);
  }

  // 对局锁住 2 张：只能转出没锁的 1 张，多转就被拒绝
  function test_LockedCardsCannotBeTransferred() public {
    uint256 id = _setUpLockScenario();
    battle.setLocked(alice, id, 2);

    vm.prank(alice);
    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCardsV2.CardsLockedInBattle.selector, alice, id, 2));
    cards.safeTransferFrom(alice, bob, id, 2, '');

    vm.prank(alice);
    cards.safeTransferFrom(alice, bob, id, 1, '');
    assertEq(cards.balanceOf(alice, id), 2);

    vm.prank(alice);
    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCardsV2.CardsLockedInBattle.selector, alice, id, 2));
    cards.safeTransferFrom(alice, bob, id, 1, '');
  }

  // 批量转让里重复写同一卡种，按合计张数检查锁卡
  function test_LockCountsRepeatedIdsInBatchTransfer() public {
    uint256 id = _setUpLockScenario();
    battle.setLocked(alice, id, 2);

    uint256[] memory ids = new uint256[](2);
    uint256[] memory amounts = new uint256[](2);
    ids[0] = id;
    ids[1] = id;
    amounts[0] = 1;
    amounts[1] = 1;

    vm.prank(alice);
    vm.expectRevert(abi.encodeWithSelector(AvaxGodsCardsV2.CardsLockedInBattle.selector, alice, id, 2));
    cards.safeBatchTransferFrom(alice, bob, ids, amounts, '');
  }

  // 对局结束解锁后可以全部转出；锁卡不影响给这个玩家铸造新卡
  function test_UnlockAllowsTransferAndLockDoesNotBlockMint() public {
    uint256 id = _setUpLockScenario();
    battle.setLocked(alice, id, 3);

    vm.prank(admin);
    cards.mint(alice, id, 1);
    assertEq(cards.balanceOf(alice, id), 4);

    battle.setLocked(alice, id, 0);
    vm.prank(alice);
    cards.safeTransferFrom(alice, bob, id, 4, '');
    assertEq(cards.balanceOf(bob, id), 4);
  }

  // 取消登记对战合约后，原来的锁不再生效
  function test_RemovingBattleContractRemovesLocks() public {
    uint256 id = _setUpLockScenario();
    battle.setLocked(alice, id, 3);

    vm.prank(admin);
    cards.setBattleContract(address(0));

    vm.prank(alice);
    cards.safeTransferFrom(alice, bob, id, 3, '');
    assertEq(cards.balanceOf(bob, id), 3);
  }
}

/// @dev 只为在测试里写 emit URI(...)：ERC-1155 的 URI 事件定义在接口里
interface IERC1155MetadataURIEvents {
  event URI(string value, uint256 indexed id);
}
